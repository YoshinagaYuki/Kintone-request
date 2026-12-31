import {manualDateRange} from './manual-dates';
import{parseTransport,shippingPlan}from'./shipping-policy';
import{unitSegments}from'./unit-switches';
import{occupiedCycle}from'./occupied-cycle';
import {addDays,validDate} from './gantt';
import {stockOn,unitStart} from './board';
import type {InventoryModel,InventoryRecord} from './model';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function manualConfirmation(body:Record<string,unknown>){
 if(!['hold','registered'].includes(body.status as string))throw Error('仮押さえ・本確定を選択してください');
 const managementNo=typeof body.managementNo==='string'?body.managementNo.normalize('NFKC').trim():'';
 if(body.status==='registered'&&!/^\d{1,20}$/.test(managementNo))throw Error('本確定には管理番号を数字で入力してください');
 return{status:body.status as 'hold'|'registered',managementNo:body.status==='registered'?managementNo:''};
}
export type BookingPatch={transport?:import('./shipping-policy').TransportInput;deliveryRequired?:boolean;pickupRequired?:boolean;item_id:string;staff:string;store:string;start:string;end:string;from:string;to:string;delivery:string;pickup:string};
export function bookingPatch(body:Record<string,unknown>,options:{deferTime?:boolean}={}):BookingPatch{
 if(!uuid(body.item_id))throw Error('商品を選択してください');const patch:Record<string,string>={item_id:body.item_id};
 for(const k of ['staff','store'] as const){if(typeof body[k]!=='string'||!(body[k] as string).trim()||(body[k] as string).length>200)throw Error('担当者・店舗名を入力してください');patch[k]=(body[k] as string).trim();}
 for(const k of ['start','end','from','to'] as const){if(!validDate(body[k])||(body[k] as string)<'2000-01-01'||(body[k] as string)>'2100-12-31')throw Error('利用・確保期間を確認してください');patch[k]=body[k] as string;}
 for(const k of ['delivery','pickup'] as const){if(body[k]!==''&&!validDate(body[k]))throw Error('配送・集荷日を確認してください');patch[k]=body[k] as string;}
 if(patch.end<patch.start||patch.to<patch.from||[patch.start,patch.end,patch.delivery,patch.pickup].filter(Boolean).some(d=>d<patch.from||d>patch.to))throw Error('確保期間には利用・配送・集荷日をすべて含めてください');for(const k of ['deliveryRequired','pickupRequired'] as const){if(body[k]!==undefined){if(typeof body[k]!=='boolean')throw Error('配送・集荷の有無を選択してください');(patch as Record<string,unknown>)[k]=body[k];if(body[k]===false&&patch[k==='deliveryRequired'?'delivery':'pickup'])throw Error('不要な配送・集荷の日付を空欄にしてください');}}if(body.transport!==undefined)(patch as Record<string,unknown>).transport=parseTransport(body.transport,options);return patch as unknown as BookingPatch;
}
export function unitNumber(value:unknown){if(value===null||value==='')return null;if(!Number.isInteger(value)||(value as number)<1||(value as number)>250)throw Error('番号は1〜250から選択してください');return value as number;}
export function resolveUnitNumber(model:InventoryModel,r:InventoryRecord,value:unknown,existing=model.records){
 if(value!=='auto'){
  const number=unitNumber(value);if(number===null)return null;
  const candidate={...r,booking:{...r.booking,unitNumber:number}};let valid=true;try{validateNumber(model,candidate,number);}catch{valid=false;}
  const hard=slotSchedule([{...candidate,booking:{...candidate.booking,...manualDateRange(candidate.booking)}}]);
  const collisions=slotSchedule(existing.map(e=>({...e,booking:{...e.booking,...manualDateRange(e.booking)}}))).some(e=>hard.some(c=>c.item_id===e.item_id&&c.unit_number===e.unit_number&&c.group_key!==e.group_key&&c.occupied_from<=e.occupied_to&&e.occupied_from<=c.occupied_to));
  if(valid&&!collisions)return number;
  r={...r,booking:{...r.booking,unitSwitches:undefined,sourceUnitSwitches:undefined}};
 }
 const available=availableAutomaticNumbers(model,r,existing);
 available.sort((a,b)=>automaticPackingScore(model,r,a,existing)-automaticPackingScore(model,r,b,existing)||a-b);if(available.length)return available[0];
 throw Error('確保期間を通して空いている番号がありません。日程を調整するか未割当を選択してください');
}
export function availableAutomaticNumbers(model:InventoryModel,r:InventoryRecord,existing=model.records){
 const item=model.items.find(i=>i.id===r.itemId);if(!item)throw Error('有効な商品を選択してください');
 const available:number[]=[];for(let n=unitStart(item);n<=250;n++){const cycle=occupiedCycle(r.booking);if([cycle.from,...(item.schedule??[]).filter(s=>cycle.from<=s.effective_date&&s.effective_date<=cycle.to).map(s=>s.effective_date)].some(d=>n>=unitStart(item)+(stockOn(item,d)?.usable??0)))break;try{validateNumber(model,r,n);}catch{continue;}if(automaticNumberAvailable(model,r,n,existing))available.push(n);}
 return available;
}
export function validateNumber(model:InventoryModel,r:InventoryRecord,n:number|null){const item=model.items.find(i=>i.id===r.itemId);if(!item)throw Error('有効な商品を選択してください');for(const segment of unitSegments({...r.booking,unitNumber:n})){const number=segment.unitNumber;if(number==null)continue;const cycle=occupiedCycle(segment);const checks=[cycle.from,...(item.schedule??[]).filter(s=>cycle.from<=s.effective_date&&s.effective_date<=cycle.to).map(s=>s.effective_date)];if(!Number.isInteger(number)||number<unitStart(item)||number>250||checks.some(d=>number>=unitStart(item)+(stockOn(item,d)?.total??0)))throw Error('この機器番号は確保期間中の保有数を超えています');}}
export function slotSchedule(records:InventoryRecord[]){return records.filter(r=>!r.deleted).flatMap(r=>unitSegments(r.booking).filter(b=>b.unitNumber!=null).map(b=>({item_id:r.itemId,unit_number:b.unitNumber,group_key:b.group,occupied_from:occupiedCycle(b).from,occupied_to:occupiedCycle(b).to})));}
/** Check only newly occupied days when rerouting an existing booking.
 * An unchanged historical overlap must not prevent moving away from it.
 * Subtraction is per item, physical unit and booking group, including transit.
 */
