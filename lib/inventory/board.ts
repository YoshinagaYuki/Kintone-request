import {manualDateRange} from './manual-dates';
import{shiftMonth}from'./calendar';
const visibleTo=(b:BoardBooking)=>b.extensionPossible&&!b.unitSegment?[b.to,shiftMonth(b.end,1)].sort().at(-1)!:b.to;
import{unitSegments}from'./unit-switches';
import type { CapacityItem } from "./availability";
export type BoardBooking = {repair?:import("./repairs").Repair;holdDeadlineDate?:string;holdReviewState?:'open'|'checking';deliveryAddress?:string;slotDelivery?:import('./copy-delivery').SlotDelivery;awaitingRequestId?:string;calendarReservation?:boolean;manualUnitOverride?:boolean;rotationOverride?:boolean;staffExternal?:boolean;shippingInformationEntered?:boolean;holdPhase?:import('./hold-workflow').HoldPhase;holdCreatedAt?:string;memo?:string;warehouseClosures?:import('./warehouse-calendar').WarehouseClosure[]; extensionPossible?:boolean; monthlySourceKeys?:string[]; shippingBase?:{from:string;to:string}; transport?:import('./shipping-policy').TransportInput; sourceUnitSwitches?:import('./unit-switches').UnitSwitch[];bundleKey?:string; unitSwitches?:import('./unit-switches').UnitSwitch[];unitSegment?:boolean; deliveryRequired?:boolean;pickupRequired?:boolean;parentKey?:string;screenQuantity?:number; key?:string;unitNumber?:number|null; extension?:boolean; id:string; group:string; source?:string; kind:"request"|"hold"|"imported"; staff:string; store:string; managementNo:string; status:string; from:string; to:string; start:string; end:string; delivery:string; pickup:string; href:string };
export type BoardLane = {reserveDates?:string[]; item?:CapacityItem;label?:string; key:string; number:number; kind:"normal"|"reserve"|"overflow"|"unconfigured"|"unassigned"; bookings:BoardBooking[] };
export const unitStart=(item:CapacityItem)=>item.unit_number_start??1;
export function stockOn(item:CapacityItem,date:string){
 let plan:NonNullable<CapacityItem["schedule"]>[number]|undefined;
 for(const candidate of item.schedule??[])if(candidate.effective_date<=date&&(!plan||candidate.effective_date>plan.effective_date))plan=candidate;
 const total=plan?.total_count??item.total_count,reserve=plan?.reserve_count??item.reserve_count;
 if(total==null||reserve==null)return null;
 return {total,reserve,usable:total-reserve};
}
export function layoutBoard(item:CapacityItem,dates:string[],bookings:BoardBooking[]):BoardLane[]{
 if(!dates.length)return [];
 const stocks=dates.map(d=>stockOn(item,d));const configured=stocks.every(Boolean);
 const normalCount=Math.max(0,...stocks.map(s=>s?.usable??0));const reserveCount=Math.max(0,...stocks.map(s=>s?.total??0))-normalCount;
 // Stable equipment numbers. Unassigned work never consumes a guessed numbered lane.
 if(unitStart(item)+normalCount+reserveCount-1>250||bookings.length>1000)throw new Error("表示対象が多すぎます。台数または期間を確認してください。");
 const normal:BoardLane[]=Array.from({length:normalCount},(_,i)=>({key:`normal:${i}`,number:unitStart(item)+i,kind:"normal",bookings:[]}));
 const reserve:BoardLane[]=Array.from({length:reserveCount},(_,i)=>({key:`reserve:${i}`,number:unitStart(item)+normalCount+i,kind:"reserve",bookings:[]}));
 // Number a device once, even when it moves from reserve to normal mid-month.
 for(const [i,lane] of normal.entries()){
  const days=dates.filter((_,index)=>{const s=stocks[index];return !!s&&i>=s.usable&&i<s.total;});
  if(days.length)lane.reserveDates=days;
 }
 const byNumber=new Map([...normal,...reserve].map(l=>[l.number,l]));
 const overflow:BoardLane[]=[];const groups=new Map<string,BoardBooking[]>();
 for(const b of bookings.flatMap(unitSegments).filter(b=>b.from<=dates[dates.length-1]&&visibleTo(b)>=dates[0])){const key=`${b.group}:${b.unitNumber??'unassigned'}`;groups.set(key,[...(groups.get(key)??[]),b]);}
 for(const group of [...groups.values()].sort((a,b)=>a[0].from.localeCompare(b[0].from)||a[0].group.localeCompare(b[0].group))){
  const n=group[0].unitNumber;const lane=n?byNumber.get(n):undefined;
  const valid=lane&&dates.every((d,i)=>!group.some(b=>b.from<=d&&visibleTo(b)>=d)||n!>=unitStart(item)&&(stocks[i]?.total??0)+unitStart(item)>n!);
  const conflict=lane?.bookings.some(a=>group.some(b=>a.group!==b.group&&(()=>{const manual=a.manualUnitOverride||b.manualUnitOverride,rotation=a.rotationOverride||b.rotationOverride;const range=(v:BoardBooking)=>rotation&&v.status!=='blocked'?{from:v.start,to:v.end}:manual?manualDateRange(v):{from:v.from,to:visibleTo(v)};const x=range(a),y=range(b);return x.from<=y.to&&x.to>=y.from;})()));
  if(valid&&!conflict)lane!.bookings.push(...group);
  else {if(normal.length+reserve.length+overflow.length>=250)throw Error("表示枠が250行を超えました。期間を短くしてください");overflow.push({key:`pending:${group[0].group}:${n??'none'}`,number:n??overflow.length+1,kind:n?configured?"overflow":"unconfigured":"unassigned",bookings:group});}
 }
 return [...normal,...reserve,...overflow];
}
export function bookingOn(lane:BoardLane,date:string){return lane.bookings.filter(b=>b.from<=date&&visibleTo(b)>=date).sort((a,b)=>Number(b.start<=date&&date<=b.end)-Number(a.start<=date&&date<=a.end)||b.start.localeCompare(a.start)||a.id.localeCompare(b.id))[0];}
export function bookingPhase(b:BoardBooking,date:string){
 if(b.extensionPossible&&date>b.end)return 'extension-reserve';
 if(date<b.start){if(b.deliveryRequired===false)return 'buffer';if(b.delivery)return date<b.delivery?'outbound':date===b.delivery?'delivery':'buffer';return 'delivery';}
 if(date>b.end){if(b.pickupRequired===false)return 'buffer';if(b.pickup)return date>b.pickup?'inbound':date===b.pickup?'return':'buffer';return 'return';}
 return 'usage';
}
