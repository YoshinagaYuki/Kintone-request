const BASE='https://inventory.local';
export function inventoryViewHref(value:string):string|null{
 try{const u=new URL(value,BASE);if(u.origin!==BASE||!/^\/admin\/inventory\/(allmight|tezukuru|custom_[a-f0-9]{32})$/.test(u.pathname))return null;const query=new URLSearchParams();for(const key of ['start','end','period','product']){const value=u.searchParams.get(key);if(value)query.set(key,value);}return u.pathname+(query.size?'?'+query.toString():'');}catch{return null;}
}
export function inventoryViewKey(href:string){const valid=inventoryViewHref(href);return valid?`inventory-view:v1:${valid.split('?')[0]}`:null;}
export function inventoryReturnHref(current:string,saved:string|null,fallback:string){return inventoryViewHref(current)||saved&&inventoryViewHref(saved)&&inventoryViewKey(saved)===inventoryViewKey(fallback)&&inventoryViewHref(saved)||inventoryViewHref(fallback)||'/admin/inventory/allmight';}

/** Explicit brand switches must never restore a different brand's open schedule. */
export function inventoryDestinationHref(current:string,saved:string|null,fallback:string){
 return inventoryReturnHref(inventoryViewKey(current)===inventoryViewKey(fallback)?current:'',saved,fallback);
}
