import {bookingLines} from './local-equipment';
import type {LocalBooking} from './custom-category';
import type {CapacityItem} from './availability';
import {layoutBoard} from './board';
import type {InventoryRecord} from './model';
export function localBoardRecords(bookings:LocalBooking[],staff:{id:string;name:string}[],jobs:{booking_id:string;management_no:string|null}[],memos:Record<string,string>={}):InventoryRecord[]{
 const names=new Map(staff.map(s=>[s.id,s.name])),numbers=new Map(jobs.map(j=>[j.booking_id,j.management_no]));
 return bookings.filter(b=>!b.cancelled_at).flatMap(b=>{let index=0;return bookingLines(b).flatMap(line=>Array.from({length:line.quantity},(_,slot)=>{const globalSlot=index++;return {itemId:line.item_id,booking:{id:`${b.id}:${globalSlot}`,key:`local:${b.id}:${globalSlot}`,group:`local:${b.id}:${globalSlot}`,bundleKey:`local:${b.id}`,kind:'hold' as const,staff:b.external_staff_name??names.get(b.staff_id??'')??'担当者',store:b.store_name,managementNo:numbers.get(b.id)??'',status:b.booking_status==='registered'?'registered':'hold',holdPhase:b.booking_status==='waiting_shipping'?'waiting_shipping' as const:'hold' as const,holdCreatedAt:(b as any).created_at,from:b.occupied_from??b.delivery_date??b.start_date,to:b.occupied_to??b.pickup_date??b.end_date,start:b.start_date,end:b.end_date,delivery:b.delivery_date??'',pickup:b.pickup_date??'',deliveryRequired:!!b.delivery_date,pickupRequired:!!b.pickup_date,unitNumber:line.numbers[slot]??null,memo:memos["local:"+b.id]??b.note,href:'',transport:{...b.transport,address:b.details?.delivery_address||b.transport?.address||''}}};}));});
}
export function localBoardLanes(item:CapacityItem,dates:string[],records:InventoryRecord[]){
 return layoutBoard(item,dates,records.filter(r=>r.itemId===item.id).map(r=>r.booking));
}
