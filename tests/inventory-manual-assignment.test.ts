import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manualDateRange,manualRecord,manualSlotSchedule,manualEditConflicts,manualBufferWarnings} from '../lib/inventory/manual-assignment';
import {automaticNumberAvailable,slotSchedule} from '../lib/inventory/operations';
import {inventoryUnitOptions} from '../lib/inventory/unit-options';
import {withShippingRecord} from '../lib/inventory/shipping-record';
import {layoutBoard} from '../lib/inventory/board';
import {applyInventoryEdits,type InventoryModel,type InventoryRecord} from '../lib/inventory/model';
const item={id:'a',name:'あひるサンダー',total_count:6,reserve_count:0};
const rec=(key:string,start:string,end:string,delivery:string,pickup:string):InventoryRecord=>({itemId:'a',booking:{id:key,key,group:key,kind:'request',staff:'担当',store:key,managementNo:'',status:'hold',unitNumber:6,start,end,delivery,pickup,from:delivery,to:pickup,href:'',transport:{address:'愛知県名古屋市'}}});
const previous=withShippingRecord(rec('大和鶴間','2026-12-05','2026-12-06','2026-12-04','2026-12-07'),item.name);
const next=withShippingRecord(rec('千代田橋','2026-12-12','2026-12-13','2026-12-11','2026-12-14'),item.name);
const model=(records:InventoryRecord[])=>({items:[item],records,version:1} as InventoryModel);
test('Dec12-13 unit6 is manually selectable despite Dec9 transit boundary, while auto stays strict',()=>{
 assert.equal(previous.booking.to,'2026-12-09');assert.equal(next.booking.from,'2026-12-09');
 const m=model([previous]);assert.equal(automaticNumberAvailable(m,next,6),false);
 const dates=manualDateRange(next.booking);assert.deepEqual(dates,{from:'2026-12-11',to:'2026-12-14'});
 assert.equal(inventoryUnitOptions(m,'a',dates.from,dates.to,manualSlotSchedule(m.records))[5].available,true);
 assert.doesNotThrow(()=>manualEditConflicts([next],[],[previous],new Set(['千代田橋'])));
 assert.equal(manualBufferWarnings([next],[previous],new Set(['千代田橋'])).length,1);
 const frozen=JSON.stringify(previous);manualRecord(previous);assert.equal(JSON.stringify(previous),frozen);
});
test('manual save rejects actual usage, delivery and pickup collisions including same-day boundaries',()=>{
 for(const day of ['2026-12-11','2026-12-12','2026-12-13','2026-12-14']){
  const other=rec('conflict',day,day,day,day);
  assert.throws(()=>manualEditConflicts([next],[],[other],new Set(['千代田橋'])),/利用日・納品日・集荷日/);
 }
 const blocked={...previous,booking:{...previous.booking,status:'blocked',from:'2026-12-10',to:'2026-12-15'}};
 assert.throws(()=>manualEditConflicts([next],[],[blocked],new Set(['千代田橋'])),/重なって/);
});
test('mixed edits cannot use manual exception to bypass automatic checks or sibling collisions',()=>{
 const other={...next,booking:{...next.booking,key:'auto',group:'auto',unitNumber:5}};
 const existing={...previous,booking:{...previous.booking,unitNumber:5}};
 assert.throws(()=>manualEditConflicts([next,other],[],[existing],new Set(['千代田橋'])),/自動割当/);
 const sibling={...next,booking:{...next.booking,key:'sibling',group:'sibling'}};
 assert.throws(()=>manualEditConflicts([next,sibling],[],[],new Set(['千代田橋','sibling'])),/利用日・納品日・集荷日/);
});
test('saved manual assignment survives loading and does not appear as a false board collision',()=>{
 const saved=applyInventoryEdits([next],[{booking_key:'千代田橋',patch:{manualUnitOverride:true},deleted:false}],[])[0];
 assert.equal(saved.booking.manualUnitOverride,true);
 const lanes=layoutBoard(item,['2026-12-05','2026-12-09','2026-12-12','2026-12-16'],[previous.booking,saved.booking]);
 assert.equal(lanes.some(l=>l.kind==='overflow'),false);
 assert.equal(automaticNumberAvailable(model([saved]),previous,6),false);
 const actual={...previous.booking,start:'2026-12-12',end:'2026-12-13',delivery:'2026-12-11',pickup:'2026-12-14',from:'2026-12-11',to:'2026-12-14'};
 assert.equal(layoutBoard(item,['2026-12-12'],[actual,saved.booking]).some(l=>l.kind==='overflow'),true);
});
test('unit switches protect only the actual customer dates on each physical unit',()=>{
 const switched={...next,booking:{...next.booking,unitNumber:5,unitSwitches:[{date:'2026-12-13',number:6}]}};
 assert.deepEqual(manualSlotSchedule([switched]).map(s=>[s.unit_number,s.occupied_from,s.occupied_to]),[[5,'2026-12-11','2026-12-12'],[6,'2026-12-13','2026-12-14']]);
 assert.equal(slotSchedule([switched])[0].occupied_from,'2026-12-09');
});

import {slideConfirmationNumbers} from '../lib/inventory/confirmation-conflicts';
test('formal registration retains safe manual rotations and slides a real collision to free equipment',()=>{
 const manual={...next,booking:{...next.booking,manualUnitOverride:true}};
 const result=slideConfirmationNumbers(model([previous]),[manual],[previous]);
 assert.equal(result.records[0].booking.unitNumber,6);assert.equal(result.changes.length,0);
 const actual=rec('collision','2026-12-12','2026-12-13','2026-12-11','2026-12-14');
 const slid=slideConfirmationNumbers(model([actual]),[manual],[actual]);assert.notEqual(slid.records[0].booking.unitNumber,6);assert.equal(slid.records[0].booking.manualUnitOverride,false);assert.equal(manual.booking.unitNumber,6);
});
