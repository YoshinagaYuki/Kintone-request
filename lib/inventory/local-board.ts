import {bookingLines} from './local-equipment';
import type {LocalBooking} from './custom-category';
import type {CapacityItem} from './availability';
import {layoutBoard,stockOn} from './board';
import type {InventoryRecord} from './model';
export function localBoardRecords(bookings:LocalBooking[],staff:{id:string;name:string}[],jobs:{booking_id:string;management_no:string|null}[]):InventoryRecord[]{
 return bookings.filter(b=>!b.cancelled_at).flatMap(b=>{let index=0;return bookingLines(b).flatMap(line=>Array.from({length:line.quantity},(_,slot)=>{const globalSlot=index++;return {itemId:line.item_id,booking:{id:`${b.id}:${globalSlot}`,key:`local:${b.id}:${globalSlot}`,group:`local:${b.id}:${globalSlot}`,bundleKey:`local:${b.id}`,kind:'hold' as const,staff:b.external_staff_name??staff.find(s=>s.id===b.staff_id)?.name??'担当者',store:b.store_name,managementNo:jobs.find(j=>j.booking_id===b.id)?.management_no??'',status:b.booking_status==='registered'?'registered':'hold',holdPhase:b.booking_status==='waiting_shipping'?'waiting_shipping' as const:'hold' as const,holdCreatedAt:(b as any).created_at,from:b.occupied_from??b.delivery_date??b.start_date,to:b.occupied_to??b.pickup_date??b.end_date,start:b.start_date,end:b.end_date,delivery:b.delivery_date??'',pickup:b.pickup_date??'',deliveryRequired:!!b.delivery_date,pickupRequired:!!b.pickup_date,unitNumber:line.numbers[slot]??null,memo:b.note,href:'',transport:{...b.transport,address:b.details?.delivery_address||b.transport?.address||''}}};}));});
}
export function localBoardLanes(item:CapacityItem,dates:string[],records:InventoryRecord[]){
 // Number physical devices once; a change in reserve count must not create a sixth device.
 const displayItem={...item,reserve_count:0,schedule:item.schedule?.map(p=>({...p,reserve_count:0}))};
 const lanes=layoutBoard(displayItem,dates,records.filter(r=>r.itemId===item.id).map(r=>r.booking));
 for(const lane of lanes){if(lane.kind!=='normal')continue;
  lane.reserveDates=dates.filter(date=>{const s=stockOn(item,date);return !!s&&lane.number>=(item.unit_number_start??1)+s.usable&&lane.number<(item.unit_number_start??1)+s.total;});
 }
 return lanes;
}
