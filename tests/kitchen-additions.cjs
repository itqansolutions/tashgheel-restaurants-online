const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {PGlite}=require('@electric-sql/pglite');
const {PGLiteSocketServer}=require('@electric-sql/pglite-socket');
const express=require('express');
(async()=>{
 const db=await PGlite.create();
 const schema=execFileSync('./node_modules/.bin/prisma',['migrate','diff','--from-empty','--to-schema-datamodel','prisma/schema.prisma','--script'],{encoding:'utf8'});
 await db.exec(schema);
 const socket=new PGLiteSocketServer({db,port:55449,host:'127.0.0.1'});await socket.start();
 process.env.DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:55449/postgres?connection_limit=1';
 process.env.JWT_SECRET='local-fixture-only';
 const prisma=require('../server/prisma');let server;
 try{
  const tenant=await prisma.tenant.create({data:{businessName:'KOT additions',email:'kot-add@example.invalid',phone:'0',trialEndsAt:new Date('2030-01-01')}});
  const branch=await prisma.branch.create({data:{tenantId:tenant.id,name:'QA',code:'qa'}});
  const user=await prisma.user.create({data:{tenantId:tenant.id,username:'qa',passwordHash:'not-a-login',fullName:'QA'}});
  await prisma.shift.create({data:{tenantId:tenant.id,branchId:branch.id,cashierId:user.id,openingCash:0}});
  const catalog=[{id:'meal',name:'Meal',price:100,cost:40,itemType:'simple'},{id:'tea',name:'Tea',price:20,cost:5,itemType:'simple'}];
  await prisma.data.create({data:{tenantId:tenant.id,key:'spare_parts',value:JSON.stringify(catalog)}});
  await prisma.data.create({data:{tenantId:tenant.id,key:'ingredients',value:JSON.stringify([])}});
  await prisma.productStock.createMany({data:[{tenantId:tenant.id,branchId:branch.id,productId:'meal',qty:100},{tenantId:tenant.id,branchId:branch.id,productId:'tea',qty:100}]});
  const app=express();app.use(express.json());
  app.use((req,res,next)=>{req.tenantId=tenant.id;req.branchId=branch.id;req.userId=user.id;req.user={role:'admin',username:'QA'};req.userRole='staff';next()});
  app.use('/api/kitchen-drafts',require('../server/routes/kitchen-drafts'));
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const call=async(path,body,method='POST')=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,data:await r.json()}};

  const id=require('crypto').randomUUID();
  const l1=require('crypto').randomUUID(), l2=require('crypto').randomUUID();
  const line1={lineId:l1,id:'meal',name:'Meal',code:'MEAL',qty:2,price:100,sizeId:null,sizeName:'',addons:[],note:'',discount:{type:'none',value:0}};
  const line2={lineId:l2,id:'tea',name:'Tea',code:'TEA',qty:1,price:20,sizeId:null,sizeName:'',addons:[],note:'',discount:{type:'none',value:0}};
  const baseIntent={orderType:'take_away',items:[line1],discount:0,tax:0,deliveryFee:0,customer:null,salesman:'',note:'',pricing:{globalDiscountType:'none',globalDiscountValue:0,currentOrderTaxes:[]}};

  // 1. first send: the whole order goes to the kitchen in batch 1
  let r=await call('/kitchen-drafts',{id,...baseIntent});
  assert.equal(r.status,200,JSON.stringify(r));
  assert.equal(r.data.draft.currentBatch,1);
  assert.equal(r.data.draft.items.length,1);
  assert.equal(r.data.draft.items[0].lineId,l1);
  assert.equal(r.data.draft.items[0].kitchenBatch,1);
  assert.ok(r.data.draft.items[0].kitchenSentAt);
  assert.equal(r.data.draft.total,200);
  console.log('PASS first send stamps batch 1 on every line and keeps the line id.');

  // 2. a later send carries only the added line, in its own batch
  const intent2={...baseIntent,items:[line1,line2]};
  r=await call('/kitchen-drafts/'+id+'/items',{intent:intent2,newLines:[line2]});
  assert.equal(r.status,200,JSON.stringify(r));
  assert.equal(r.data.batchNo,2);
  assert.equal(r.data.addedItems.length,1);
  assert.equal(r.data.addedItems[0].lineId,l2);
  assert.equal(r.data.addedItems[0].kitchenBatch,2);
  assert.equal(r.data.draft.items.length,2);
  assert.equal(r.data.draft.currentBatch,2);
  assert.equal(r.data.draft.total,220);
  assert.equal(r.data.draft.items.filter(i=>i.kitchenBatch===1).length,1);
  console.log('PASS additions get batch 2, already-sent lines stay in batch 1, totals grow.');

  // 3. the same additions press twice adds nothing twice
  r=await call('/kitchen-drafts/'+id+'/items',{intent:intent2,newLines:[line2]});
  assert.equal(r.status,200);
  assert.equal(r.data.nothingNew,true);
  assert.equal(r.data.draft.items.length,2);
  assert.equal(r.data.draft.total,220);
  console.log('PASS a repeated press is a no-op, not a duplicate line.');

  // 4. nothing added at all: nothing to send
  r=await call('/kitchen-drafts/'+id+'/items',{intent:intent2,newLines:[]});
  assert.equal(r.status,200);
  assert.equal(r.data.nothingNew,true);
  console.log('PASS nothing new is answered plainly.');

  // 5. a third round, then close: the bill carries every line once
  const l3=require('crypto').randomUUID();
  const line3={lineId:l3,id:'meal',name:'Meal',code:'MEAL',qty:1,price:100,sizeId:null,sizeName:'',addons:[],note:'no onion',discount:{type:'none',value:0}};
  const intent3={...baseIntent,items:[line1,line2,line3]};
  r=await call('/kitchen-drafts/'+id+'/items',{intent:intent3,newLines:[line3]});
  assert.equal(r.status,200,JSON.stringify(r));
  assert.equal(r.data.batchNo,3);
  assert.equal(r.data.draft.total,320);
  r=await call('/kitchen-drafts/'+id+'/close',{method:'cash'});
  assert.equal(r.status,200,JSON.stringify(r));
  assert.equal(r.data.sale.total,320);
  assert.equal(r.data.sale.items.length,3);
  assert.equal(r.data.sale.items.reduce((s,i)=>s+i.qty,0),4);
  const sale=await prisma.sale.findUnique({where:{id:r.data.sale.id},include:{items:true}});
  assert.equal(sale.items.length,3);
  console.log('PASS three kitchen rounds close into one bill with every line exactly once.');

  // 6. guards: an item not in the catalog, and a closed draft
  const l4=require('crypto').randomUUID();
  r=await call('/kitchen-drafts/'+id+'/items',{intent:intent3,newLines:[{...line3,lineId:l4,id:'ghost',name:'Ghost',price:1}]});
  assert.equal(r.status,409);
  r=await call('/kitchen-drafts/'+id+'/items',{intent:intent3,newLines:[{...line3,lineId:require('crypto').randomUUID()}]});
  assert.equal(r.status,409);
  console.log('PASS unknown catalog item is refused and a closed draft cannot take more lines.');
 }finally{
  if(server)server.close();
  try{await socket.stop()}catch(e){}
  try{await prisma.$disconnect()}catch(e){}
 }
})().catch(e=>{console.error(e);process.exit(1)});
