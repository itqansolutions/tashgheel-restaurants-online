const express=require('express');
const crypto=require('crypto');
const prisma=require('../prisma');
const {snapshotItems,readCatalog}=require('../utils/catalog');
const {recipeLines}=require('../utils/recipes');
const {applyStock}=require('../utils/stock');
const {nextOrderNo}=require('../utils/orderNumbers');
const router=express.Router();
const PREFIX='kitchen_draft_v1:';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(message,status=409){throw Object.assign(new Error(message),{status});}
function stable(v){return JSON.stringify(v&&typeof v==='object'?Array.isArray(v)?v.map(x=>JSON.parse(stable(x))):Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(stable(v[k]))])):v);}
function key(id){if(!uuid.test(id||''))fail('Valid draft UUID required',400);return PREFIX+id;}
function receipt(sale,d){
 const selections=d.receiptSelections||[];
 if(sale.items.some(i=>!selections.some(s=>s.saleItemId===i.id&&String(s.productId)===String(i.productId))))fail('Draft receipt line mapping needs review');
 return {...sale,customer:sale.customer&&Object.keys(sale.customer).some(k=>!k.startsWith('_'))?sale.customer:null,isKitchenDraftReceipt:true,appliedTaxes:(d.pricing?.currentOrderTaxes||[]).map(t=>({...t,amount:(d.subtotal-d.discount)*Number(t.percentage||0)/100})),items:sale.items.map(i=>{const s=selections.find(s=>s.saleItemId===i.id);return {...i,code:i.productCode,sizeId:s.sizeId,sizeName:s.sizeName,addons:s.addons||[],options:s.options||[],discount:{type:i.discountType,value:i.discountValue}};})};
}
function parse(doc){return doc?JSON.parse(doc.value):null;}
async function lock(tx,req){await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${req.tenantId} FOR UPDATE`;}
async function get(tx,req){const d=parse(await tx.data.findUnique({where:{key_tenantId:{key:key(req.params.id),tenantId:req.tenantId}}}));if(!d||d.branchId!==req.branchId)fail('Draft not found',404);return d;}
async function save(tx,req,d){await tx.data.update({where:{key_tenantId:{key:key(d.id),tenantId:req.tenantId}},data:{value:JSON.stringify(d)}});}
const money=(v,label)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0)fail('Invalid '+label,400);return v;};
const cents=v=>Math.round((v+Number.EPSILON)*100)/100;
// A held order or a dine-in table is opened before any kitchen draft exists, so
// it takes its number here: same sequence, same shift, same transaction lock.
router.post('/order-number',async(req,res)=>{try{
 const out=await prisma.$transaction(async tx=>{
  await lock(tx,req);
  const shift=await tx.shift.findFirst({where:{tenantId:req.tenantId,branchId:req.branchId,status:'open'}});
  const shiftId=shift?shift.id:'';
  const orderNo=await nextOrderNo(tx,req.tenantId,shiftId);
  const branch=await tx.branch.findUnique({where:{id:req.branchId}});
  const date=new Date().toLocaleDateString('en-CA',{timeZone:(branch&&branch.settings&&branch.settings.timezone)||'Africa/Cairo'});
  return {orderNo,shiftId,date};
 });
 res.json({success:true,...out});
}catch(e){res.status(e.status||500).json({error:e.message});}});
router.use((req,res,next)=>{if(req.userRole==='customer'||req.user?.role==='customer')return res.status(403).json({error:'Staff only'});next();});
router.get('/',async(req,res)=>{try{const kitchen=req.query.kitchen==='1';
 // The kitchen board only wants live orders: without a window it filled with every
 // draft the branch ever left open, some of them months old.
 const hours=Math.min(Math.max(Number(req.query.hours)||12,1),72);const since=Date.now()-hours*3600*1000;
 const docs=await prisma.data.findMany({where:{tenantId:req.tenantId,key:{startsWith:PREFIX}}});
 res.json(docs.map(parse).filter(d=>d.branchId===req.branchId&&(d.status==='open'||(kitchen&&d.status==='closed'&&d.kitchenStatus!=='ready'))&&(kitchen?(Date.parse(d.sentAt)||0)>=since:true)).sort((a,b)=>a.sentAt.localeCompare(b.sentAt)));}catch(e){res.status(e.status||500).json({error:e.message});}});
router.get('/:id',async(req,res)=>{try{res.json(await get(prisma,req));}catch(e){res.status(e.status||500).json({error:e.message});}});
router.post('/',async(req,res)=>{try{
 const body=req.body;key(body.id);if(Buffer.byteLength(JSON.stringify(body))>65536)fail('Draft too large',413);
 // Immutable kitchen snapshot. No stock reservation or sale is created here.
 const hash=crypto.createHash('sha256').update(stable(body)).digest('hex');
 const draft=await prisma.$transaction(async tx=>{await lock(tx,req);
 // Sending to the kitchen is never gated by enableKitchen: that switch only decides
 // whether the kitchen display appears in the menu. A shop that prints kitchen tickets
 // and never opens the screen is the normal case.
 const old=parse(await tx.data.findUnique({where:{key_tenantId:{key:key(body.id),tenantId:req.tenantId}}}));if(old){if(old.branchId!==req.branchId||old.requestHash!==hash)fail('Draft id already used');return old;}
 if(!['take_away','delivery'].includes(body.orderType))fail('Use existing dine-in order workflow for tables',400);
 if(!Array.isArray(body.items)||!body.items.length||body.items.length>100)fail('Invalid draft items',400);
 for(const i of body.items){if(typeof i.qty!=='number'||!Number.isFinite(i.qty)||i.qty<=0)fail('Invalid item quantity',400);if(!Array.isArray(i.addons||[]))fail('Invalid addons',400);}
 const catalog=await readCatalog(tx,req.tenantId);const sentAt=new Date().toISOString();const items=snapshotItems(body.items,catalog).map(i=>({lineId:String(i.lineId||crypto.randomUUID()),id:i.id,code:i.code||'',name:i.name||'',qty:i.qty,price:money(i.price,'price'),sizeId:i.sizeId||null,sizeName:i.sizeName||'',addons:i.addons||[],options:i.options||[],note:String(i.note||''),discount:i.discount||{type:'none',value:0},kitchenBatch:1,kitchenSentAt:sentAt}));
 const doc=await tx.data.findUnique({where:{key_tenantId:{key:'ingredients',tenantId:req.tenantId}}});const ingredients=doc?JSON.parse(doc.value):[];
 for(const i of items)for(const c of [i,...i.addons.map(a=>({id:a.id,qty:i.qty*(a.qty||1)})),...(i.options||[]).map(o=>({id:o.productId,qty:i.qty*(o.qty||1)}))])recipeLines(catalog.find(p=>String(p.id)===String(c.id)),c,ingredients);
 for(const i of items){if(!['none','value','percent'].includes(i.discount.type))fail('Invalid line discount',400);money(i.discount.value,'line discount');if(i.discount.type==='percent'&&i.discount.value>100)fail('Invalid line discount',400);if(i.discount.type==='value'&&i.discount.value>i.price*i.qty)fail('Line discount exceeds line total',400);}
 const subtotal=cents(items.reduce((s,i)=>s+i.price*i.qty,0));const discount=money(body.discount??0,'discount'),tax=money(body.tax??0,'tax'),deliveryFee=money(body.deliveryFee??0,'delivery fee');if(discount>subtotal)fail('Discount exceeds subtotal',400);
 // The number belongs to the shift it was opened in: it restarts at 1 with
 // every shift, so the record carries the shift and the business date with it.
 const orderShift=await tx.shift.findFirst({where:{tenantId:req.tenantId,branchId:req.branchId,status:'open'}});
 const orderShiftId=orderShift?orderShift.id:'';
 const orderNo=await nextOrderNo(tx,req.tenantId,orderShiftId);
 const branchRow=await tx.branch.findUnique({where:{id:req.branchId}});
 const orderDate=new Date().toLocaleDateString('en-CA',{timeZone:(branchRow&&branchRow.settings&&branchRow.settings.timezone)||'Africa/Cairo'});
 const d={id:body.id,orderNo,orderShiftId,orderDate,branchId:req.branchId,status:'open',kitchenStatus:'pending',version:1,currentBatch:1,sentAt:new Date().toISOString(),openedBy:req.userId,orderType:body.orderType,items,note:String(body.note||''),customer:body.customer||null,salesman:String(body.salesman||''),subtotal,discount,tax,deliveryFee,total:cents(subtotal-discount+tax+deliveryFee),requestHash:hash,pricing:body.pricing||{},intentFingerprint:JSON.stringify(Object.fromEntries(Object.entries(body).filter(([k])=>k!=='id')))};
 await tx.data.create({data:{key:key(d.id),tenantId:req.tenantId,value:JSON.stringify(d)}});return d;});res.json({success:true,draft});
}catch(e){res.status(e.status||500).json({error:e.message});}});
// A real order keeps growing: the cashier adds a round and sends it again. Only
// the lines added since the last send go to the kitchen, each stamped with the
// batch they went in, so nothing is ever printed twice and a reload loses nothing.
router.post('/:id/items',async(req,res)=>{try{
 const result=await prisma.$transaction(async tx=>{
  await lock(tx,req);const d=await get(tx,req);
  if(d.status!=='open')fail('Draft is not open');
  const body=req.body||{};const intent=body.intent;
  if(!intent||typeof intent!=='object')fail('Intent is required',400);
  const fingerprint=JSON.stringify(Object.fromEntries(Object.entries(intent).filter(([k])=>k!=='id')));
  const known=new Set((d.items||[]).map(i=>String(i.lineId||'')));
  const fresh=(Array.isArray(body.newLines)?body.newLines:[]).filter(i=>i&&i.lineId&&!known.has(String(i.lineId)));
  if(!fresh.length){d.intentFingerprint=fingerprint;await save(tx,req,d);return {success:true,nothingNew:true,draft:d,batchNo:d.currentBatch||1,addedItems:[]};}
  if((d.items||[]).length+fresh.length>200)fail('Too many lines in one order',413);
  for(const i of fresh){if(typeof i.qty!=='number'||!Number.isFinite(i.qty)||i.qty<=0)fail('Invalid item quantity',400);if(!Array.isArray(i.addons||[]))fail('Invalid addons',400);}
  const catalog=await readCatalog(tx,req.tenantId);
  const doc=await tx.data.findUnique({where:{key_tenantId:{key:'ingredients',tenantId:req.tenantId}}});const ingredients=doc?JSON.parse(doc.value):[];
  const batchNo=(d.currentBatch||1)+1;const sentAt=new Date().toISOString();
  const items=snapshotItems(fresh,catalog).map(i=>({lineId:String(i.lineId),id:i.id,code:i.code||'',name:i.name||'',qty:i.qty,price:money(i.price,'price'),sizeId:i.sizeId||null,sizeName:i.sizeName||'',addons:i.addons||[],options:i.options||[],note:String(i.note||''),discount:i.discount||{type:'none',value:0},kitchenBatch:batchNo,kitchenSentAt:sentAt}));
  for(const i of items)for(const c of [i,...i.addons.map(a=>({id:a.id,qty:i.qty*(a.qty||1)})),...(i.options||[]).map(o=>({id:o.productId,qty:i.qty*(o.qty||1)}))])recipeLines(catalog.find(p=>String(p.id)===String(c.id)),c,ingredients);
  for(const i of items){if(!['none','value','percent'].includes(i.discount.type))fail('Invalid line discount',400);money(i.discount.value,'line discount');if(i.discount.type==='percent'&&i.discount.value>100)fail('Invalid line discount',400);if(i.discount.type==='value'&&i.discount.value>i.price*i.qty)fail('Line discount exceeds line total',400);}
  d.items=(d.items||[]).concat(items);
  const subtotal=cents(d.items.reduce((s,i)=>s+i.price*i.qty,0));
  const discount=money(Number(intent.discount)||0,'discount'),tax=money(Number(intent.tax)||0,'tax'),deliveryFee=money(Number(intent.deliveryFee)||0,'delivery fee');
  if(discount>subtotal)fail('Discount exceeds subtotal',400);
  d.subtotal=subtotal;d.discount=discount;d.tax=tax;d.deliveryFee=deliveryFee;d.total=cents(subtotal-discount+tax+deliveryFee);
  if(intent.customer!==undefined)d.customer=intent.customer||null;
  if(intent.note!==undefined)d.note=String(intent.note||'');
  if(intent.salesman!==undefined)d.salesman=String(intent.salesman||'');
  if(intent.pricing)d.pricing=intent.pricing;
  d.intentFingerprint=fingerprint;d.currentBatch=batchNo;d.version=(d.version||1)+1;
  await save(tx,req,d);
  return {success:true,draft:d,batchNo,addedItems:items};
 });
 res.json(result);
}catch(e){res.status(e.status||500).json({error:e.message});}});
// A cashier who edits an order after it went to the kitchen used to be stuck: the
// additions route only adds, the close gate refuses a changed order, and nothing
// could be cleared or held. This route brings the kitchen back in step with the
// cart from the POS itself: lines that are gone are cancelled, lines whose quantity
// or price changed are re-sent, new lines join the new batch, and the bill closes on
// what the cart actually holds.
router.post('/:id/revise',async(req,res)=>{try{
 const result=await prisma.$transaction(async tx=>{
  await lock(tx,req);const d=await get(tx,req);
  if(d.status!=='open')fail('Draft is not open');
  const body=req.body||{};const intent=body.intent;
  if(!intent||typeof intent!=='object')fail('Intent is required',400);
  if(!Array.isArray(intent.items)||!intent.items.length)fail('An order needs at least one item',400);
  if(intent.items.length>200)fail('Too many lines in one order',413);
  const catalog=await readCatalog(tx,req.tenantId);
  const doc=await tx.data.findUnique({where:{key_tenantId:{key:'ingredients',tenantId:req.tenantId}}});const ingredients=doc?JSON.parse(doc.value):[];
  const batchNo=(d.currentBatch||1)+1;const sentAt=new Date().toISOString();
  const existing=new Map((d.items||[]).map(i=>[String(i.lineId||''),i]));
  const lines=snapshotItems(intent.items.filter(i=>i&&i.lineId),catalog);
  const next=[];const removed=[];const changed=[];const added=[];const seen=new Set();
  for(const i of lines){
   const key=String(i.lineId);seen.add(key);
   const prev=existing.get(key);
   const stamp={lineId:key,id:i.id,code:i.code||'',name:i.name||'',qty:i.qty,price:money(i.price,'price'),sizeId:i.sizeId||null,sizeName:i.sizeName||'',addons:i.addons||[],note:String(i.note||''),discount:i.discount||{type:'none',value:0}};
   if(!['none','value','percent'].includes(stamp.discount.type))fail('Invalid line discount',400);
   money(stamp.discount.value,'line discount');
   if(stamp.discount.type==='percent'&&stamp.discount.value>100)fail('Invalid line discount',400);
   if(stamp.discount.type==='value'&&stamp.discount.value>stamp.price*stamp.qty)fail('Line discount exceeds line total',400);
   if(!prev){added.push(stamp);next.push({...stamp,kitchenBatch:batchNo,kitchenSentAt:sentAt});continue;}
   const lineChanged=Number(prev.qty)!==Number(stamp.qty)||Number(prev.price)!==Number(stamp.price)
     ||JSON.stringify(prev.discount||{})!==JSON.stringify(stamp.discount||{})
     ||String(prev.note||'')!==String(stamp.note||'')
     ||JSON.stringify((prev.addons||[]).map(a=>String(a.id)))!==JSON.stringify((stamp.addons||[]).map(a=>String(a.id)));
   if(lineChanged){changed.push({...stamp,_wasQty:prev.qty});next.push({...stamp,kitchenBatch:batchNo,kitchenSentAt:sentAt});}
   else next.push(prev);
  }
  for(const [key,prev] of existing)if(!seen.has(key))removed.push(prev);
  if(!next.length)fail('An order needs at least one item',400);
  for(const i of next)for(const c of [i,...(i.addons||[]).map(a=>({id:a.id,qty:i.qty*(a.qty||1)}))])recipeLines(catalog.find(p=>String(p.id)===String(c.id)),c,ingredients);
  d.items=next;
  const subtotal=cents(next.reduce((s,i)=>s+i.price*i.qty,0));
  const discount=money(Number(intent.discount)||0,'discount'),tax=money(Number(intent.tax)||0,'tax'),deliveryFee=money(Number(intent.deliveryFee)||0,'delivery fee');
  if(discount>subtotal)fail('Discount exceeds subtotal',400);
  d.subtotal=subtotal;d.discount=discount;d.tax=tax;d.deliveryFee=deliveryFee;d.total=cents(subtotal-discount+tax+deliveryFee);
  if(intent.customer!==undefined)d.customer=intent.customer||null;
  if(intent.note!==undefined)d.note=String(intent.note||'');
  if(intent.salesman!==undefined)d.salesman=String(intent.salesman||'');
  if(intent.pricing)d.pricing=intent.pricing;
  d.intentFingerprint=JSON.stringify(Object.fromEntries(Object.entries(intent).filter(([k])=>k!=='id')));
  if(added.length||changed.length||removed.length)d.currentBatch=batchNo;
  d.version=(d.version||1)+1;
  await save(tx,req,d);
  return {success:true,draft:d,batchNo,added,changed,removed};
 });
 res.json(result);
}catch(e){res.status(e.status||500).json({error:e.message});}});
/* Void a kitchen order. Whatever state it is in - open, half sent, already marked
 * ready on the screen - the cashier can end it without a sale. This is the way out
 * of an order nobody can complete; it never creates a Sale and never touches stock. */
router.post('/:id/void',async(req,res)=>{try{
 const out=await prisma.$transaction(async tx=>{await lock(tx,req);const d=await get(tx,req);
  if(d.status==='closed')fail('This kitchen order was already closed as a sale. Void the bill from the invoices list instead.',409);
  if(d.status==='voided')return d;
  d.status='voided';d.voidedAt=new Date().toISOString();d.voidedBy=(req.user&&req.user.username)||req.userId||'staff';d.version=(d.version||1)+1;
  await save(tx,req,d);
  await tx.auditLog.create({data:{tenantId:req.tenantId,branchId:req.branchId,userId:req.userId,action:'KITCHEN_DRAFT_VOID',details:{draftId:d.id,orderNo:d.orderNo||'',total:d.total||0,reason:String((req.body&&req.body.reason)||'').slice(0,200)},ipAddress:req.ip}});
  return d;});
 res.json({success:true,draft:out});
}catch(e){res.status(e.status||500).json({error:e.message});}});
// Moving a kitchen order to preparing or ready is the kitchen screen's own action.
// Void is deliberately left open: the till voids an open kitchen order from its held
// list, and that must never be walled off by a screen this shop does not open.
const requireKitchen = require('../middleware/pagePermission')('kitchen.html');

router.post('/:id/status',requireKitchen,async(req,res)=>{try{const draft=await prisma.$transaction(async tx=>{await lock(tx,req);const d=await get(tx,req);if(d.status!=='open'&&d.status!=='closed')fail('Draft is not open');const status=req.body.status;if(!['preparing','ready'].includes(status))fail('Invalid kitchen status',400);if(d.kitchenStatus==='ready'&&status!=='ready')fail('Cannot move kitchen state backwards');if(d.kitchenStatus!==status){d.kitchenStatus=status;d.version++;await save(tx,req,d);}return d;});res.json({success:true,draft});}catch(e){res.status(e.status||500).json({error:e.message});}});
router.post('/:id/close',async(req,res)=>{const stockWarnings=[];try{const result=await prisma.$transaction(async tx=>{await lock(tx,req);const d=await get(tx,req);
 const tender={method:req.body.method,splitCash:req.body.splitCash??0,splitCard:req.body.splitCard??0};if(!['cash','card','split','mobile','talabat_cash','talabat_visa'].includes(tender.method))fail('Invalid tender',400);money(tender.splitCash,'split cash');money(tender.splitCard,'split card');const closeHash=crypto.createHash('sha256').update(stable(tender)).digest('hex');
 if(d.status==='closed'){if(d.closeHash!==closeHash)fail('Draft already closed with different tender');const sale=await tx.sale.findUnique({where:{id:d.saleId},include:{items:true}});if(!sale||sale.tenantId!==req.tenantId||sale.branchId!==req.branchId)fail('Closed draft receipt needs review');return {success:true,alreadyClosed:true,sale:receipt(sale,d)};}
 if(d.status!=='open')fail('Draft is not open');if(tender.method==='split'&&Math.abs(cents(tender.splitCash+tender.splitCard)-d.total)>.01)fail('Split must equal total',400);
 const shift=await tx.shift.findFirst({where:{tenantId:req.tenantId,branchId:req.branchId,status:'open',...(req.body.shiftId?{id:req.body.shiftId}:{})}});if(!shift)fail('No open shift found',403);
 const items=snapshotItems(d.items,await readCatalog(tx,req.tenantId)).map(i=>({...i,saleItemId:crypto.randomUUID()}));
 d.receiptSelections=items.map(i=>({saleItemId:i.saleItemId,productId:String(i.id),sizeId:i.sizeId,sizeName:i.sizeName,addons:i.addons||[],options:i.options||[]}));
 // The number is the one the order took when it opened. If a draft somehow has
 // none, it comes from the same per-shift sequence inside this transaction, never
 // from "last sale + 1", which two closes in the same second read identically.
 const receiptNo=d.orderNo||await nextOrderNo(tx,req.tenantId,shift.id);
 const sale=await tx.sale.create({data:{id:'REC-KOT-'+d.id,receiptNo,tenantId:req.tenantId,branchId:req.branchId,cashier:req.user?.username||req.userId||'cashier',salesman:d.salesman,shiftId:shift.id,total:d.total,subtotal:d.subtotal,discount:d.discount,tax:d.tax,deliveryFee:d.deliveryFee,method:tender.method,splitCash:tender.splitCash,splitCard:tender.splitCard,orderType:d.orderType,customer:d.customer||{},note:d.note,status:'finished',kitchenStatus:d.kitchenStatus==='ready'?'completed':d.kitchenStatus,source:'pos',items:{create:items.map(i=>({id:i.saleItemId,productId:String(i.id),productCode:i.code,name:i.name,qty:i.qty,price:i.price,cost:i.cost,note:i.note,discountType:i.discount?.type||'none',discountValue:i.discount?.value||0}))}},include:{items:true}});
 const movements=await applyStock(tx,req.tenantId,req.branchId,items,stockWarnings);await tx.auditLog.create({data:{tenantId:req.tenantId,branchId:req.branchId,userId:req.userId,action:'SALE_CREATE',details:{saleId:sale.id,kitchenDraftId:d.id,total:sale.total,movements,stockWarnings},ipAddress:req.ip}});
 const branch=await tx.branch.findUnique({where:{id:req.branchId}});const date=new Date().toLocaleDateString('en-CA',{timeZone:branch?.settings?.timezone||'Africa/Cairo'});
 const summary={totalRevenue:sale.total,totalOrders:1,totalDiscount:sale.discount,totalTax:sale.tax,totalCost:sale.items.reduce((s,i)=>s+i.cost*i.qty,0),cashTotal:sale.method==='cash'?sale.total:sale.method==='split'?sale.splitCash:0,cardTotal:sale.method==='card'?sale.total:sale.method==='split'?sale.splitCard:0,mobileTotal:sale.method==='mobile'?sale.total:0};
 await tx.dailySummary.upsert({where:{tenantId_branchId_date:{tenantId:req.tenantId,branchId:req.branchId,date}},create:{tenantId:req.tenantId,branchId:req.branchId,date,...summary},update:Object.fromEntries(Object.entries(summary).map(([k,v])=>[k,{increment:v}]))});
 d.status='closed';d.saleId=sale.id;d.closedAt=new Date().toISOString();d.closeHash=closeHash;d.version++;await save(tx,req,d);return {success:true,sale:receipt(sale,d)};});res.json({...result,stockWarnings});}catch(e){res.status(e.status||500).json({error:e.message});}});
// No post-preparation cancellation/waste policy is implied or implemented.
module.exports=router;
module.exports.receipt=receipt;