export function addedSlotSchedule(before:InventoryRecord[],after:InventoryRecord[]){
 const previous=slotSchedule(before);
 return slotSchedule(after).flatMap(slot=>{
  let ranges=[{from:slot.occupied_from,to:slot.occupied_to}];
  for(const old of previous){
   if(old.item_id!==slot.item_id||old.unit_number!==slot.unit_number||old.group_key!==slot.group_key)continue;
   ranges=ranges.flatMap(r=>{
    if(old.occupied_to<r.from||old.occupied_from>r.to)return[r];
    return [...(r.from<old.occupied_from?[{from:r.from,to:addDays(old.occupied_from,-1)}]:[]),...(r.to>old.occupied_to?[{from:addDays(old.occupied_to,1),to:r.to}]:[])];
   });
  }
  return ranges.map(r=>({...slot,occupied_from:r.from,occupied_to:r.to}));
 });
}
export function holdBatchInput(body:Record<string,unknown>){
 const holdPhase=body.holdPhase??'hold';if(holdPhase!=='hold'&&holdPhase!=='waiting_shipping')throw Error('確保するステータスを選択してください');
 if(!uuid(body.batch_id)||body.staff_mode!=='external'&&!uuid(body.staff_id))throw Error('担当者を選択してください');
 const patch=bookingPatch({item_id:(body.lines as any[])?.[0]?.item_id,staff:'担当者',store:body.store_name,start:body.start,end:body.end,from:body.from,to:body.to,delivery:body.delivery??'',pickup:body.pickup??'',deliveryRequired:body.deliveryRequired,pickupRequired:body.pickupRequired,transport:body.transport},{deferTime:true});
 if(!Array.isArray(body.lines)||body.lines.length<1||body.lines.length>20)throw Error('商品を1〜20行で指定してください');const lines=body.lines.map((line:any)=>{if(!uuid(line.item_id)||!Number.isInteger(line.quantity)||line.quantity<1||line.quantity>100)throw Error('商品・台数を確認してください');if(!Array.isArray(line.numbers)||line.numbers.length!==line.quantity)throw Error('台数分の番号を指定してください（未割当も選択できます）');if(!Number.isInteger(line.screen_quantity??0)||(line.screen_quantity??0)<0||(line.screen_quantity??0)>line.quantity)throw Error('背景スクリーンは貸出機器の台数以下で指定してください');return {item_id:line.item_id,quantity:line.quantity,screen_quantity:line.screen_quantity??0,numbers:line.numbers.map((n:unknown)=>n==='auto'?'auto' as const:unitNumber(n))};});if(lines.reduce((n,l)=>n+l.quantity,0)>100)throw Error('一度の仮押さえは100台までです');if(typeof body.note!=='string'||body.note.length>2000)throw Error('備考は2000文字までです');return {batch_id:body.batch_id,staff_id:body.staff_id,patch,lines,holdPhase,note:body.note,...manualConfirmation({status:body.status??'hold',managementNo:body.managementNo??''})};
}

