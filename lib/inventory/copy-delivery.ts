import {validDate} from './gantt';
import type {InventoryRecord} from './model';
export type SlotDelivery={required:boolean;date:string};
export const SLOT_DELIVERY_KEY='_inventory_slot_deliveries';
export function copyDeliveryChoices(value:unknown,sourceCount:number,additionCount:number,fallback:boolean):boolean[]{
 const count=sourceCount+additionCount;if(count<1||count>5)throw Error('延長と追加は合計5台までです');
 if(value===undefined)return [...Array(sourceCount).fill(fallback),...Array(additionCount).fill(true)];
 if(!Array.isArray(value)||value.length!==count||value.some(v=>typeof v!=='boolean'))throw Error('コンテンツごとの配送要否を選択してください');return value;
}
export function slotDelivery(parsed:Record<string,unknown>,slot:number):SlotDelivery|undefined{const rows=parsed[SLOT_DELIVERY_KEY];if(!Array.isArray(rows))return;if(Number(parsed._monthly_index)>0)return {required:false,date:''};const row=rows[slot];if(!row||typeof row.required!=='boolean')return;return {required:row.required,date:row.required&&validDate(row.date)?row.date:''};}
/** Slot-level choices are rental-owned metadata; never rewrite the common kintone shipping fields. */
export function preserveSlotDelivery(before:Record<string,unknown>,after:Record<string,unknown>,slot:number,required:unknown,date:string,added:number){
 if(!Array.isArray(before[SLOT_DELIVERY_KEY]))return;
 const choices=before[SLOT_DELIVERY_KEY].map((_,i)=>slotDelivery(before,i)!);if(choices.some(v=>!v))throw Error('商品別の配送設定を確認してください');
 if(typeof required==='boolean')choices[slot]={required,date:required?date:''};
 for(let i=0;i<added;i++)choices.push({required:true,date:String(before['配送日付']??'')});
 if(choices.some(c=>c.required&&!validDate(c.date)))throw Error('配送が必要なコンテンツの納品日を入力してください');
 after[SLOT_DELIVERY_KEY]=choices;after['配送日付']=before['配送日付']??'';after._inventory_delivery_required=before._inventory_delivery_required;
}
export function applySlotDelivery(record:InventoryRecord):InventoryRecord{
 const choice=record.booking.slotDelivery;if(!choice)return record;
 const b=record.booking,delivery=choice.required?choice.date:'',base=b.shippingBase??{from:b.from,to:b.to};
 return {...record,booking:{...b,deliveryRequired:choice.required,delivery,from:choice.required?[b.start,delivery,base.from].filter(Boolean).sort()[0]:b.start,shippingBase:{from:choice.required?[b.start,delivery,base.from].filter(Boolean).sort()[0]:b.start,to:base.to}}};
}
export function copyPickupHandoff(slots:{added?:boolean;source_key:string;continuity?:boolean}[],records?:InventoryRecord[]){
 const sources=slots.map((s,i)=>({s,i})).filter(({s})=>!s.added&&!!s.source_key);
 return sources.length>0&&sources.every(({s,i})=>s.continuity!==false&&(!records||records.find(r=>Number(r.booking.key?.split(':').at(-1))===i)?.booking.deliveryRequired===false));
}
