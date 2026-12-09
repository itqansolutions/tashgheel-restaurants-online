const {recipeLines,requiredRecipe}=require('./recipes');
const {isBundle}=require('./catalog');
function recipeAvailability(product,ingredients){
    if(isBundle(product))return {recipeAvailable:true,recipeUnavailableSizes:[]};
    if(!requiredRecipe(product))return {recipeAvailable:true,recipeUnavailableSizes:[]};
    const invalid=[];
    const check=item=>{try {recipeLines(product,{qty:1,...item},ingredients);return true;}catch(error){return false;}};
    let available;
    if(product.hasSizes){for(const size of product.sizes||[])if(!check({sizeId:size.id,sizeName:size.name}))invalid.push(String(size.id));available=(product.sizes||[]).some(size=>size.isActive!==false&&!invalid.includes(String(size.id)));}
    else available=check({});
    return {recipeAvailable:available,recipeUnavailableSizes:invalid};
}
// A bundle is available only when every item inside it can be made and sold right now.
function bundleAvailability(product,products){
    const lines=Array.isArray(product.bundleItems)?product.bundleItems:[];
    if(lines.length<2)return {recipeAvailable:false,recipeUnavailableReason:'العرض محتاج صنفين على الأقل'};
    for(const line of lines){
        const component=products.find(p=>String(p.id)===String(line.productId));
        if(!component||component.isActive===false)return {recipeAvailable:false,recipeUnavailableReason:'فيه صنف جوه العرض مش موجود أو موقوف'};
        if(isBundle(component))return {recipeAvailable:false,recipeUnavailableReason:'العرض لا يحتوي على عرض آخر'};
        if(component.hasSizes&&!(component.sizes||[]).some(size=>String(size.id)===String(line.sizeId)||(line.sizeName&&size.name===line.sizeName)))return {recipeAvailable:false,recipeUnavailableReason:'فيه صنف جوه العرض محتاج حجم صحيح: '+component.name};
        if(component.recipeAvailable===false)return {recipeAvailable:false,recipeUnavailableReason:'فيه صنف جوه العرض ريسبيه ناقصة: '+component.name};
    }
    return {recipeAvailable:true};
}
function withRecipeAvailability(products,ingredients){
    const base=products.map(product=>({...product,...recipeAvailability(product,ingredients)}));
    return base.map(product=>isBundle(product)?{...product,...bundleAvailability(product,base)}:product);
}
module.exports={recipeAvailability,withRecipeAvailability};
