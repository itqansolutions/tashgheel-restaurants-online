// Staff-only durable kitchen drafts. They are not sales or stock reservations.
/* enableKitchen says whether this tenant runs the kitchen DISPLAY. Plenty of shops
 * print a kitchen ticket and never open the kitchen screen; for them the ticket is
 * the delivery and the display must never be something a sale waits on. Sending and
 * printing are never gated by this: only the waiting is. */
window.kitchenEnabled = function(){
 try{
  const asObj = v => (v && typeof v === 'object') ? v : null;
  let s = null;
  try { s = asObj(window.EnhancedSecurity && window.EnhancedSecurity.getSecureData && window.EnhancedSecurity.getSecureData('shop_settings')); } catch(_) {}
  if (!s && window.DataCache) s = asObj(window.DataCache['shop_settings']);
  if (!s) { const raw = localStorage.getItem('shop_settings'); if (raw) s = asObj(JSON.parse(raw)); }
  if (s && s.enableKitchen === false) return false;
 } catch(_) {}
 return true;
};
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
 return {orderType:type,items:cart.map(i=>({id:String(i.product_id),name:i.name,code:i.code||'',qty:i.qty,price:i.price,sizeId:i.sizeId||null,sizeName:i.sizeName||'',addons:i.addons||[],options:i.options||[],note:i.note||'',discount:i.discount||{type:'none',value:0},lineId:i.lineId||null})),discount,tax,deliveryFee:type==='delivery'?Number(currentDeliveryFee||0):0,customer:currentCustomer?{...currentCustomer,address:type==='delivery'?selectedAddress:null}:null,salesman:document.getElementById('salesmanSelect')?.value||'',note:document.getElementById('orderNoteInput')?.value||'',pricing:{globalDiscountType,globalDiscountValue,currentOrderTaxes}};
}
// "Did the order change since it was sent?" compares what the cashier can actually
// change - the lines and the money - instead of a serialized snapshot. The old check
// compared JSON.stringify of a freshly built intent against the string the server
// stored from the original post. Those two strings differ after a reload even when
// nothing changed, because the server rebuilds every line from the catalog (addon
// key order, extra size/addon fields, numbers vs strings), so an untouched order
// looked "changed" and could never be closed. The check itself stays: a line whose
// quantity, price, discount or note changed is still caught, and a line that was
// never sent is caught by pendingKitchenLines().
function normLine(i){
 return [String(i.lineId||''),String(i.id||i.product_id||''),Number(i.qty||0).toFixed(3),
  Number(i.price||0).toFixed(2),String((i.discount&&i.discount.type)||'none'),
  Number((i.discount&&i.discount.value)||0).toFixed(2),String(i.note||'').trim()].join('|');
}
function linesSignature(list){return (list||[]).map(normLine).sort().join('~');}
function sameMoney(a,b){return Math.abs(Math.round((Number(a||0)-Number(b||0))*100))<1;}
function orderChangedSinceSend(d){
 if(!d)return true;
 const intent=currentDraftIntent();
 if(linesSignature(cart)!==linesSignature(d.items))return true;
 if(!sameMoney(intent.discount,d.discount))return true;
 if(!sameMoney(intent.tax,d.tax))return true;
 if(!sameMoney(intent.deliveryFee,d.deliveryFee))return true;
 if(String(intent.orderType||'')!==String(d.orderType||''))return true;
 if(String(intent.note||'').trim()!==String(d.note||'').trim())return true;
 const a=(intent.customer&&intent.customer.id)||'',b=(d.customer&&d.customer.id)||'';
 if(String(a)!==String(b))return true;
 return false;
}
// What the cart holds now versus what the kitchen was sent: used to offer the
// cashier a real way out instead of a dead end. Lines are matched by kitchen
// identity and by quantity, so a rebuilt line is not new, a smaller quantity is a
// removal, and only a real difference shows up in the prompt.
/* One shortage check for both buttons. A tracked product with less on the shelf than
 * the bill asks for is a shortage wherever the bill is closed from - the cash button
 * in the cart or the held list - and it is named here, before the kitchen gets the
 * order. An item with no recipe and no counted balance is unlimited by the shop's own
 * rule (the server marks it stockTracked), so it is never a shortage and stays
 * sellable. */
