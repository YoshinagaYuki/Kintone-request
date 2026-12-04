import type {InventoryModel,InventoryRecord} from './model';
import type {PuzzleGroup,PuzzleMove} from './unit-puzzle';
import {unitPuzzlePreview} from './unit-puzzle';
import {validateNumber} from './operations';
import {editConflictSchedule} from './edit-conflicts';
export function puzzleGroups(model:InventoryModel,itemId:string):PuzzleGroup[]{
 const groups=new Map<string,InventoryRecord[]>();
 for(const r of model.records.filter(r=>r.itemId===itemId)){const list=groups.get(r.booking.group)??[];list.push(r);groups.set(r.booking.group,list);}
 return [...groups].map(([group,rs])=>({key:rs[0].booking.key!,group,itemId,number:rs[0].booking.unitNumber??null,movable:rs.every(r=>(r.booking.kind!=='request'||r.booking.status==='registered')&&r.booking.status!=='blocked'&&!r.booking.unitSwitches?.length&&!r.booking.sourceUnitSwitches?.length&&(r.booking.unitNumber??null)===(rs[0].booking.unitNumber??null)),entries:rs.map(r=>({key:r.booking.key!,store:r.booking.store,managementNo:r.booking.managementNo,start:r.booking.start,end:r.booking.end,from:r.booking.from,to:r.booking.to,status:r.booking.status,kind:r.booking.kind}))}));
}
export function prepareUnitPuzzle(model:InventoryModel,itemId:string,moves:PuzzleMove[]){
 const groups=puzzleGroups(model,itemId),preview=unitPuzzlePreview(groups,moves);
 if(!preview.changed.length)throw Error('変更する機器番号を選択してください');
 if(preview.conflicts.length)throw Error('利用日が重なる予定が残っています。移動先の予定も別の番号へ動かしてください');
 const byGroup=new Map(moves.filter(m=>preview.changed.includes(m.key)).map(m=>[groups.find(g=>g.key===m.key)!.group,m.number]));
 const candidates=model.records.filter(r=>r.itemId===itemId&&byGroup.has(r.booking.group)).map(r=>({...r,booking:{...r.booking,unitNumber:byGroup.get(r.booking.group)!,manualUnitOverride:true}}));
 for(const r of candidates)validateNumber(model,r,r.booking.unitNumber!);
 const existing=model.records.filter(r=>!candidates.some(c=>c.booking.key===r.booking.key));
 const hard=(r:InventoryRecord):InventoryRecord=>r.booking.status==='blocked'?r:{...r,booking:{...r.booking,from:r.booking.start,to:r.booking.end,delivery:'',pickup:'',deliveryRequired:false,pickupRequired:false,shippingBase:{from:r.booking.start,to:r.booking.end},transport:undefined,extensionPossible:false}};
 const schedule=editConflictSchedule(candidates.map(hard),model.records.map(hard),existing.map(hard));
 const assignments=[...byGroup].map(([group,number])=>({group,number,previous_number:groups.find(g=>g.group===group)?.number??null,keys:candidates.filter(r=>r.booking.group===group).flatMap(r=>[r.booking.key!,...(r.booking.monthlySourceKeys??[])])}));
 // Joined source months retain the same physical unit in every underlying fragment.
 for(const r of candidates)for(const key of r.booking.monthlySourceKeys??[])if(key!==r.booking.group&&!assignments.some(a=>a.group===key))assignments.push({group:key,number:r.booking.unitNumber!,previous_number:model.records.find(old=>old.booking.key===r.booking.key)?.booking.unitNumber??null,keys:[key]});
 return{...preview,candidates,assignments,schedule};
}
