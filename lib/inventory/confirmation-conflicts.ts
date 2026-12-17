import {manualRecord} from './manual-assignment';
import type {InventoryRecord,InventoryModel} from './model';
import {slotSchedule,resolveUnitNumber,turnaroundWarnings,validateNumber} from './operations';
import {occupiedCycle} from './occupied-cycle';
import {shippingPlan} from './shipping-policy';
export type ConfirmationConflict={item:string;number:number;from:string;to:string;otherFrom:string;otherTo:string;store:string;managementNo:string;overlapFrom:string;overlapTo:string};
/** Match the database's inclusive, per-physical-unit check, including transit and switches. */
export function confirmationConflicts(candidates:InventoryRecord[],existing:InventoryRecord[],items:{id:string;name:string}[]):ConfirmationConflict[]{
 const result:ConfirmationConflict[]=[],seen=new Set<string>();
 for(const candidate of candidates){for(const a of slotSchedule([candidate])){for(const other of [...existing,...candidates]){for(const b of slotSchedule([other])){
  if(a.item_id!==b.item_id||a.unit_number!==b.unit_number||a.group_key===b.group_key||a.occupied_from>b.occupied_to||a.occupied_to<b.occupied_from)continue;
  const key=[a.item_id,a.unit_number,a.group_key,b.group_key,a.occupied_from,b.occupied_from].join(':');if(seen.has(key))continue;seen.add(key);
  result.push({item:items.find(i=>i.id===a.item_id)?.name??'商品',number:a.unit_number!,from:a.occupied_from,to:a.occupied_to,otherFrom:b.occupied_from,otherTo:b.occupied_to,store:other.booking.store,managementNo:other.booking.managementNo,overlapFrom:[a.occupied_from,b.occupied_from].sort().at(-1)!,overlapTo:[a.occupied_to,b.occupied_to].sort()[0]});
  if(result.length>=10)return result;
 }}}}
 return result;
}

export type ConfirmationNumberChange={key?:string;group?:string;itemId?:string;item:string;from:number|null;to:number;fromDate:string;toDate:string;clearSwitches?:boolean};
/** Keep every safe choice. A real collision moves only this rental's physical group to a free normal unit. */
export function slideConfirmationNumbers(model:InventoryModel,candidates:InventoryRecord[],existing:InventoryRecord[],options:{preserveUnassigned?:boolean;strict?:boolean}={}){
 const output=candidates.map(r=>({...r,booking:{...r.booking}})),changes:ConfirmationNumberChange[]=[];
 const groups=new Map<string,InventoryRecord[]>();for(const r of output){const key=JSON.stringify([r.itemId,r.booking.group]);groups.set(key,[...(groups.get(key)??[]),r]);}
 for(const members of groups.values()){
  if(options.preserveUnassigned&&members.every(r=>r.booking.unitNumber==null))continue;
  const outside=output.filter(r=>!members.includes(r)),reserved=[...existing,...outside];
  const safe=new Set(members.map(r=>r.booking.unitNumber)).size===1&&members.every(candidate=>{
   const n=candidate.booking.unitNumber??null;if(n===null)return false;
   try{validateNumber(model,candidate,n);}catch{return false;}
   const manual=!model.adminReservation&&candidate.booking.manualUnitOverride===true&&options.strict!==true;
   if(confirmationConflicts(manual?[manualRecord(candidate)]:[candidate],manual?reserved.map(manualRecord):reserved,model.items).length)return false;
   return model.adminReservation||manual||!turnaroundWarnings([candidate],reserved).length;
  });
  if(safe)continue;
  const reset=members.map(r=>({...r,booking:{...r.booking,unitSwitches:undefined,sourceUnitSwitches:undefined,manualUnitOverride:false}}));
  if(!model.adminReservation&&reset.some(r=>shippingPlan(r.booking,model.items.find(i=>i.id===r.itemId)?.name??'',model.warehouseClosures).unresolved))throw Error('配送先の輸送日数が未確定のため、自動振り替えはできません。往路・復路の日数を確認してください。');
  // Availability must see the edited spans, rather than the old version of this same physical group.
  const planModel={...model,records:[...reserved,...reset]};let next:number|null;
  try{next=resolveUnitNumber(planModel,reset[0],'auto',reserved);}catch{throw Error(`${model.items.find(i=>i.id===members[0].itemId)?.name??'商品'}：確保期間を通して空いている機器番号がありません。日程または配送条件を確認してください。入力内容は残っています。`);}
  if(next==null)throw Error('空き機器番号を確保できませんでした');
  for(const candidate of members){const from=candidate.booking.unitNumber??null,cycle=occupiedCycle(candidate.booking);changes.push({key:candidate.booking.key,group:candidate.booking.group,itemId:candidate.itemId,item:model.items.find(i=>i.id===candidate.itemId)?.name??'商品',from,to:next,fromDate:cycle.from,toDate:cycle.to,clearSwitches:!!candidate.booking.unitSwitches?.length||!!candidate.booking.sourceUnitSwitches?.length});candidate.booking={...candidate.booking,unitNumber:next,unitSwitches:undefined,sourceUnitSwitches:undefined,manualUnitOverride:false};}
 }
 return{records:output,changes};
}
/** Persisted with the same conflict-checked transaction as the edited dates. */
export function automaticSlideAssignments(changes:ConfirmationNumberChange[]){return changes.map(c=>({key:c.key,group:c.group,item:c.itemId,number:c.to,clearSwitches:c.clearSwitches===true}));}