function trackedLineProduct(line,list){
 const raw=(line&&line.id!==undefined&&line.id!==null)?line.id:(line&&line.productId);
 const id=String(raw===undefined||raw===null?'':raw);
 if(!id)return null;
 const p=(list||[]).find(x=>String(x.id)===id);
 if(!p)return null;
 const type=p.itemType||p.type||'';
 if(type==='bundle'||type==='service')return null;
 return (p.stockTracked===true||p.trackStock===true)?p:null;
}
function trackedStockShortages(lines,products){
 const list=products||((window.DB&&window.DB.getParts)?window.DB.getParts():((window.DB&&window.DB.getProducts)?window.DB.getProducts():[]));
 const out=[];
 for(const line of (lines||[])){
  const p=trackedLineProduct(line,list);
  if(!p)continue;
  const available=Number(p.stock);
  if(!Number.isFinite(available))continue;
  const qty=Number((line&&line.qty)||0);
  if(available+1e-9<qty)out.push({id:p.id,name:p.name||(line&&line.name)||'',qty,available});
 }
 return out;
}
function trackedStockInLines(lines,products){
 const list=products||((window.DB&&window.DB.getParts)?window.DB.getParts():((window.DB&&window.DB.getProducts)?window.DB.getProducts():[]));
 return (lines||[]).some(line=>!!trackedLineProduct(line,list));
}
function stockShortageMessage(shortages,ar){
 const lines=(shortages||[]).map(s=>s.name+': '+(s.available<=0?(ar?'المخزون صفر':'stock is zero'):(ar?('المتاح '+s.available):('only '+s.available+' left'))));
 return (ar?'الفاتورة متقفلتش. الأصناف دي مخزونها مش كفاية:\n\n':'The bill was not closed. These items do not have enough stock:\n\n')+lines.join('\n')+'\n\n'+(ar?'راجع المخزون أو شيل الصنف من الطلب.':'Check the stock, or take the item off the order.');
}
function stockShortageAlert(shortages){
 if(!shortages||!shortages.length)return;
 return posAlert(stockShortageMessage(shortages,false),stockShortageMessage(shortages,true),
  {titleAr:'المخزون مش كفاية',titleEn:'Not enough stock',okAr:'تمام',okEn:'OK'});
}
window.trackedStockShortages=trackedStockShortages;
window.trackedStockInLines=trackedStockInLines;
window.posStockShortageAlert=stockShortageAlert;
function draftLineDiff(d){
 const sent=kitchenQtyMap((d&&d.items)||[]);
 const now=kitchenQtyMap(cart);
 const removed=[],changed=[],added=[];
 for(const [k,v] of now){
  const s=sent.get(k);
  if(!s){added.push(v.line);continue;}
  if(v.qty>s.qty)added.push({...v.line,qty:v.qty-s.qty});
  else if(v.qty<s.qty)removed.push({...s.line,qty:s.qty-v.qty});
  else if(Number(v.line.price)!==Number(s.line.price)||String(v.line.note||'')!==String(s.line.note||''))changed.push(v.line);
 }
 for(const [k,v] of sent)if(!now.has(k))removed.push({...v.line,qty:v.qty});
 return {removed,changed,added};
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
async function recoverLastKitchenDraft(){if(!window.kitchenEnabled())return;if(window.draftRecovering)return;window.draftRecovering=true;const recoveryKey=draftIntentKey(),recoveryBranch=localStorage.getItem('activeBranchId');try{
 const pending=JSON.parse(localStorage.getItem(draftIntentKey())||'null');const id=localStorage.getItem(activeDraftKey())||pending?.payload?.id;if(!id)return posAlert('No saved kitchen order to recover.', 'لا يوجد مرجع طلب محفوظ.');
 let d;if(pending){const r=await apiFetch('/kitchen-drafts',{method:'POST',body:JSON.stringify(pending.payload)});if(!r?.success)throw Error('لم يتأكد الطلب.');d=r.draft;}else d=await apiFetch('/kitchen-drafts/'+id);
 if(recoveryKey!==draftIntentKey()||recoveryBranch!==localStorage.getItem('activeBranchId'))throw Error('تغير الفرع أثناء الاسترجاع. ارجع لفرع الطلب.');
 if(d.status==='voided'){try{clearDraftReference(d.id);localStorage.removeItem(draftIntentKey());}catch(_){}currentKitchenDraft=null;return posAlert('This kitchen order was voided. The cart is free for a new order.', 'طلب المطبخ ده اتلغى. السلة فاضية لطلب جديد.');}
 if(d.status==='closed'){posAlert('This order is already closed. Invoice reference: '+d.saleId+'. Do not record a second sale for it.', 'الطلب ده اتقفل بالفعل. رقم الفاتورة: '+d.saleId+'. متسجلش بيع تاني عليه.');if(await posConfirm('The order is already closed. Start a new cart?', 'الطلب اتقفل خلاص. تحب تبدأ سلة جديدة؟', {titleAr:'سلة جديدة', titleEn:'New cart', okAr:'ابدأ', okEn:'Start'})){clearDraftReference(d.id);const pending=JSON.parse(localStorage.getItem(draftIntentKey())||'null');if(pending?.payload?.id===d.id)localStorage.removeItem(draftIntentKey());currentKitchenDraft=null;cart=[];updateCartDisplay();draftStatusPanel();}return;}
 if(localStorage.getItem(activeDraftKey())&&localStorage.getItem(activeDraftKey())!==id)throw Error('تغير الطلب النشط أثناء الاسترجاع، حدّث القائمة.');localStorage.setItem(activeDraftKey(),d.id);localStorage.removeItem(draftIntentKey());restoreDraft(d);
 }catch(e){
  const gone=/not found|404|غير موجود/i.test(String(e&&e.message||''));
  if(gone){
   // The kitchen order this till remembered is gone (deleted or closed on another
   // device). Clear the reference so the cashier can carry on instead of being
   // stuck on a message about a kitchen order that no longer exists.
   try{const p=JSON.parse(localStorage.getItem(draftIntentKey())||'null');if(p&&p.payload&&p.payload.id)clearDraftReference(p.payload.id);}catch(_){}
   try{localStorage.removeItem(draftIntentKey());localStorage.removeItem(activeDraftKey());}catch(_){}
   currentKitchenDraft=null;draftStatusPanel();
   posAlert('طلب المطبخ القديم مش موجود خلاص (اتقفل أو اتحذف من جهاز تاني)، فاتمسح مرجعه. تقدر تقفل البيع عادي.', 'The kitchen order this till remembered no longer exists, so its reference was cleared. You can close the sale normally.');
  } else if(!window.kitchenEnabled()){
   // Nothing to recover on a screen this shop never opens, and a stale reference is
   // never a reason to stop selling.
   try{localStorage.removeItem(draftIntentKey());localStorage.removeItem(activeDraftKey());}catch(_){}
   currentKitchenDraft=null;draftStatusPanel();
  } else posAlert('تعذر استرجاع الطلب، البيع العادي متوقف حتى التحقق: '+e.message);
 }finally{window.draftRecovering=false;}}
async function draftPaymentGate(){
 // No kitchen for this tenant: no kitchen order exists to be checked, so nothing
 // about the kitchen may stand between the cashier and the close button.
 // No kitchen display for this tenant: the printed ticket is the delivery, so a
 // kitchen order's screen state is never a reason to hold the bill.
 if(!window.kitchenEnabled())return false;
 // Closing a bill needs a shift to book the sale against, so it is refused here
 // with the same message and the same open-shift action as the cart and hold.
 if(window.hasOpenShift && !window.hasOpenShift()){ if(window.requireOpenShift)window.requireOpenShift(); return true; }
 if(window.draftRecovering||window.kitchenDraftSending){posAlert('Wait for the kitchen send or the recovery to finish first.', 'انتظر تأكيد حفظ أو استرجاع طلب المطبخ أولًا.');return true;}
 const other=foreignDraftReference();
 if(other){
  // An order left open in another branch is worth a question, not a locked till: the
  // cashier can be standing at this branch with a customer in front of them.
  const go=await posConfirm('An order is still open in another branch ('+other+').\nStart a new sale here anyway?',
   'في طلب لسه مفتوح في فرع تاني ('+other+').\nأبدأ بيع جديد هنا برضه؟',
   {titleAr:'طلب مفتوح في فرع تاني', titleEn:'Order open in another branch', okAr:'ابدأ', okEn:'Start', cancelAr:'رجوع', cancelEn:'Back'});
  return !go;
 }
 if(currentKitchenDraft){if(currentKitchenDraft.branchId!==localStorage.getItem('activeBranchId')){posAlert('This order belongs to another branch. Switch back to that branch before closing it.', 'فرع الطلب تغير. ارجع لفرعه قبل الإغلاق.');return true;}return false;}
 if(localStorage.getItem(draftIntentKey())||localStorage.getItem(activeDraftKey())){
  // A stored reference means this order was opened in the kitchen earlier in this
  // session or before a reload. Recover it, and if it came back open with the same
  // contents, closing it is exactly what the cashier asked for: do not stop them.
  await recoverLastKitchenDraft();
  if(currentKitchenDraft&&currentKitchenDraft.status==='open'){
   if(currentKitchenDraft.branchId&&currentKitchenDraft.branchId!==localStorage.getItem('activeBranchId')){posAlert('This order belongs to another branch. Switch back to that branch before closing it.', 'فرع الطلب تغير. ارجع لفرعه قبل الإغلاق.');return true;}
   if(!orderChangedSinceSend(currentKitchenDraft))return false;
   // Whatever changed, the cashier gets a way through here: the close path sends
   // the change and prints a MODIFIED ticket. Nothing about the kitchen screen is
   // allowed to stop the sale, so this is not a block.
   return false;
  }
  // Nothing came back: the reference was stale, so the cashier is free to close a
  // normal sale instead of being locked out.
  return false;
 }
 return false;
}
function draftUserPrefix(){const u=typeof getCurrentUser==='function'?getCurrentUser():{};return 'kitchen_draft_intent_v2:'+localStorage.getItem('tenant_id')+':'+(u.id||u._id||u.username||'unknown')+':';}
function draftIntentKey(){return draftUserPrefix()+localStorage.getItem('activeBranchId');}
function foreignDraftReference(){const prefix=draftUserPrefix();for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith(prefix)&&!k.includes(':tender:')&&k!==draftIntentKey()&&k!==activeDraftKey())return k.slice(prefix.length).replace(/:active$/,'');}return null;}
function draftStatusPanel(){
 if(!document.getElementById('kitchenDraftResponsive')){const style=document.createElement('style');style.id='kitchenDraftResponsive';style.textContent='@media(max-width:767px){html,body{max-width:100vw!important;overflow-x:clip!important}#cartSidebar:not(.hidden){width:100vw!important;max-width:100vw!important;min-width:0!important;left:0!important;right:0!important;box-sizing:border-box}#kitchenDraftStatus{overflow-wrap:anywhere}#kitchenDraftList{box-sizing:border-box}}';document.head.append(style);}
 /* With no kitchen display nothing is ever pending in the kitchen: the ticket that
  * printed is the whole delivery, so the strip that says "sent and not closed yet"
  * has nothing to report and must not appear. */
 if(!window.kitchenEnabled()){const off=document.getElementById('kitchenDraftStatus');if(off)off.remove();return;}
 let panel=document.getElementById('kitchenDraftStatus');if(!currentKitchenDraft){if(panel)panel.remove();return;}if(!panel){panel=document.createElement('div');panel.id='kitchenDraftStatus';panel.style.cssText='margin:8px 0;padding:8px 10px;border:1px solid #d97706;background:#fffbeb;color:#78350f;border-radius:8px;font-size:12px;line-height:1.6;display:flex;align-items:center;gap:8px;flex-wrap:wrap';document.getElementById('sendKitchenBtn')?.parentElement.after(panel);}
 const stalePanel=document.getElementById('kitchenDraftStatus');if(stalePanel)stalePanel.remove();if(!currentKitchenDraft)return;
}

