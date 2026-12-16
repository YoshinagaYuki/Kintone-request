import {addDays,validDate} from './inventory/gantt';
export type KitProductRule={id:string;rental_product_ids?:string[]|null};
export function eventShippingDates(start:unknown,end:unknown){
 if(!validDate(start)||!validDate(end)||start>end||start<'2000-01-02'||end>'2100-12-30')throw Error('イベント実施日を正しく選択してください');
 return {delivery:addDays(start,-1),pickup:addDays(end,1),start,end};
}
/** Multiple selected kits expose the union. null keeps existing, unrestricted catalogs compatible. */
export function kitAllowsProduct(productId:string,kits:KitProductRule[],selectedIds:string[]){
 const selected=kits.filter(k=>selectedIds.includes(k.id));
 return selected.length>0&&selected.some(k=>k.rental_product_ids==null||k.rental_product_ids.includes(productId));
}

// Admin approvals and edits can move shipping independently of the event.
// The public endpoint always derives the dates with eventShippingDates.
export function reviewedEventPeriod(start:unknown,end:unknown,delivery:unknown,pickup:unknown){
 const dates=eventShippingDates(start,end);
 if(delivery!=null&&delivery!==""&&(!validDate(delivery)||delivery>dates.start||delivery<"2000-01-01"))
   throw Error("納品日は利用開始日以前にしてください。");
 if(pickup!=null&&pickup!==""&&(!validDate(pickup)||pickup<dates.end||pickup>"2100-12-31"))
   throw Error("集荷日は利用最終日以降にしてください。");
 return {_inventory_usage_start:dates.start,_inventory_usage_end:dates.end};
}
