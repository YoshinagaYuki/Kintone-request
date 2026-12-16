import {ALLMIGHT_FMT_LABELS as L} from '../allmight-fmt';
import {ganttEntry,validDate,type InventoryRequest} from './gantt';
/** Change only customer shipping dates; rental dates and agreed prices stay authoritative. */
export function approvalShippingDates(data:Record<string,unknown>,value:unknown,app:number,pickupCancelled=false,parentRequestId?:string|null){
 if(value===undefined)return data;
 if(![10,49].includes(app)||!value||typeof value!=='object'||Array.isArray(value))throw Error('配送・集荷日を確認してください');
 const input=value as Record<string,unknown>,entry=ganttEntry({id:'approval',parsed_data:data,pickup_cancelled:pickupCancelled,inventory_parent_request_id:parentRequestId} as InventoryRequest,app===49?'tezukuru':'allmight');
 if(!entry)throw Error('申請の利用期間を確認してください');
 const next={...data};
 for(const kind of ['delivery','pickup']as const){
  const required=entry[`${kind}Required`]!==false;
  if(!required)continue;
  const date=input[kind];if(!validDate(date)||date<'2000-01-01'||date>'2100-12-31')throw Error(`${kind==='delivery'?'配送日':'集荷日'}を正しく入力してください`);
  if(kind==='delivery'&&date>entry.start)throw Error('配送日は利用開始日以前にしてください');
  if(kind==='pickup'&&date<entry.end)throw Error('集荷日は利用最終日以降にしてください');
  next[kind==='delivery'?L.deliveryDate:L.pickupDate]=date;
 }
 if(app===49){next._inventory_usage_start=entry.start;next._inventory_usage_end=entry.end;}
 return next;
}
