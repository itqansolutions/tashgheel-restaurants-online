// Staff-only durable kitchen drafts. They are not sales or stock reservations.
let currentKitchenDraft=null;
window.addEventListener('storage',e=>{if(e.key===activeDraftKey()&&currentKitchenDraft&&e.newValue!==currentKitchenDraft.id){currentKitchenDraft=null;cart=[];updateCartDisplay();draftStatusPanel();}});
const draftText=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function tenderKey(id=currentKitchenDraft?.id||localStorage.getItem(activeDraftKey())){return draftIntentKey()+':tender:'+id;}
function clearDraftReference(id){if(localStorage.getItem(activeDraftKey())===id)localStorage.removeItem(activeDraftKey());localStorage.removeItem(tenderKey(id));}
function activeDraftKey(){return draftIntentKey()+':active';}
function currentDraftIntent(){
 const type=document.querySelector('input[name="orderType"]:checked')?.value||'take_away';
 const subtotal=cart.reduce((s,i)=>s+i.qty*i.price,0);let discount=cart.reduce((s,i)=>s+(i.discount?.type==='percent'?i.qty*i.price*i.discount.value/100:i.discount?.type==='value'?Number(i.discount.value):0),0);discount+=globalDiscountType==='percent'?(subtotal-discount)*globalDiscountValue/100:globalDiscountType==='value'?globalDiscountValue:0;
 const tax=currentOrderTaxes.reduce((s,t)=>s+(subtotal-discount)*Number(t.percentage||0)/100,0);
 return {orderType:type,items:cart.map(i=>({id:String(i.product_id),name:i.name,code:i.code||'',qty:i.qty,price:i.price,sizeId:i.sizeId||null,sizeName:i.sizeName||'',addons:i.addons||[],note:i.note||'',discount:i.discount||{type:'none',value:0},lineId:i.lineId||null})),discount,tax,deliveryFee:type==='delivery'?Number(currentDeliveryFee||0):0,customer:currentCustomer?{...currentCustomer,address:type==='delivery'?selectedAddress:null}:null,salesman:document.getElementById('salesmanSelect')?.value||'',note:document.getElementById('orderNoteInput')?.value||'',pricing:{globalDiscountType,globalDiscountValue,currentOrderTaxes}};
}
function restoreDraft(d){
 d=JSON.parse(JSON.stringify(d));currentKitchenDraft=d;currentDineInOrder=null;currentOnlineOrderId=null;cart=JSON.parse(JSON.stringify(d.items)).map(i=>({...i,product_id:i.id}));
 const radio=document.querySelector('input[name="orderType"][value="'+d.orderType+'"]');if(radio)radio.checked=true;
 currentCustomer=d.customer?JSON.parse(JSON.stringify(d.customer)):null;selectedAddress=d.customer?.address||null;currentDeliveryFee=d.deliveryFee;globalDiscountType=d.pricing?.globalDiscountType||'none';globalDiscountValue=d.pricing?.globalDiscountValue||0;currentOrderTaxes=JSON.parse(JSON.stringify(d.pricing?.currentOrderTaxes||[]));
 const salesman=document.getElementById('salesmanSelect');if(salesman){if(d.salesman&&![...salesman.options].some(o=>o.value===d.salesman)){const opt=document.createElement('option');opt.value=d.salesman;opt.textContent=d.salesman;salesman.append(opt);}salesman.value=d.salesman||'';}const note=document.getElementById('orderNoteInput');if(note)note.value=d.note||'';
 const customerBox=document.getElementById('selectedCustomerDisplay');if(customerBox)customerBox.style.display=currentCustomer?'block':'none';if(currentCustomer){document.getElementById('selCustName').textContent=currentCustomer.name||'';document.getElementById('selCustMobile').textContent=currentCustomer.mobile||'';}const posCustLabel=document.getElementById('posCustomerLabel');if(posCustLabel)posCustLabel.textContent=currentCustomer?([currentCustomer.name,currentCustomer.mobile].filter(Boolean).join(' \u2022 ')||'\u2014'):'\u2014';
 const tableSection=document.getElementById('tableSelection');if(tableSection)tableSection.style.display='none';const salesmanSection=document.getElementById('salesmanSection');if(salesmanSection)salesmanSection.style.display=d.orderType==='delivery'?'block':'none';const addressSection=document.getElementById('addressSection');if(addressSection)addressSection.style.display=d.orderType==='delivery'?'block':'none';const addressSelect=document.getElementById('custAddressSelect');if(addressSelect){addressSelect.innerHTML='';if(selectedAddress){const opt=document.createElement('option');opt.textContent=typeof selectedAddress==='string'?selectedAddress:JSON.stringify(selectedAddress);addressSelect.append(opt);}}
 updateCartDisplay();draftStatusPanel();
}
async function recoverLastKitchenDraft(){if(window.draftRecovering)return;window.draftRecovering=true;const recoveryKey=draftIntentKey(),recoveryBranch=localStorage.getItem('activeBranchId');try{
 const pending=JSON.parse(localStorage.getItem(draftIntentKey())||'null');const id=localStorage.getItem(activeDraftKey())||pending?.payload?.id;if(!id)return alert('لا يوجد مرجع طلب محفوظ.');
 let d;if(pending){const r=await apiFetch('/kitchen-drafts',{method:'POST',body:JSON.stringify(pending.payload)});if(!r?.success)throw Error('لم يتأكد الطلب.');d=r.draft;}else d=await apiFetch('/kitchen-drafts/'+id);
 if(recoveryKey!==draftIntentKey()||recoveryBranch!==localStorage.getItem('activeBranchId'))throw Error('تغير الفرع أثناء الاسترجاع. ارجع لفرع الطلب.');
 if(d.status==='closed'){alert('الطلب أُغلق بالفعل. مرجع الفاتورة: '+d.saleId+'، لا تسجل بيعًا جديدًا.');if(confirm('تأكدت من مرجع الفاتورة وأريد بدء سلة جديدة؟')){clearDraftReference(d.id);const pending=JSON.parse(localStorage.getItem(draftIntentKey())||'null');if(pending?.payload?.id===d.id)localStorage.removeItem(draftIntentKey());currentKitchenDraft=null;cart=[];updateCartDisplay();draftStatusPanel();}return;}
 if(localStorage.getItem(activeDraftKey())&&localStorage.getItem(activeDraftKey())!==id)throw Error('تغير الطلب النشط أثناء الاسترجاع، حدّث القائمة.');localStorage.setItem(activeDraftKey(),d.id);localStorage.removeItem(draftIntentKey());restoreDraft(d);
 }catch(e){alert('تعذر استرجاع الطلب، البيع العادي متوقف حتى التحقق: '+e.message);}finally{window.draftRecovering=false;}}
