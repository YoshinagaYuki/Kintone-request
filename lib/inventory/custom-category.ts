import {equipmentLinesInput,type LocalEquipmentLine} from './local-equipment';
import {validateBillingPreference} from '../billing-preference';
import {localDetailsInput,localMoneyInput,type LocalDetails} from './local-business';
import {validDate} from './gantt';
export const isCustomCategory=(code:string)=>/^custom_[a-f0-9]{32}$/.test(code);
export type LocalTransport=import('./shipping-policy').TransportInput & {
  _hold_hash?:string;_hold_note?:string;
  _copy?:{parent:string;fingerprint:string;slots:{item:string;source:number|null;delivery:boolean}[]};
};
export type LocalBooking={extension_possible?:boolean;hidden_slots?:number[];last_inventory_action?:string|null;review_revision?:number;id:string;item_id:string;staff_id:string|null;external_staff_name?:string|null;equipment_lines?:LocalEquipmentLine[];billing_parts?:import('../billing-preference').BillingPart[];transport?:LocalTransport;occupied_from?:string|null;occupied_to?:string|null;store_name:string;quantity:number;start_date:string;end_date:string;delivery_date:string|null;pickup_date:string|null;booking_status:'hold'|'waiting_shipping'|'registered';note:string;revision:number;details?:LocalDetails;rental_amount?:number|null;delivery_fee?:number;billing_month?:string|null;source_application_id?:string|null;cancelled_at?:string|null;unit_numbers?:(number|null)[];invoice_state?:'not_issued'|'invoiced'|'paid';paid_date?:string|null};
export function localBookingInput(body:unknown){
 if(!body||typeof body!=='object')throw Error('入力内容を確認してください');
 const b=body as Record<string,unknown>,uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
 const external=typeof b.external_staff_name==='string'?b.external_staff_name.trim():'';if(external.length>100)throw Error('担当者名は100文字以内で入力してください');
 if(!uuid(b.id)||!uuid(b.item_id)||(!external&&!uuid(b.staff_id)))throw Error('商品・担当者を選択してください');
 if(typeof b.store_name!=='string'||!b.store_name.trim()||b.store_name.trim().length>200)throw Error('店舗名を入力してください（200文字以内）');
 if(!validDate(b.start_date)||!validDate(b.end_date)||b.start_date<'2000-01-01'||b.end_date>'2100-12-31'||b.start_date>b.end_date)throw Error('利用期間を確認してください');
 const delivery=b.delivery_date||null,pickup=b.pickup_date||null;
 if(delivery&&(!validDate(delivery)||delivery<'2000-01-01'||delivery>b.start_date))throw Error('納品日は利用開始日以前にしてください');
 if(pickup&&(!validDate(pickup)||pickup>'2100-12-31'||pickup<b.end_date))throw Error('集荷日は利用終了日以降にしてください');
 if(!Number.isInteger(b.quantity)||Number(b.quantity)<1||Number(b.quantity)>1000)throw Error('台数は1〜1,000で入力してください');
 if(!['hold','waiting_shipping','registered'].includes(String(b.booking_status)))throw Error('ステータスを選択してください');
 if(typeof b.note!=='string'||b.note.length>2000)throw Error('メモは2,000文字以内で入力してください');
 if(!Number.isInteger(b.revision)||Number(b.revision)<0)throw Error('更新情報が不正です');
 let units:{unit_numbers:(number|null)[]}|{}={};if(b.unit_numbers!==undefined){if(!Array.isArray(b.unit_numbers)||b.unit_numbers.length>Number(b.quantity)||b.unit_numbers.some(n=>n!==null&&(!Number.isInteger(n)||n<1||n>250))||new Set(b.unit_numbers.filter(n=>n!==null)).size!==b.unit_numbers.filter(n=>n!==null).length)throw Error('機器番号は重複せず、台数分まで選択してください');units={unit_numbers:b.unit_numbers};}
 const source=b.source_application_id;if(source!=null&&!uuid(source))throw Error('申請情報が不正です');
 const lines=equipmentLinesInput(b.equipment_lines);if(lines.length&&lines.reduce((n,l)=>n+l.quantity,0)!==b.quantity)throw Error('商品ごとの台数と合計台数が一致しません');const billing_parts=Array.isArray(b.billing_parts)&&b.billing_parts.length?validateBillingPreference(b.billing_parts,b.start_date,b.end_date):[];
 for(const key of ['occupied_from','occupied_to']as const)if(b[key]&&!validDate(b[key]))throw Error('確保期間を確認してください');
 const first=delivery||b.start_date,last=pickup||b.end_date;if(b.occupied_from&&String(b.occupied_from)>first||b.occupied_to&&String(b.occupied_to)<last)throw Error('確保期間には利用・納品・集荷の全日程を含めてください');
 return {equipment_lines:lines,billing_parts,transport:b.transport&&typeof b.transport==='object'?{address:'',...b.transport} as import('./shipping-policy').TransportInput:{address:''},occupied_from:typeof b.occupied_from==='string'?b.occupied_from:null,occupied_to:typeof b.occupied_to==='string'?b.occupied_to:null,...units,...localMoneyInput(b,String(b.booking_status)),details:localDetailsInput(b.details),source_application_id:source as string??null,id:b.id,item_id:b.item_id,staff_id:external?null:b.staff_id as string,external_staff_name:external||null,store_name:b.store_name.trim(),quantity:Number(b.quantity),start_date:b.start_date,end_date:b.end_date,delivery_date:delivery as string|null,pickup_date:pickup as string|null,booking_status:b.booking_status as LocalBooking['booking_status'],note:b.note,revision:Number(b.revision)};
}
export function localUsage(bookings:LocalBooking[],date:string){return bookings.filter(b=>(b.occupied_from??b.delivery_date??b.start_date)<=date&&(b.occupied_to??b.pickup_date??b.end_date)>=date).reduce((n,b)=>n+b.quantity,0);}