// Held button in the POS header is the single entry point: it resumes a kitchen
// order by id, so the cart strip is not needed any more.
window.resumeKitchenDraftById=async function(id){
 const kdAr=()=>(localStorage.getItem('pos_language')||'en')==='ar';
 const L=(en,ar)=>kdAr()?ar:en;
 try{
  if(localStorage.getItem(draftIntentKey())||localStorage.getItem(tenderKey()))throw Error(L('Review the last unsettled order before resuming a different one.','راجع آخر طلب غير محسوم الأول قبل ما ترجع طلب مختلف.'));
  const fresh=await apiFetch('/kitchen-drafts/'+id);
  if(fresh.status!=='open')throw Error(L('This order is already closed. Open the list again.','الطلب ده اتقفل بالفعل. افتح القائمة تاني.'));
  localStorage.setItem(activeDraftKey(),fresh.id);
  const pending=JSON.parse(localStorage.getItem(draftIntentKey())||'null');
  if(pending?.payload?.id===fresh.id)localStorage.removeItem(draftIntentKey());
  restoreDraft(fresh);
  /* The order is open on the till now. A parked cart pointing at it is the same order,
   * so it leaves the held list instead of sitting there as a second copy. */
  try{if(window.dropHeldOrdersForDraft)window.dropHeldOrdersForDraft(fresh.id);}catch(_){}
  return true;
 }catch(e){posAlert(e.message||String(e));return false;}
};