/** Collection day is day zero: three full days off; next dispatch is day four.
 * Return transit is independently protected by occupiedCycle. */
export function automaticSchedule(records:InventoryRecord[]){
 return records.filter(r=>!r.deleted).flatMap(r=>unitSegments(r.booking).filter(b=>b.unitNumber!=null).map(b=>{const c=occupiedCycle(b),pickup=b.pickupRequired===false?b.end:b.pickup||b.to;return{item_id:r.itemId,unit_number:b.unitNumber,group_key:b.group,occupied_from:c.from,occupied_to:b.repair?c.to:[c.to,validDate(pickup)?addDays(pickup,3):c.to].sort().at(-1)!};}));
}
export function automaticNumberAvailable(model:InventoryModel,record:InventoryRecord,number:number,existing=model.records){
 const related=model.records.filter(r=>r.itemId===record.itemId&&r.booking.group===record.booking.group);
 const candidates=(related.length?related.map(r=>r.booking.key===record.booking.key?record:r):[record]).map(r=>({...r,booking:{...r.booking,unitNumber:number}}));
 const item=model.items.find(i=>i.id===record.itemId);if(!item)return false;
 for(const candidate of candidates){
  const cycle=occupiedCycle(candidate.booking);
  const checks=[cycle.from,...(item.schedule??[]).filter(s=>cycle.from<=s.effective_date&&s.effective_date<=cycle.to).map(s=>s.effective_date)];
  if(checks.some(d=>number<unitStart(item)||number>=unitStart(item)+(stockOn(item,d)?.usable??0)))return false;
  try{validateNumber(model,candidate,number);}catch{return false;}
 }
 const schedule=model.adminReservation?slotSchedule:automaticSchedule;
 return !schedule(existing).some(other=>schedule(candidates).some(s=>s.item_id===other.item_id&&s.unit_number===other.unit_number&&s.group_key!==other.group_key&&s.occupied_from<=other.occupied_to&&s.occupied_to>=other.occupied_from));
}

export function turnaroundWarnings(candidates:InventoryRecord[],existing:InventoryRecord[]){
 const warnings:string[]=[];for(const r of candidates){if(r.booking.unitNumber==null)continue;for(const other of existing){if(other.deleted||other.itemId!==r.itemId||other.booking.group===r.booking.group)continue;for(const a of slotSchedule([r]))for(const b of slotSchedule([other])){if(a.unit_number!==b.unit_number)continue;const [early,late]=a.occupied_from<=b.occupied_from?[r,other]:[other,r];const pickup=early.booking.pickupRequired===false?early.booking.end:early.booking.pickup||early.booking.to;const dispatch=occupiedCycle(late.booking).from;if(validDate(pickup)&&dispatch>pickup&&dispatch<addDays(pickup,4))warnings.push(`${a.unit_number}号：集荷 ${pickup} → 次の発送 ${dispatch} は丸3日空いていません`);}}}return[...new Set(warnings)];
}

/** Best fit within nearby occupied boundaries, retaining long unused lanes.
 * Open/distant boundaries are capped at one year so ancient history cannot
 * outweigh current scheduling. Uses the same protected transit/turnaround
 * spans as availability, including extension groups and unit switches. */
export function automaticPackingScore(model:InventoryModel,record:InventoryRecord,number:number,existing=model.records){
 const related=model.records.filter(r=>r.itemId===record.itemId&&r.booking.group===record.booking.group&&r.booking.key!==record.booking.key);
 const schedule=model.adminReservation?slotSchedule:automaticSchedule;
 const candidates=schedule([...related,record].map(r=>({...r,booking:{...r.booking,unitNumber:number}})));
 const from=candidates.map(s=>s.occupied_from).sort()[0],to=candidates.map(s=>s.occupied_to).sort().at(-1)!;
 const neighbors=schedule(existing).filter(s=>s.item_id===record.itemId&&s.unit_number===number&&s.group_key!==record.booking.group);
 const before=neighbors.filter(s=>s.occupied_to<from).map(s=>s.occupied_to).sort().at(-1),after=neighbors.filter(s=>s.occupied_from>to).map(s=>s.occupied_from).sort()[0];
 const gap=(a:string,b:string)=>Math.max(0,Math.min(365,(Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000-1));
 return(before?gap(before,from):365)+(after?gap(to,after):365);
}
