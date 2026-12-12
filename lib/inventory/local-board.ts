import type {LocalBooking} from './custom-category';
import type {CapacityItem} from './availability';
import {layoutBoard,stockOn,type BoardBooking} from './board';
import type {InventoryRecord} from './model';
export function localBoardRecords(bookings:LocalBooking[],staff:{id:string;name:string}[],jobs:{booking_id:string;management_no:string|null}[]):InventoryRecord[]{
 return bookings.filter(b=>!b.cancelled_at).flatMap(b=>Array.from({length:b.quantity},(_,slot)=>({itemId:b.item_id,booking:{id:`${b.id}:${slot}`,key:`local:${b.id}:${slot}`,group:`local:${b.id}:${slot}`,kind:'hold' as const,staff:staff.find(s=>s.id===b.staff_id)?.name??'担当者',store:b.store_name,managementNo:jobs.find(j=>j.booking_id===b.id)?.management_no??'',status:b.booking_status==='registered'?'registered':'hold',holdPhase:b.booking_status==='waiting_shipping'?'waiting_shipping' as const:'hold' as const,from:b.delivery_date??b.start_date,to:b.pickup_date??b.end_date,start:b.start_date,end:b.end_date,delivery:b.delivery_date??'',pickup:b.pickup_date??'',deliveryRequired:!!b.delivery_date,pickupRequired:!!b.pickup_date,unitNumber:b.unit_numbers?.[slot]??null,memo:b.note,href:''}})));
}
export function localBoardLanes(item:CapacityItem,dates:string[],records:InventoryRecord[]){
 // Number physical devices once; a change in reserve count must not create a sixth device.
 const displayItem={...item,reserve_count:0,schedule:item.schedule?.map(p=>({...p,reserve_count:0}))};
 const lanes=layoutBoard(displayItem,dates,records.filter(r=>r.itemId===item.id).map(r=>r.booking));
 for(const lane of lanes){if(lane.kind!=='normal')continue;
  let from='';const reserved:BoardBooking[]=[];
  const flush=(to:string)=>{if(!from)return;reserved.push({id:`reserve:${lane.number}:${from}`,group:`reserve:${lane.number}:${from}`,key:`reserve:${lane.number}:${from}`,kind:'imported',staff:'',store:'予備',managementNo:'',status:'blocked',from,to,start:from,end:to,delivery:'',pickup:'',href:'',unitNumber:lane.number});from='';};
  for(let i=0;i<dates.length;i++){const date=dates[i],s=stockOn(item,date),isReserve=!!s&&lane.number>=(item.unit_number_start??1)+s.usable&&lane.number<(item.unit_number_start??1)+s.total;if(isReserve&&!from)from=date;if(!isReserve&&from)flush(dates[i-1]);}flush(dates.at(-1)??'');lane.bookings.push(...reserved);
 }
 return lanes;
}
