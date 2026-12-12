import {localDetailsInput,localMoneyInput,type LocalDetails} from './local-business';
import {validDate} from './gantt';
export const isCustomCategory=(code:string)=>/^custom_[a-f0-9]{32}$/.test(code);
export type LocalBooking={id:string;item_id:string;staff_id:string;store_name:string;quantity:number;start_date:string;end_date:string;delivery_date:string|null;pickup_date:string|null;booking_status:'hold'|'waiting_shipping'|'registered';note:string;revision:number;details?:LocalDetails;rental_amount?:number|null;delivery_fee?:number;billing_month?:string|null;source_application_id?:string|null;cancelled_at?:string|null;unit_numbers?:(number|null)[];invoice_state?:'not_issued'|'invoiced'|'paid';paid_date?:string|null};
export function localBookingInput(body:unknown){
 if(!body||typeof body!=='object')throw Error('入力内容を確認してください');
 const b=body as Record<string,unknown>,uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
 if(!uuid(b.id)||!uuid(b.item_id)||!uuid(b.staff_id))throw Error('商品・担当者を選択してください');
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
 return {...units,...localMoneyInput(b,String(b.booking_status)),details:localDetailsInput(b.details),source_application_id:source as string??null,id:b.id,item_id:b.item_id,staff_id:b.staff_id,store_name:b.store_name.trim(),quantity:Number(b.quantity),start_date:b.start_date,end_date:b.end_date,delivery_date:delivery as string|null,pickup_date:pickup as string|null,booking_status:b.booking_status as LocalBooking['booking_status'],note:b.note,revision:Number(b.revision)};
}
export function localUsage(bookings:LocalBooking[],date:string){return bookings.filter(b=>(b.delivery_date??b.start_date)<=date&&(b.pickup_date??b.end_date)>=date).reduce((n,b)=>n+b.quantity,0);}