async function draftPaymentGate(){
 if(window.draftRecovering||window.kitchenDraftSending){alert('انتظر تأكيد حفظ أو استرجاع طلب المطبخ أولًا.');return true;}
 const other=foreignDraftReference();if(other){alert('يوجد طلب مطبخ غير محسوم في فرع آخر: '+other+'، ارجع لفرعه واسترجعه أو اتركه مفتوحًا صراحة قبل بدء بيع آخر.');return true;}
 if(currentKitchenDraft){if(currentKitchenDraft.branchId!==localStorage.getItem('activeBranchId')){alert('فرع الطلب تغير. ارجع لفرعه قبل الإغلاق.');return true;}return false;}
 if(localStorage.getItem(draftIntentKey())||localStorage.getItem(activeDraftKey())){await recoverLastKitchenDraft();alert('راجع حالة طلب المطبخ المسترجع قبل محاولة الإغلاق. لم يُسجّل بيع عادي.');return true;}return false;
}
function draftUserPrefix(){const u=typeof getCurrentUser==='function'?getCurrentUser():{};return 'kitchen_draft_intent_v2:'+localStorage.getItem('tenant_id')+':'+(u.id||u._id||u.username||'unknown')+':';}
function draftIntentKey(){return draftUserPrefix()+localStorage.getItem('activeBranchId');}
function foreignDraftReference(){const prefix=draftUserPrefix();for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith(prefix)&&!k.includes(':tender:')&&k!==draftIntentKey()&&k!==activeDraftKey())return k.slice(prefix.length).replace(/:active$/,'');}return null;}
function draftStatusPanel(){
 if(!document.getElementById('kitchenDraftResponsive')){const style=document.createElement('style');style.id='kitchenDraftResponsive';style.textContent='@media(max-width:767px){html,body{max-width:100vw!important;overflow-x:clip!important}#cartSidebar:not(.hidden){width:100vw!important;max-width:100vw!important;min-width:0!important;left:0!important;right:0!important;box-sizing:border-box}#kitchenDraftStatus{overflow-wrap:anywhere}#kitchenDraftList{box-sizing:border-box}}';document.head.append(style);}
 let panel=document.getElementById('kitchenDraftStatus');if(!currentKitchenDraft){if(panel)panel.remove();return;}if(!panel){panel=document.createElement('div');panel.id='kitchenDraftStatus';panel.style.cssText='margin:8px 0;padding:8px 10px;border:1px solid #d97706;background:#fffbeb;color:#78350f;border-radius:8px;font-size:12px;line-height:1.6;display:flex;align-items:center;gap:8px;flex-wrap:wrap';document.getElementById('sendKitchenBtn')?.parentElement.after(panel);}
 const _kdLang=localStorage.getItem('pos_language')||'en';const _kdT=(en,ar)=>_kdLang==='ar'?ar:en;panel.innerHTML='<strong>'+draftText(_kdT('Open order','طلب مفتوح'))+' '+draftText(currentKitchenDraft.id.slice(-8))+' \u2022 '+draftText(currentKitchenDraft.total.toFixed(2))+' EGP</strong><button type="button" id="openKitchenDrafts" style="border:0;background:#fde68a;color:#78350f;font-weight:800;padding:4px 8px;border-radius:6px;font-size:12px;cursor:pointer;">'+draftText(_kdT('View open orders','عرض الطلبات المفتوحة'))+'</button><button type="button" id="detachKitchenDraft" style="border:0;background:transparent;color:#78350f;text-decoration:underline;padding:0;font-size:12px;cursor:pointer;">'+draftText(_kdT('Start a new cart','ابدأ سلة جديدة'))+'</button>';panel.querySelector('#openKitchenDrafts').onclick=openKitchenDrafts;const detach=panel.querySelector('#detachKitchenDraft');if(detach)detach.onclick=()=>{if(localStorage.getItem(tenderKey()))return alert('يوجد إغلاق غير مؤكد. راجع آخر طلب قبل بدء سلة أخرى.');if(confirm('سيبقى الطلب مفتوحًا على الخادم دون إغلاق أو إلغاء. متابعة؟')){clearDraftReference(currentKitchenDraft.id);currentKitchenDraft=null;cart=[];updateCartDisplay();draftStatusPanel();}};
}
async function openKitchenDrafts(){try{const drafts=await apiFetch('/kitchen-drafts');let modal=document.getElementById('kitchenDraftList');if(!modal){modal=document.createElement('dialog');modal.id='kitchenDraftList';modal.style.cssText='margin:auto;max-width:95vw;max-height:90vh;overflow:auto;width:540px;padding:20px;direction:rtl;border-radius:12px;color:#1e293b;background:white';document.body.append(modal);}modal.innerHTML='<h2>طلبات المطبخ غير المغلقة</h2><p>ليست مبيعات، ولا تحجز المخزون. لا تحذف هذه القائمة أي طلب.</p><div id="draftRows"></div><button id="closeDraftList">إغلاق القائمة</button>';for(const d of drafts){const row=document.createElement('button');row.style.cssText='display:block;width:100%;text-align:start;padding:12px;border-bottom:1px solid #cbd5e1';row.textContent=d.id.slice(-8)+' | '+d.total.toFixed(2)+' EGP | '+d.items.map(i=>i.qty+'x '+i.name).join('، ');row.onclick=async()=>{try{if(cart.length&&!confirm('استرجاع الطلب سيستبدل السلة الحالية. متابعة؟'))return;if(localStorage.getItem(draftIntentKey())||localStorage.getItem(tenderKey()))throw Error('راجع آخر طلب غير محسوم أولًا قبل استرجاع طلب مختلف.');const fresh=await apiFetch('/kitchen-drafts/'+d.id);if(fresh.status!=='open')throw Error('الطلب أُغلق بالفعل، حدّث القائمة.');localStorage.setItem(activeDraftKey(),fresh.id);const pending=JSON.parse(localStorage.getItem(draftIntentKey())||'null');if(pending?.payload?.id===fresh.id)localStorage.removeItem(draftIntentKey());restoreDraft(fresh);modal.close();}catch(e){alert(e.message);}};modal.querySelector('#draftRows').append(row);}modal.querySelector('#closeDraftList').onclick=()=>modal.close();modal.showModal();}catch(e){alert(e.message);}}
function newLineId(){try{return crypto.randomUUID();}catch(e){return 'L-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);}}
function ensureCartLineIds(){cart.forEach(line=>{if(!line.lineId)line.lineId=newLineId();});}
// How much of each cart line already went to the kitchen, keyed by the line id
// the server keeps on the draft. Survives a reload because it comes from the draft.
function kitchenLineSignature(i){return [String(i.id||i.product_id||''),String(i.sizeId||''),(i.addons||[]).map(a=>String(a.id)).sort().join('+'),String(i.note||'')].join('|');}
// Drafts created before line ids existed still count: match those lines by
// their content instead of pretending nothing was ever sent.
function draftSentQty(){const sent={};(currentKitchenDraft?.items||[]).forEach(i=>{const k=i.lineId?('L:'+i.lineId):('S:'+kitchenLineSignature(i));sent[k]=(sent[k]||0)+(Number(i.qty)||0);});return sent;}
// The lines added since the last kitchen send: new lines, plus the extra
// quantity of a line that was already sent.
function pendingKitchenLines(){
 ensureCartLineIds();
 const sent=draftSentQty(),out=[];
 cart.forEach(line=>{
  const already=sent['L:'+line.lineId]??sent['S:'+kitchenLineSignature(line)]??0;const delta=(Number(line.qty)||0)-already;
  if(!(delta>0))return;
  out.push({lineId:newLineId(),id:String(line.product_id),name:line.name,code:line.code||'',qty:delta,price:line.price,sizeId:line.sizeId||null,sizeName:line.sizeName||'',addons:line.addons||[],note:line.note||'',discount:line.discount||{type:'none',value:0}});
 });
 return out;
}
function draftAsTicket(draft){return {...draft,receiptNo:'KOT-'+String(draft.id).slice(-8),date:draft.sentAt||new Date().toISOString(),cashier:draft.openedBy||'',isKitchenDraft:true};}
async function printDraftTicket(draft,items,addition,batchNo){
 try{
  if(!window.printKitchenTickets||!items||!items.length)return;
  const summary=await window.printKitchenTickets(Object.assign(draftAsTicket(draft),{items}),{addition:!!addition,batchNo:batchNo});
  const why=window.kitchenPrintMessage?window.kitchenPrintMessage(summary):'';
  if(why)alert(why);
 }catch(e){console.error('Kitchen ticket print failed',e);}
}
async function sendOrdinaryKitchenDraft(){
 if(!window.electronAPI?.isWebAdapter||localStorage.getItem('pos_is_offline')==='true')return alert('يلزم اتصال الخادم لإرسال طلب مطبخ دائم.');
 if(currentDineInOrder){
  try{
   const orderId=currentDineInOrder.id||currentDineInOrder._id;
   const r=await apiFetch('/orders/'+orderId+'/send',{method:'POST'});
   if(r?.nothingToSend)return alert('مفيش أصناف جديدة — كل الأصناف اتبعتت للمطبخ خلاص.');
   if(!r?.success)return alert('لم يتأكد الإرسال.');
   try{
    const order=await apiFetch('/orders/'+orderId);
    const batchItems=((order&&order.items)||[]).filter(i=>i.kitchenStatus!=='cancelled'&&Number(i.batchNo)===Number(r.batchNo)).map(i=>({id:i.productId,name:i.name,qty:i.qty,price:i.price,sizeName:(i.modifiers&&i.modifiers.stockSelection&&i.modifiers.stockSelection.sizeName)||'',addons:(i.modifiers&&i.modifiers.stockSelection&&i.modifiers.stockSelection.addons)||[],note:i.note||''}));
    const user=(typeof getCurrentUser==='function')?getCurrentUser():null;
    if(batchItems.length&&window.printKitchenTickets)await window.printKitchenTickets({receiptNo:'KOT-'+String(orderId).slice(-4),date:new Date().toISOString(),tableName:(order&&order.tableName)||currentDineInOrder.tableName||'',cashier:(user&&(user.fullName||user.username))||'',items:batchItems},{addition:Number(r.batchNo)>1,batchNo:r.batchNo});
   }catch(e){console.error('Kitchen ticket print failed',e);}
   return alert('أُرسل طلب الطاولة للمطبخ'+(r.sentCount?' ('+r.sentCount+' صنف)':'')+' دون خصم المخزون.');
  }catch(e){return alert('لم يتأكد الإرسال: '+e.message);}
 }
 if(localStorage.getItem(activeDraftKey())&&!currentKitchenDraft){await recoverLastKitchenDraft();return alert('راجع الطلب المسترجع قبل أي إرسال جديد.');}
 if(!cart.length)return alert('السلة فاضية.');
 if(foreignDraftReference())return alert('راجع طلب المطبخ غير المحسوم في الفرع السابق أولًا.');
 if(window.kitchenDraftSending)return;window.kitchenDraftSending=true;
 const sendKey=draftIntentKey(),sendBranch=localStorage.getItem('activeBranchId');
 try{
  const type=document.querySelector('input[name="orderType"]:checked')?.value||'take_away';
  if(type==='dine_in')throw Error('استخدم طلب الطاولة الحالي من إدارة الصالة.');
  if(type==='delivery'&&(!currentCustomer||!selectedAddress))throw Error('حدد عميل وعنوان التوصيل أولًا.');
  const intent=currentDraftIntent();

  // This order already went to the kitchen once: send only what was added since,
  // and print an additions ticket with only those lines.
  if(currentKitchenDraft){
   const newLines=pendingKitchenLines();
   if(!newLines.length)return alert('مفيش أصناف جديدة — كل الأصناف اتبعتت للمطبخ خلاص. ضيف صنف جديد لو عايز تبعت تاني.');
   const r=await apiFetch('/kitchen-drafts/'+currentKitchenDraft.id+'/items',{method:'POST',body:JSON.stringify({intent,newLines})});
   if(!r?.success)throw Error(r?.error||'لم يؤكد الخادم إضافة الأصناف.');
   currentKitchenDraft=r.draft;draftStatusPanel();
   const sentLines=(r.addedItems&&r.addedItems.length)?r.addedItems:newLines;
   await printDraftTicket(r.draft,sentLines,true,r.batchNo);
   return alert('اتبعت للمطبخ '+sentLines.length+' صنف جديد. الأصناف اللي اتبعتت قبل كده مش هتتطبع تاني.');
  }

  const fingerprint=JSON.stringify(intent);let saved=JSON.parse(localStorage.getItem(draftIntentKey())||'null');if(saved&&saved.fingerprint!==fingerprint)throw Error('يوجد إرسال غير مؤكد بمحتوى مختلف. استرجع الطلب السابق من قائمة المطبخ قبل بدء إرسال جديد.');if(!saved){saved={fingerprint,payload:{id:newLineId(),...intent}};localStorage.setItem(draftIntentKey(),JSON.stringify(saved));}
  const r=await apiFetch('/kitchen-drafts',{method:'POST',body:JSON.stringify(saved.payload)});if(!r?.success)throw Error('لم يؤكد الخادم حفظ الطلب.');if(sendKey!==draftIntentKey()||sendBranch!==localStorage.getItem('activeBranchId'))throw Error('تغير الفرع أثناء الإرسال. مرجع الطلب محفوظ في الفرع الأصلي، استرجعه هناك.');if(r.draft.status!=='open')throw Error('الطلب أُغلق بالفعل. استرجع حالة الطلب قبل المتابعة.');
  restoreDraft(r.draft);localStorage.setItem(activeDraftKey(),r.draft.id);localStorage.removeItem(draftIntentKey());draftStatusPanel();
  await printDraftTicket(r.draft,r.draft.items,false,1);
  alert('حُفظ طلب المطبخ دون خصم مخزون أو إنشاء فاتورة مغلقة.');
 }catch(e){alert('لم يكتمل تأكيد الإرسال: '+e.message+'\nالسلة كما هي. أعد المحاولة بنفس المحتوى، أو استرجع قائمة الطلبات.');}finally{window.kitchenDraftSending=false;}
}
async function closeOrdinaryKitchenDraft(method){
 const d=currentKitchenDraft;if(!d)return;const closeKey=activeDraftKey();if(localStorage.getItem(closeKey)!==d.id)return alert('تغير الطلب النشط في نافذة أخرى. استرجع قائمة الطلبات قبل الإغلاق.');
 if(d.branchId&&d.branchId!==localStorage.getItem('activeBranchId'))return alert('أعد اختيار فرع الطلب واسترجعه قبل الإغلاق.');
 const intent=currentDraftIntent();if(JSON.stringify(intent)!==d.intentFingerprint){const pending=pendingKitchenLines();return alert(pending.length?'في أصناف جديدة في السلة لسه ما اتبعتتش للمطبخ. اضغط "إرسال للمطبخ" الأول (هيتطبع تيكيت إضافة بالأصناف الجديدة)، وبعد كده اقفل الفاتورة.':'محتوى الطلب أو الخصم أو الضريبة أو التوصيل تغير بعد الإرسال. استرجع الطلب قبل إغلاقه، لم يُحفظ أي تغيير.');}
 if(!confirm('إغلاق طلب '+d.id.slice(-8)+' بإجمالي '+d.total.toFixed(2)+' EGP؟ سيُفحص المخزون ويُخصم الآن. المحتوى هو الطلب المرسل وليس أي تعديل لاحق في السلة.'))return;
 try{const body={method,splitCash:method==='split'?Number(document.getElementById('splitCashInput')?.value||0):0,splitCard:method==='split'?Number(document.getElementById('splitCardInput')?.value||0):0,shiftId:currentShift?.id||currentShift?._id};if(method==='split'&&Math.abs(Math.round((body.splitCash+body.splitCard)*100)/100-d.total)>.01)throw Error('مجموع النقدي والبطاقة لا يساوي إجمالي الطلب.');const savedTender=JSON.parse(localStorage.getItem(tenderKey())||'null');if(savedTender&&JSON.stringify(savedTender)!==JSON.stringify({method:body.method,splitCash:body.splitCash,splitCard:body.splitCard}))throw Error('يوجد إغلاق غير مؤكد بطريقة سداد مختلفة. راجع آخر طلب ولا تبدأ سدادًا آخر.');localStorage.setItem(tenderKey(d.id),JSON.stringify({method:body.method,splitCash:body.splitCash,splitCard:body.splitCard}));const r=await apiFetch('/kitchen-drafts/'+d.id+'/close',{method:'POST',body:JSON.stringify(body)});if(!r?.success||!r.sale?.id)throw Error('لم تُرجع الفاتورة المغلقة.');if(closeKey!==activeDraftKey())throw Error('تغير الفرع أثناء الإغلاق. راجع مرجع الطلب في الفرع الأصلي.');clearDraftReference(d.id);currentKitchenDraft=null;cart=[];globalDiscountType='none';globalDiscountValue=0;const n=document.getElementById('orderNoteInput');if(n)n.value='';updateCartDisplay();draftStatusPanel();try{localStorage.setItem(r.sale.id,JSON.stringify(r.sale));printReceipt(r.sale);}catch(e){alert('الفاتورة أُغلقت وحُفظت. تعذرت الطباعة فقط، لا تكرر البيع.');}if(typeof loadProducts==='function')loadProducts();}
 catch(e){alert('لم يتأكد إغلاق الفاتورة: '+e.message+'\nطلب المطبخ والسلة لم يُمسحا. لا تسجل بيعًا جديدًا لنفس الطلب. أعد المحاولة بنفس طريقة السداد، أو راجع الطلب المسترجع.');}
}
window.addEventListener('DOMContentLoaded',()=>{draftStatusPanel();if(localStorage.getItem(activeDraftKey())||localStorage.getItem(draftIntentKey()))recoverLastKitchenDraft();});

window.addEventListener('SystemDataReady',()=>{draftStatusPanel();if(!currentKitchenDraft&&(localStorage.getItem(activeDraftKey())||localStorage.getItem(draftIntentKey())))recoverLastKitchenDraft();});