async function openKitchenDrafts(){
  const kdAr=()=>(localStorage.getItem('pos_language')||'en')==='ar';
  const L=(en,ar)=>kdAr()?ar:en;
  const esc=draftText;
  const timeOf=v=>{try{return v?(window.formatClockTime?window.formatClockTime(v):new Date(v).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hour12:false})):'';}catch(e){return '';}};
  try{
    const drafts=await apiFetch('/kitchen-drafts');
    let modal=document.getElementById('kitchenDraftList');
    if(!modal){modal=document.createElement('dialog');modal.id='kitchenDraftList';modal.style.cssText='margin:auto;padding:0;border:0;border-radius:16px;width:520px;max-width:95vw;max-height:88vh;overflow:hidden;background:#fff;color:#0f172a;box-shadow:0 24px 60px rgba(15,23,42,.3)';document.body.append(modal);}
    modal.setAttribute('dir',kdAr()?'rtl':'ltr');
    modal.innerHTML='<div style="padding:14px 18px;border-bottom:1px solid #e2e8f0;background:#fffbeb">'
      +'<div style="font-weight:800;font-size:15px">'+esc(L('Open kitchen orders','طلبات المطبخ المفتوحة'))+'</div>'
      +'<div style="font-size:12px;color:#78350f;margin-top:4px;line-height:1.6">'+esc(L('Sent to the kitchen and not closed yet. Not sales, and they do not hold stock.','اتبعتت للمطبخ ولسه متقفلتش. مش مبيعات ومش بتحجز مخزون.'))+'</div>'
      +'</div>';
    const rows=document.createElement('div');rows.id='draftRows';rows.style.cssText='max-height:58vh;overflow:auto';
    const foot=document.createElement('div');foot.style.cssText='padding:12px 18px;border-top:1px solid #e2e8f0;text-align:end';
    const closeBtn=document.createElement('button');closeBtn.type='button';closeBtn.id='closeDraftList';closeBtn.textContent=L('Close','إغلاق');
    closeBtn.style.cssText='border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:10px;padding:9px 16px;font-weight:700;cursor:pointer';
    closeBtn.onclick=()=>modal.close();
    foot.append(closeBtn);
    modal.append(rows);modal.append(foot);
    if(!drafts||!drafts.length){
      const empty=document.createElement('div');empty.style.cssText='padding:24px 18px;text-align:center;color:#64748b;font-size:13px';
      empty.textContent=L('No open kitchen orders right now.','مفيش طلبات مفتوحة على المطبخ دلوقتي.');
      rows.append(empty);
    }
    for(const d of (drafts||[])){
      const row=document.createElement('button');row.type='button';
      row.style.cssText='display:block;width:100%;text-align:start;background:#fff;border:0;border-bottom:1px solid #eef2f7;padding:12px 18px;cursor:pointer;font:inherit';
      const meta=[timeOf(d.sentAt), d.orderType==='delivery'?L('Delivery','توصيل'):L('Takeaway','تيك أواي'), (d.items||[]).length+' '+L('items','صنف'), d.customer&&d.customer.name?d.customer.name:''].filter(Boolean).join(' \u2022 ');
      const items=(d.items||[]).map(i=>i.qty+'\u00d7 '+i.name).join('، ');
      row.innerHTML='<div style="display:flex;justify-content:space-between;gap:8px;font-weight:800;font-size:14px"><span>'+esc(d.id.slice(-8))+'</span><span>'+esc(Number(d.total||0).toFixed(2))+' '+esc(L('EGP','ج.م'))+'</span></div>'
        +'<div style="font-size:12px;color:#475569;margin-top:3px">'+esc(meta)+'</div>'
        +'<div style="font-size:12px;color:#64748b;margin-top:3px">'+esc(items)+'</div>'
        +'<div style="font-size:12px;color:#1d4ed8;margin-top:6px;font-weight:800">'+esc(L('Tap to resume this order','اضغط لاستكمال الطلب ده'))+'</div>';
      row.onclick=async()=>{
        try{
          if(cart.length&&!(await posConfirm('Resuming this order replaces the current cart. Continue?','استرجاع الطلب هيستبدل السلة الحالية. تحب نكمل؟',{titleAr:'استرجاع طلب',titleEn:'Resume order',okAr:'استرجاع',okEn:'Resume'})))return;
          if(localStorage.getItem(draftIntentKey())||localStorage.getItem(tenderKey()))throw Error(L('Review the last unsettled order before resuming a different one.','راجع آخر طلب غير محسوم الأول قبل ما ترجع طلب مختلف.'));
          const fresh=await apiFetch('/kitchen-drafts/'+d.id);
          if(fresh.status!=='open')throw Error(L('This order is already closed. Reopen the list.','الطلب ده اتقفل بالفعل. افتح القائمة تاني.'));
          localStorage.setItem(activeDraftKey(),fresh.id);
          const pending=JSON.parse(localStorage.getItem(draftIntentKey())||'null');
          if(pending?.payload?.id===fresh.id)localStorage.removeItem(draftIntentKey());
          restoreDraft(fresh);
          modal.close();
        }catch(e){posAlert(e.message||String(e));}
      };
      rows.append(row);
    }
    modal.showModal();
  }catch(e){posAlert('The open kitchen orders could not be loaded: '+(e.message||''),'مقدرناش نحمّل طلبات المطبخ المفتوحة: '+(e.message||''));}
}
function newLineId(){try{return crypto.randomUUID();}catch(e){return 'L-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);}}
/* A shop that runs without the kitchen display has no screen to close a kitchen order
 * on, so this till never creates one: the printed ticket is the delivery, and the order
 * is parked as an ordinary held order. These two helpers remember which cart already
 * had its ticket so the close press does not print a second one. */
function ticketPrintedKey(){return 'pos_printed_tickets:'+localStorage.getItem('tenant_id')+':'+localStorage.getItem('activeBranchId');}
function ticketAlreadyPrinted(fp){try{const a=JSON.parse(localStorage.getItem(ticketPrintedKey())||'[]');return Array.isArray(a)&&a.includes(fp);}catch(_){return false;}}
function rememberTicketPrinted(fp){try{const a=JSON.parse(localStorage.getItem(ticketPrintedKey())||'[]');const n=(Array.isArray(a)?a:[]).filter(x=>x!==fp);n.push(fp);localStorage.setItem(ticketPrintedKey(),JSON.stringify(n.slice(-40)));}catch(_){}}
/* Print the kitchen ticket straight from the cart, with no kitchen order behind it. */
async function printCartTicketNoDisplay(){
 const user=(typeof getCurrentUser==='function')?getCurrentUser():null;
 const type=document.querySelector('input[name="orderType"]:checked')?.value||'take_away';
 const ticket={orderNo:'',kotId:'',date:new Date().toISOString(),orderType:type,tableName:(typeof currentDineInOrder!=='undefined'&&currentDineInOrder&&currentDineInOrder.tableName)||'',cashier:(user&&(user.fullName||user.username))||'',note:document.getElementById('orderNoteInput')?.value||'',items:cart.map(i=>({id:String(i.product_id),name:i.name,qty:Number(i.qty)||0,price:Number(i.price)||0,sizeName:i.sizeName||'',addons:i.addons||[],options:i.options||[],note:i.note||''}))};
 if(!ticket.items.length)return;
 if(!window.printKitchenTickets)return;
 try{await window.printKitchenTickets(ticket,{});}catch(e){console.error('Kitchen ticket print failed',e);}
}
// A line the menu no longer holds blocks both the send and the close, and the server
// only says "not found". Name the lines here so the cashier knows what to take out.
function missingCartLines(){
 try{
  const parts=(window.DB&&window.DB.getParts)?window.DB.getParts():[];
  if(!Array.isArray(parts)||!parts.length)return [];
  const known=new Set(parts.map(p=>String(p&&(p.id!==undefined?p.id:p._id))));
  return cart.filter(line=>!known.has(String(line.product_id))).map(line=>line.name||String(line.product_id));
 }catch(_){return [];}
}
function ensureCartLineIds(){cart.forEach(line=>{if(!line.lineId)line.lineId=newLineId();});}
// How much of each cart line already went to the kitchen, keyed by the line id
// the server keeps on the draft. Survives a reload because it comes from the draft.
function kitchenLineSignature(i){return [String(i.id||i.product_id||''),String(i.sizeId||''),(i.addons||[]).map(a=>String(a.id)).sort().join('+'),(i.options||[]).map(o=>String(o.groupId)+':'+String(o.productId)).sort().join('+'),String(i.note||'')].join('|');}
// The kitchen identity of a line: the dish, its size, its addons and its options.
// The server rebuilds a line from the catalog when it comes back, so the note, the
// field order and the line id can all differ for the same food. Matching on this key
// is what stops a line the kitchen already has from looking like a new line, and it
// is what makes a removed line read as a removal instead of an addition.
function kitchenLineKey(i){return [String(i.product_id||i.productId||i.id||''),String(i.sizeId||''),(i.addons||[]).map(a=>String(a.id)).sort().join('+'),(i.options||[]).map(o=>String(o.groupId)+':'+String(o.productId)).sort().join('+')].join('|');}
function kitchenQtyMap(list){const m=new Map();(list||[]).forEach(i=>{const k=kitchenLineKey(i);const cur=m.get(k)||{qty:0,line:i};cur.qty+=(Number(i.qty)||0);m.set(k,cur);});return m;}
// How much of each line already went to the kitchen: by line id when the server kept
// one, and by kitchen identity for everything else.
function draftSentQty(){const sent={};(currentKitchenDraft?.items||[]).forEach(i=>{if(i.lineId)sent['L:'+i.lineId]=(sent['L:'+i.lineId]||0)+(Number(i.qty)||0);const k='K:'+kitchenLineKey(i);sent[k]=(sent[k]||0)+(Number(i.qty)||0);});return sent;}
// The lines added since the last kitchen send: new lines, plus the extra
// quantity of a line that was already sent.
function pendingKitchenLines(){
 ensureCartLineIds();
 const sent=draftSentQty(),out=[];
 cart.forEach(line=>{
  const already=sent['L:'+line.lineId]??sent['K:'+kitchenLineKey(line)]??0;const delta=(Number(line.qty)||0)-already;
  if(!(delta>0))return;
  out.push({lineId:newLineId(),id:String(line.product_id),name:line.name,code:line.code||'',qty:delta,price:line.price,sizeId:line.sizeId||null,sizeName:line.sizeName||'',addons:line.addons||[],options:line.options||[],note:line.note||'',discount:line.discount||{type:'none',value:0}});
 });
 return out;
}
function draftAsTicket(draft){return {...draft,orderNo:draft.orderNo||'',kotId:'KOT-'+String(draft.id).slice(-8),receiptNo:draft.orderNo||('KOT-'+String(draft.id).slice(-8)),date:draft.sentAt||new Date().toISOString(),cashier:draft.openedBy||'',isKitchenDraft:true};}
async function printDraftTicket(draft,items,addition,batchNo){
 try{
  if(!window.printKitchenTickets||!items||!items.length)return;
  const summary=await window.printKitchenTickets(Object.assign(draftAsTicket(draft),{items}),{addition:!!addition,batchNo:batchNo});
  const why=window.kitchenPrintMessage?window.kitchenPrintMessage(summary):'';
  if(why)posAlert(why);
 }catch(e){console.error('Kitchen ticket print failed',e);}
}
async function sendOrdinaryKitchenDraft(opts){const keepCart=!!(opts&&opts.keepCart);const force=!!(opts&&opts.force);
 if(!force&&(!window.electronAPI?.isWebAdapter||localStorage.getItem('pos_is_offline')==='true')){posAlert('The server connection is needed to send a kitchen order.', 'يلزم اتصال الخادم لإرسال طلب مطبخ دائم.');return false;}
 if(currentDineInOrder){
  try{
   const orderId=currentDineInOrder.id||currentDineInOrder._id;
   const r=await apiFetch('/orders/'+orderId+'/send',{method:'POST'});
   if(r?.nothingToSend)return posAlert('Nothing new to send: every line is already in the kitchen.', 'مفيش أصناف جديدة — كل الأصناف اتبعتت للمطبخ خلاص.');
   if(!r?.success)return posAlert('The send was not confirmed.', 'لم يتأكد الإرسال.');
   try{
    const order=await apiFetch('/orders/'+orderId);
    const batchItems=((order&&order.items)||[]).filter(i=>i.kitchenStatus!=='cancelled'&&Number(i.batchNo)===Number(r.batchNo)).map(i=>({id:i.productId,name:i.name,qty:i.qty,price:i.price,sizeName:(i.modifiers&&i.modifiers.stockSelection&&i.modifiers.stockSelection.sizeName)||'',addons:(i.modifiers&&i.modifiers.stockSelection&&i.modifiers.stockSelection.addons)||[],options:(i.modifiers&&i.modifiers.stockSelection&&i.modifiers.stockSelection.options)||[],note:i.note||''}));
    const user=(typeof getCurrentUser==='function')?getCurrentUser():null;
    if(batchItems.length&&window.printKitchenTickets)await window.printKitchenTickets({orderNo:(order&&order.orderNo)||'',kotId:'KOT-'+String(orderId).slice(-4),date:new Date().toISOString(),tableName:(order&&order.tableName)||currentDineInOrder.tableName||'',cashier:(user&&(user.fullName||user.username))||'',items:batchItems},{addition:Number(r.batchNo)>1,batchNo:r.batchNo});
   }catch(e){console.error('Kitchen ticket print failed',e);}
   posAlert('أُرسل طلب الطاولة للمطبخ'+(r.sentCount?' ('+r.sentCount+' صنف)':'')+' دون خصم المخزون.');
   return true;
  }catch(e){posAlert('لم يتأكد الإرسال: '+e.message);return false;}
 }
 if(localStorage.getItem(activeDraftKey())&&!currentKitchenDraft){
  if(window.kitchenEnabled()){await recoverLastKitchenDraft();posAlert('Review the recovered order before sending again.', 'راجع الطلب المسترجع قبل أي إرسال جديد.');}
  // No kitchen display: a stored reference is not something to recover on a screen
  // this shop never opens. Drop it and send the cart as it stands.
  else {try{localStorage.removeItem(activeDraftKey());localStorage.removeItem(draftIntentKey());}catch(_){}}
 }
 if(!cart.length){posAlert('The cart is empty.', 'السلة فاضية.');return false;}
 if(foreignDraftReference()){
  // No kitchen display: a reference left in another branch points at an order no
  // screen here will ever close, so it must not stand between the cashier and a sale.
  if(window.kitchenEnabled()){posAlert('Settle the open kitchen order in the other branch first.', 'راجع طلب المطبخ غير المحسوم في الفرع السابق أولًا.');return false;}
  try{localStorage.removeItem(draftIntentKey());localStorage.removeItem(activeDraftKey());}catch(_){}
 }
 if(window.kitchenDraftSending)return false;window.kitchenDraftSending=true;
 const sendKey=draftIntentKey(),sendBranch=localStorage.getItem('activeBranchId');
 try{
  const type=document.querySelector('input[name="orderType"]:checked')?.value||'take_away';
  if(type==='dine_in')throw Error('استخدم طلب الطاولة الحالي من إدارة الصالة.');
  if(type==='delivery'&&(!currentCustomer||!selectedAddress))throw Error('حدد عميل وعنوان التوصيل أولًا.');
  const intent=currentDraftIntent();

  /* No kitchen display on this shop: no kitchen order is created at all, because
   * nothing here could ever close one. The ticket prints from the cart and the order
   * is parked as a held order, so Hold, the table picker and a new sale are never
   * walled off by a record that no screen can finish. */
  if(!window.kitchenEnabled()){
   const fp=JSON.stringify(intent);
   // A legacy kitchen order already printed its ticket when it was sent; this only
   // prints for a cart that has not been sent anywhere yet.
   if(!currentKitchenDraft&&!ticketAlreadyPrinted(fp)){await printCartTicketNoDisplay();rememberTicketPrinted(fp);}
   if(!keepCart&&window.parkOrderAfterSend){window.parkOrderAfterSend({id:'local-'+newLineId(),orderNo:'',localOnly:true});return true;}
   return true;
  }

  // This order already went to the kitchen once: send only what was added since,
  // and print an additions ticket with only those lines.
  if(currentKitchenDraft){
   const newLines=pendingKitchenLines();
   if(!newLines.length)return posAlert('Nothing new to send: every line is already in the kitchen. Add a line if you want to send again.', 'مفيش أصناف جديدة — كل الأصناف اتبعتت للمطبخ خلاص. ضيف صنف جديد لو عايز تبعت تاني.');
   const r=await apiFetch('/kitchen-drafts/'+currentKitchenDraft.id+'/items',{method:'POST',body:JSON.stringify({intent,newLines})});
   if(!r?.success)throw Error(r?.error||'لم يؤكد الخادم إضافة الأصناف.');
   currentKitchenDraft=r.draft;try{draftStatusPanel();}catch(_){}
   const sentLines=(r.addedItems&&r.addedItems.length)?r.addedItems:newLines;
   await printDraftTicket(r.draft,sentLines,true,r.batchNo);
   if(!keepCart&&window.parkOrderAfterSend){window.parkOrderAfterSend(r.draft);return true;}
   posAlert('اتبعت للمطبخ '+sentLines.length+' صنف جديد. الأصناف اللي اتبعتت قبل كده مش هتتطبع تاني.');return true;
  }

  const fingerprint=JSON.stringify(intent);let saved=JSON.parse(localStorage.getItem(draftIntentKey())||'null');// A saved send that never confirmed, with contents the cart no longer has, is dead
// weight: the kitchen never received it, so drop it and send what is in the cart now.
if(saved&&saved.fingerprint!==fingerprint)saved=null;if(!saved){saved={fingerprint,payload:{id:newLineId(),...intent}};localStorage.setItem(draftIntentKey(),JSON.stringify(saved));}
  const r=await apiFetch('/kitchen-drafts',{method:'POST',body:JSON.stringify(saved.payload)});if(!r?.success)throw Error('لم يؤكد الخادم حفظ الطلب.');if(sendKey!==draftIntentKey()||sendBranch!==localStorage.getItem('activeBranchId'))throw Error('تغير الفرع أثناء الإرسال. مرجع الطلب محفوظ في الفرع الأصلي، استرجعه هناك.');if(r.draft.status!=='open')throw Error('الطلب أُغلق بالفعل. استرجع حالة الطلب قبل المتابعة.');
  // From here the kitchen already has the order: a screen fault must not tell the
  // cashier nothing was sent, or he sends a second ticket for the same food.
  try{restoreDraft(r.draft);}catch(err){console.warn('Kitchen draft could not be shown on screen',err);}
  localStorage.setItem(activeDraftKey(),r.draft.id);localStorage.removeItem(draftIntentKey());try{draftStatusPanel();}catch(_){}
  await printDraftTicket(r.draft,r.draft.items,false,1);
  // Ali's flow: the send both prints the ticket and parks the order, so the cart is
  // never left half-sent. The close path asks for the cart to stay so it can close it.
  if(!keepCart&&window.parkOrderAfterSend){window.parkOrderAfterSend(r.draft);return true;}
  // The close path keeps the cart and closes the bill in the same press. Telling the
  // cashier there that "no invoice was closed" is false there, and it reads like a
  // refusal, so it only speaks when the send really is the end of the flow.
  if(!keepCart)posAlert('Kitchen order saved. No stock was deducted and no invoice was closed.', 'حُفظ طلب المطبخ دون خصم مخزون أو إنشاء فاتورة مغلقة.');return true;
 }catch(e){const info=(window.posErrorInfo?window.posErrorInfo(e):{en:e.message,ar:e.message});
  const gone=missingCartLines();
  const goneEn=gone.length?('\nThese lines are not in the menu any more: '+gone.join(', ')+'. Remove them from the cart and send again.'):'';
  const goneAr=gone.length?('\nالأصناف دي مش في القائمة دلوقتي: '+gone.join('، ')+'. شيلها من السلة وابعت تاني.'):'';
  // The old text sent the cashier to the kitchen list to recover a half-sent order.
  // There is no half-sent order any more: the cart is intact and the two ways out are
  // in front of them - send again, or void the order.
  posAlert('The kitchen did not confirm this order, so nothing was sent.\n'+info.en+goneEn+'\nThe cart is unchanged. Press "Kitchen" to send it again, or "Void order" to start over.',
   'المطبخ ما أكدش الطلب ده، فمفيش حاجة اتبعتت.\n'+info.ar+goneAr+'\nالسلة زي ما هي. اضغط "المطبخ" تبعت تاني، أو "إلغاء الطلب" تبدأ من جديد.',
   {titleAr:'المطبخ ما أكدش', titleEn:'Kitchen did not confirm', okAr:'تمام', okEn:'OK'});}finally{window.kitchenDraftSending=false;}
}
/* The close path: send the bill's contents (printing the ticket) and keep the cart so
 * the same press closes it. */
/* The close path forces the attempt: a stale offline flag must never be the reason a
 * bill closes without the kitchen receiving it. If the server really is unreachable
 * the attempt fails and the cashier is asked before anything is saved. */
window.sendUnsentBeforeClose=function(){return sendOrdinaryKitchenDraft({keepCart:true,force:true});};
/* A kitchen ticket needs the server. Offline the bill still has to close: there is no
 * kitchen to send to, and refusing the close would trap the cashier. */
window.kitchenSendPossible=function(){return !!(window.electronAPI&&window.electronAPI.isWebAdapter)&&localStorage.getItem('pos_is_offline')!=='true';};

/* Resuming a parked order re-attaches the kitchen order it was sent as, so closing it
 * finishes that order instead of sending a second one. */
window.attachKitchenDraft=async function(id){
 if(!id)return null;
 try{
  const d=await apiFetch('/kitchen-drafts/'+id);
  if(!d||!d.id)return null;
  if(d.status!=='open'){
   posAlert('The kitchen order behind this held order is no longer open ('+(d.status||'unknown')+'). The cart is intact; closing it sends a fresh kitchen ticket.',
    'طلب المطبخ اللي ورا الطلب المعلق ده مش مفتوح خلاص ('+(d.status||'غير معروف')+'). السلة زي ما هي، ولو قفلتها هيتطبع تيكيت مطبخ جديد.');
   return null;
  }
  currentKitchenDraft=d;localStorage.setItem(activeDraftKey(),d.id);draftStatusPanel();
  return d;
 }catch(e){console.warn('Kitchen order could not be attached',e);return null;}
};

async function closeOrdinaryKitchenDraft(method){
 const d=currentKitchenDraft;if(!d)return;const closeKey=activeDraftKey();
 if(localStorage.getItem(closeKey)!==d.id){
  // The order in front of the cashier is the one to close. A reference that drifted
  // (another tab, a cleared key) is repaired here instead of refusing the bill.
  try{localStorage.setItem(closeKey,d.id);}catch(_){}
 }
 if(d.branchId&&d.branchId!==localStorage.getItem('activeBranchId'))return posAlert("Pick this order's branch and recover it before closing.", 'أعد اختيار فرع الطلب واسترجعه قبل الإغلاق.');
 if(orderChangedSinceSend(d)){
  const pending=pendingKitchenLines();
  const before=draftLineDiff(d);
  // Pure additions: the additions route is the right one and its wording is right.
  // A removal is never "added", so this prompt is only offered when nothing came off
  // the order and nothing was edited.
  if(pending.length&&!before.removed.length&&!before.changed.length){
   // New lines never reached the kitchen. Send them now, print the additions ticket,
   // and carry on closing: the cashier should not have to hunt for a button.
   const go=await posConfirm(pending.length+' new item(s) were added after the order went to the kitchen.\nSend them now (an additions ticket prints) and close the bill?',
    'في '+pending.length+' صنف اتضافوا بعد ما الطلب اتبعت للمطبخ.\nأبعتهم دلوقتي (هيتطبع تيكيت إضافة) وأقفل الفاتورة؟',
    {titleAr:'أصناف جديدة', titleEn:'New items', okAr:'إرسال وإغلاق', okEn:'Send and close', cancelAr:'رجوع', cancelEn:'Back'});
   if(!go)return;
   let add;try{add=await apiFetch('/kitchen-drafts/'+d.id+'/items',{method:'POST',body:JSON.stringify({intent:currentDraftIntent(),newLines:pending})});}
   catch(e){const info=(window.posErrorInfo?window.posErrorInfo(e):{en:e.message,ar:e.message});return posAlert('The new items did not reach the kitchen: '+info.en+'\nNothing was closed.','الأصناف الجديدة مروحتش للمطبخ: '+info.ar+'\nالفاتورة متقفلتش.');}
   if(!add||!add.success)return posAlert('The new items did not reach the kitchen. Nothing was closed.','الأصناف الجديدة مروحتش للمطبخ. الفاتورة متقفلتش.');
   if(add.draft)currentKitchenDraft=add.draft;draftStatusPanel();
   /* The prompt promised a ticket, so it is printed here exactly as the Kitchen button
    * prints one: the server's batch number and the lines it accepted. A shop that runs
    * on paper alone has no other way to see what was added. printDraftTicket speaks up
    * when the print does not go through, the same way the manual send does. */
   const addedLines=(add.addedItems&&add.addedItems.length)?add.addedItems:pending;
   await printDraftTicket(add.draft||d,addedLines,true,add.batchNo);
  }
  // The order was edited after it went to the kitchen: removals or changed lines.
  // The cashier gets the way out here instead of being told to walk to the kitchen
  // screen, which was a dead end: the additions route only adds, and clear and hold
  // both refuse an open kitchen order.
  const diff=draftLineDiff(currentKitchenDraft||d);
  if(diff.removed.length||diff.changed.length){
  const ar=(localStorage.getItem('pos_language')||'en')==='ar';
  const show=i=>i.qty+'× '+i.name;
  const lines=[];
  if(diff.removed.length)lines.push((ar?'هتشيل: ':'Remove: ')+diff.removed.map(show).join(ar?'، ':', '));
  if(diff.changed.length)lines.push((ar?'هتعدّل: ':'Change: ')+diff.changed.map(show).join(ar?'، ':', '));
  if(diff.added.length)lines.push((ar?'هتضيف: ':'Add: ')+diff.added.map(show).join(ar?'، ':', '));
  // A removal is named as a removal. The kitchen already cooked that line, so the
  // prompt and the ticket have to say what came off the order, never that something
  // was added. Sending the change through the revise route is the way out: it prints
  // a MODIFIED ticket that carries the removed line.
  const headEn=diff.removed.length?(diff.removed.length+' item(s) were removed after the order went to the kitchen.'):'This order changed after it went to the kitchen.';
  const headAr=diff.removed.length?(diff.removed.length+' صنف اتشال بعد ما الطلب اتبعت للمطبخ.'):'الطلب اتغير بعد ما اتبعت للمطبخ.';
  const go=await posConfirm(headEn+'\n'+lines.join('\n')+'\nSend the change to the kitchen and print a MODIFIED ticket, then close the bill on what the cart holds?',
   headAr+'\n'+lines.join('\n')+'\nأبعت التعديل للمطبخ وأطبع تيكيت تعديل، وبعدها نقفل الفاتورة على اللي في السلة؟',
   {titleAr:'تعديل طلب في المطبخ', titleEn:'Change the kitchen order', okAr:'تعديل وإرسال', okEn:'Send change', cancelAr:'رجوع', cancelEn:'Back'});
  if(!go)return;
  let rev;try{rev=await apiFetch('/kitchen-drafts/'+d.id+'/revise',{method:'POST',body:JSON.stringify({intent:currentDraftIntent()})});}
  catch(e){const info=(window.posErrorInfo?window.posErrorInfo(e):{en:e.message,ar:e.message});return posAlert('The change did not reach the kitchen: '+info.en+'\nNothing was closed. The order and the cart are as they were.','التعديل مروحش للمطبخ: '+info.ar+'\nالفاتورة متقفلتش. الطلب والسلة زي ما هما.');}
  if(!rev||!rev.success)return posAlert('The change did not reach the kitchen. Nothing was closed.','التعديل مروحش للمطبخ. الفاتورة متقفلتش.');
  currentKitchenDraft=rev.draft;draftStatusPanel();
  const ticketItems=[].concat((rev.changed||[]).map(i=>({...i})),(rev.added||[]),((rev.removed||[]).map(i=>({...i,_removed:true}))));
  if(ticketItems.length&&window.printKitchenTickets){try{await window.printKitchenTickets(Object.assign(draftAsTicket(rev.draft),{items:ticketItems}),{modification:true,batchNo:rev.batchNo});}catch(e){console.error('Modification ticket failed',e);}}
  }
 }
 const closeNo=(window.formatOrderNo?window.formatOrderNo(d.orderNo||d.receiptNo||d.orderNumber||d.number):'')||'';
 // After a revise the draft the server returned carries the money that is actually
 // owed; the copy taken at the top of this function is stale by then.
 const closeDraft=(currentKitchenDraft&&currentKitchenDraft.id===d.id)?currentKitchenDraft:d;
 // The held list runs the same shortage check as the cash button, so one sale cannot
 // be refused on one and completed on the other.
 const closeLines=(closeDraft.items||[]).map(i=>({id:i.id,name:i.name,qty:i.qty}));
 const closeShortages=trackedStockShortages(closeLines);
 if(closeShortages.length)return stockShortageAlert(closeShortages);
 // Promise a deduction only when there is something tracked to deduct. An untracked
 // item is sellable and nothing moves for it, so saying it is deducted is a lie.
 const tracksStock=trackedStockInLines(closeLines);
 const stockEn=tracksStock?'Stock for the tracked items is deducted now, and the bill closes with what was already sent to the kitchen.':'No stock is tracked for these items, so nothing is deducted. The bill closes with what was already sent to the kitchen.';
 const stockAr=tracksStock?'المخزون بيتخصم للأصناف المتتبعة، والفاتورة هتتقفل على اللي اتبعت للمطبخ.':'مفيش مخزون متتبع للأصناف دي، فمفيش خصم. الفاتورة هتتقفل على اللي اتبعت للمطبخ.';
 if(!(await posConfirm('Close '+(closeNo?'order '+closeNo+' ':'this order ')+'for '+Number(closeDraft.total||0).toFixed(2)+' EGP?\n'+stockEn, 'تقفل '+(closeNo?'الطلب '+closeNo+' ':'الطلب ده ')+'بإجمالي '+Number(closeDraft.total||0).toFixed(2)+' ج.م؟\n'+stockAr, {titleAr:'إغلاق الطلب', titleEn:'Close order', okAr:'إغلاق الطلب', okEn:'Close order', cancelAr:'رجوع', cancelEn:'Back'})))return;
 try{const body={method,splitCash:method==='split'?Number(document.getElementById('splitCashInput')?.value||0):0,splitCard:method==='split'?Number(document.getElementById('splitCardInput')?.value||0):0,shiftId:currentShift?.id||currentShift?._id};if(method==='split'&&Math.abs(Math.round((body.splitCash+body.splitCard)*100)/100-Number(closeDraft.total||0))>.01)throw Error('مجموع النقدي والبطاقة لا يساوي إجمالي الطلب.');const savedTender=JSON.parse(localStorage.getItem(tenderKey())||'null');if(savedTender&&JSON.stringify(savedTender)!==JSON.stringify({method:body.method,splitCash:body.splitCash,splitCard:body.splitCard}))throw Error('يوجد إغلاق غير مؤكد بطريقة سداد مختلفة. راجع آخر طلب ولا تبدأ سدادًا آخر.');localStorage.setItem(tenderKey(d.id),JSON.stringify({method:body.method,splitCash:body.splitCash,splitCard:body.splitCard}));const r=await apiFetch('/kitchen-drafts/'+d.id+'/close',{method:'POST',body:JSON.stringify(body)});if(!r?.success||!r.sale?.id)throw Error('لم تُرجع الفاتورة المغلقة.');if(closeKey!==activeDraftKey())throw Error('تغير الفرع أثناء الإغلاق. راجع مرجع الطلب في الفرع الأصلي.');clearDraftReference(d.id);try{if(window.dropHeldOrdersForDraft)window.dropHeldOrdersForDraft(d.id);}catch(_){}currentKitchenDraft=null;cart=[];globalDiscountType='none';globalDiscountValue=0;const n=document.getElementById('orderNoteInput');if(n)n.value='';updateCartDisplay();draftStatusPanel();try{localStorage.setItem(r.sale.id,JSON.stringify(r.sale));printReceipt(r.sale);}catch(e){posAlert('The invoice is saved and closed. Only printing failed: do not sell it again.', 'الفاتورة أُغلقت وحُفظت. تعذرت الطباعة فقط، لا تكرر البيع.');}if(typeof loadProducts==='function')loadProducts();}
 catch(e){const info=(window.posErrorInfo?window.posErrorInfo(e):{kind:'generic',en:e.message,ar:e.message});
  if(info.kind==='no_shift'){
   // Nothing was closed and nothing was lost: the till just has no shift to book
   // the sale against. The button takes him straight to opening one.
   posAlert('The bill was not closed because no shift is open on this till.\nOpen a shift, then close the bill again. The order and the cart are still here.',
    'الفاتورة متقفلتش لأن مفيش وردية مفتوحة على الكاشير.\nافتح وردية وبعدها اقفل الفاتورة تاني. الطلب والسلة زي ما هما.',
    {titleAr:'مفيش وردية مفتوحة', titleEn:'No shift open', okAr:'فتح وردية', okEn:'Open shift'})
    .then(()=>{const m=document.getElementById('openShiftModal');if(m)m.style.display='flex';});
   return;}
  posAlert('The bill could not be closed: '+info.en+'\nThe kitchen order and the cart were not cleared. Do not start a new sale for this order. Retry with the same payment method, or review the recovered order.',
   'لم يتأكد إغلاق الفاتورة: '+info.ar+'\nطلب المطبخ والسلة لم يُمسحا. لا تسجل بيعًا جديدًا لنفس الطلب. أعد المحاولة بنفس طريقة السداد، أو راجع الطلب المسترجع.',
   {titleAr:'الفاتورة متقفلتش', titleEn:'Bill not closed', okAr:'رجوع للفاتورة', okEn:'Back to bill'});}
}
/* The Kitchen button belongs to a shop that has a kitchen. When the switch is off it
 * is removed from the till, and the preview button takes the full row. */
function applyKitchenAvailability(){
 // Sending to the kitchen and printing its ticket are always available: a shop that
 // prints tickets and never opens the kitchen screen is the normal case here. Only
 // the wording follows the switch.
 const on=window.kitchenEnabled();
 const note=document.getElementById('orderNoteInput');
 if(note){const ph=on?note.getAttribute('data-placeholder-kitchen'):note.getAttribute('data-placeholder-plain');if(ph)note.placeholder=ph;}
}
window.applyKitchenAvailability=applyKitchenAvailability;
/* The way out. Whatever the order is in the middle of - sent to the kitchen, half
 * sent, marked ready on the screen, a table order, a delivery pre-bill - the cashier
 * can end it and get the till back. Nothing is charged, and the local state is
 * cleared even when the server call fails, so no message can leave them stuck. */
async function voidOrder(){
 const ar=(localStorage.getItem('pos_language')||'en')==='ar';
 const draftId=(currentKitchenDraft&&currentKitchenDraft.id)||localStorage.getItem(activeDraftKey())||'';
 const tableOrder=(typeof currentDineInOrder!=='undefined'&&currentDineInOrder)||null;
 const ticketId=(typeof currentDeliveryTicketId!=='undefined'&&currentDeliveryTicketId)||'';
 const ok=await posConfirm(
  'Void this order?\nThe cart is cleared, the kitchen order is cancelled, the table is released, and nothing is charged.',
  'تلغي الطلب ده؟\nالسلة هتتفضى، وطلب المطبخ هيتلغي، والطاولة هتتحرر، ومفيش أي حساب.',
  {titleAr:'إلغاء الطلب', titleEn:'Void order', okAr:'الغِ الطلب', okEn:'Void', cancelAr:'رجوع', cancelEn:'Back', danger:true});
 if(!ok)return;
 /* An order that already went to the kitchen is the manager's to cancel, the same way
  * a discount or a cart removal is. An order still sitting on the till has nothing in
  * the kitchen yet, so it is not gated. */
 if(draftId){
  const allowed=await window.askManagerPin('Authorize voiding an order sent to the kitchen','اعتماد إلغاء طلب اتبعت للمطبخ');
  if(!allowed)return;
 }
 const problems=[];
 const note=e=>{const info=window.posErrorInfo?window.posErrorInfo(e):{en:e&&e.message||String(e),ar:e&&e.message||String(e)};problems.push(info);};
 if(draftId){try{await apiFetch('/kitchen-drafts/'+draftId+'/void',{method:'POST'});}catch(e){note(e);}}
 if(tableOrder&&tableOrder.id){try{await apiFetch('/orders/'+tableOrder.id+'/cancel',{method:'POST'});}catch(e){note(e);}}
 if(ticketId){try{await apiFetch('/delivery/'+ticketId+'/cancel',{method:'POST',body:JSON.stringify({reason:'voided at the till'})});}catch(e){note(e);}}
 // The till is cleared whatever the server said: an order must never trap a cashier.
 try{clearDraftReference(draftId);localStorage.removeItem(draftIntentKey());}catch(_){}
 /* A parked cart that pointed at this kitchen order is not work in progress any more:
  * it leaves the held list with the order it came from. */
 try{if(window.dropHeldOrdersForDraft)window.dropHeldOrdersForDraft(draftId);}catch(_){}
 currentKitchenDraft=null;
 try{localStorage.removeItem('pendingSale');}catch(_){}
 window.currentHeldOrderNo='';
 if(typeof currentDeliveryTicketId!=='undefined')currentDeliveryTicketId=null;
 if(typeof currentDineInOrder!=='undefined')currentDineInOrder=null;
 if(typeof cart!=='undefined'){cart=[];}
 if(typeof globalDiscountType!=='undefined')globalDiscountType='none';
 if(typeof globalDiscountValue!=='undefined')globalDiscountValue=0;
 const noteEl=document.getElementById('orderNoteInput');if(noteEl)noteEl.value='';
 const tableSel=document.getElementById('tableSelect');if(tableSel)tableSel.value='';
 if(typeof updateCartDisplay==='function')updateCartDisplay();
 draftStatusPanel();
 if(typeof loadTables==='function')loadTables();
 if(typeof window.showToast==='function'){
  if(problems.length)posAlert('The order was cleared here, but the server did not confirm: '+problems[0].en+'\nCheck the kitchen list before you trust it.',
   'الطلب اتشال من الجهاز، بس السيرفر ما أكدش: '+problems[0].ar+'\nراجع قائمة المطبخ قبل ما تعتمد عليه.');
  else window.showToast(ar?'الطلب اتلغى. الكاشير جاهز لطلب جديد.':'Order voided. The till is ready for the next sale.', 'success');
 }
}
window.voidOrder=voidOrder;

window.addEventListener('DOMContentLoaded',()=>{applyKitchenAvailability();draftStatusPanel();if(window.kitchenEnabled()&&(localStorage.getItem(activeDraftKey())||localStorage.getItem(draftIntentKey())))recoverLastKitchenDraft();});

window.addEventListener('SystemDataReady',()=>{applyKitchenAvailability();draftStatusPanel();if(window.kitchenEnabled()&&!currentKitchenDraft&&(localStorage.getItem(activeDraftKey())||localStorage.getItem(draftIntentKey())))recoverLastKitchenDraft();});
