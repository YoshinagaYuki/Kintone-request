import type {InventoryModel,InventoryRecord} from '../inventory/model';
import {ganttEntry} from '../inventory/gantt';
import {matchCapacityItem} from '../inventory/availability';
import {withShippingRecord,transportFromRequest} from '../inventory/shipping-record';
/** Keep saved numbers and padding for unchanged slots. Never reuse a number for a different product. */
export function registeredEditCandidates(model:InventoryModel,request:any,parsed:Record<string,unknown>,staff:string){
 const tezu=request.form_types?.kintone_app_id===49;
 const entry=ganttEntry({...request,parsed_data:parsed,approved_staff_name:staff},tezu?'tezukuru':'allmight');
 if(!entry||!entry.items.length||entry.items.length>5)throw Error('利用日・貸出商品を確認してください');
 const originalEntry=ganttEntry({...request,parsed_data:{...request.parsed_data,...request.approved_contents}},tezu?'tezukuru':'allmight');
 const previous=model.records.filter(r=>r.booking.kind==='request'&&r.booking.id===request.id);
 if(!previous.length)throw Error('在庫表の元の予定が見つかりません');
 const records:InventoryRecord[]=entry.items.map((name,slot)=>{
  const item=matchCapacityItem(name,model.items.filter(i=>tezu?i.inventory_role==='rental_kit':i.inventory_role!=='rental_kit'));
  if(!item)throw Error('商品マスタにない貸出商品があります');
  const key=`request:${request.id}:${slot}`,old=previous.find(r=>r.booking.key===key),template=old??previous[0];
  const dates={start:entry.start,end:entry.end,delivery:entry.delivery,pickup:entry.pickup};
  for(const key of ['start','end','delivery','pickup']as const)if(old&&originalEntry&&entry[key]===originalEntry[key])dates[key]=old.booking[key];
  const datesChanged=!old||(['start','end','delivery','pickup']as const).some(k=>old.booking[k]!==dates[k]);
  const bounds=Object.values(dates).filter(Boolean).sort();
  return withShippingRecord({itemId:item.id,booking:{...template.booking,key,id:request.id,group:old?.booking.group??`${request.id}:${slot}`,staff,store:entry.store,...dates,deliveryRequired:entry.deliveryRequired,pickupRequired:entry.pickupRequired,from:entry.from,to:entry.to,shippingBase:datesChanged?{from:bounds[0],to:bounds[bounds.length-1]}:old!.booking.shippingBase??{from:old!.booking.from,to:old!.booking.to},transport:transportFromRequest({...request,parsed_data:parsed}),unitNumber:old?.itemId===item.id?old.booking.unitNumber:null,sourceUnitSwitches:old?.itemId===item.id?old.booking.sourceUnitSwitches:undefined,unitSwitches:old?.itemId===item.id?old.booking.unitSwitches:undefined,screenQuantity:old?.itemId===item.id?old.booking.screenQuantity??0:0}},item.name,model.warehouseClosures);
 });
 return {previous,records,existing:model.records.filter(r=>!(r.booking.kind==='request'&&r.booking.id===request.id))};
}
