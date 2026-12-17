import type {InventoryRecord} from './model';
import {slotSchedule} from './operations';
import {editConflictSchedule} from './edit-conflicts';

/** Manual assignment protects customer dates; automatic allocation still protects full transit. */
export {manualDateRange} from './manual-dates';
import {manualDateRange} from './manual-dates';
export function manualRecord(r:InventoryRecord):InventoryRecord{
 if(r.booking.status==='blocked')return r;
 return {...r,booking:{...r.booking,...manualDateRange(r.booking),extensionPossible:false}};
}
export const manualSlotSchedule=(records:InventoryRecord[])=>slotSchedule(records.map(manualRecord));
const overlaps=(a:ReturnType<typeof slotSchedule>[number],b:ReturnType<typeof slotSchedule>[number])=>a.item_id===b.item_id&&a.unit_number===b.unit_number&&a.group_key!==b.group_key&&a.occupied_from<=b.occupied_to&&b.occupied_from<=a.occupied_to;
const conflicts=(s:ReturnType<typeof editConflictSchedule>)=>s.candidate.some(a=>s.existing.some(b=>overlaps(a,b)));
/** Strict checks for every non-manual edit precede the RPC's version-locked customer-date check. */
export function manualEditConflicts(candidates:InventoryRecord[],before:InventoryRecord[],existing:InventoryRecord[],manualKeys:Set<string>){
 if(!manualKeys.size)return editConflictSchedule(candidates,before,existing);
 for(const record of candidates.filter(r=>!manualKeys.has(r.booking.key!))){
  if(conflicts(editConflictSchedule([record],before,[...existing,...candidates.filter(r=>r!==record)])))throw Error('自動割当の確保期間が別の予定と重なっています');
 }
 const result=editConflictSchedule(candidates.map(manualRecord),before.map(manualRecord),existing.map(manualRecord));
 if(conflicts(result))throw Error('利用日・納品日・集荷日が同じ機器番号の別予定と重なっています');
 return result;
}
export function manualBufferWarnings(candidates:InventoryRecord[],existing:InventoryRecord[],manualKeys:Set<string>){
 const warnings=new Set<string>();
 for(const r of candidates.filter(r=>manualKeys.has(r.booking.key!))){
  const full=slotSchedule([r]), customer=manualSlotSchedule([r]);
  for(const other of [...existing,...candidates]){
   if(other.itemId!==r.itemId || other.booking.group===r.booking.group)continue;
   const slots=slotSchedule([other]);
   for(const a of full)for(const b of slots){
    if(!overlaps(a,b))continue;
    if(customer.some(x=>manualSlotSchedule([other]).some(y=>overlaps(x,y))))continue;
    const from=a.occupied_from>b.occupied_from?a.occupied_from:b.occupied_from;
    const to=a.occupied_to<b.occupied_to?a.occupied_to:b.occupied_to;
    const days=from===to?from:from+'〜'+to;
    warnings.add(a.unit_number+'号機は'+days+'に「'+other.booking.store+'」の輸送・返却・点検の余裕期間と重なります。納品・利用・集荷日は重なりません。');
   }
  }
 }
 return [...warnings];
}
