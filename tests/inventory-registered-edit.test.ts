import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registeredEditCandidates} from '../lib/requests/registered-edit-model';
import type {InventoryModel,InventoryRecord} from '../lib/inventory/model';
import {equipmentLabel,ALLMIGHT_FMT_LABELS as L} from '../lib/allmight-fmt';
const parsed={[equipmentLabel(1)]:'あひるサンダーv2',[equipmentLabel(2)]:'あひるサンダーv2',[L.usageStart]:'2026-12-04',[L.usageEnd]:'2026-12-07',[L.deliveryDate]:'2026-12-03',[L.pickupDate]:'2026-12-08',[L.eventBooth]:'旧店舗'};
const request={id:'case',status:'registered',management_no:'1215',parsed_data:parsed,form_types:{kintone_app_id:10}};
const records:InventoryRecord[]=[9,10].map((n,i)=>({itemId:'a',booking:{id:'case',key:`request:case:${i}`,group:`case:${i}`,kind:'request',status:'registered',staff:'旧担当',store:'旧店舗',managementNo:'1215',unitNumber:n,start:'2026-12-04',end:'2026-12-07',delivery:'2026-12-03',pickup:'2026-12-08',from:'2026-11-30',to:'2026-12-10',shippingBase:{from:'2026-11-30',to:'2026-12-10'},href:''}}));
const model={items:[{id:'a',name:'あひるサンダーv2',total_count:25,reserve_count:2},{id:'b',name:'別機材',total_count:5,reserve_count:0}],records,version:1} as InventoryModel;
test('registered contact and store edits retain management number, every physical unit and manual date padding',()=>{
 const before=JSON.stringify(model);const result=registeredEditCandidates(model,request,{...parsed,[L.eventBooth]:'新店舗'},'新担当');
 assert.deepEqual(result.records.map(r=>r.booking.unitNumber),[9,10]);assert.deepEqual(result.records.map(r=>[r.booking.managementNo,r.booking.from,r.booking.to,r.booking.start,r.booking.end]),Array(2).fill(['1215','2026-11-30','2026-12-10','2026-12-04','2026-12-07']));assert.equal(result.records[0].booking.store,'新店舗');assert.equal(JSON.stringify(model),before);
});
test('changing a product does not carry a physical number or accessory to the other product',()=>{
 const result=registeredEditCandidates(model,request,{...parsed,[equipmentLabel(1)]:'別機材'},'担当');assert.equal(result.records[0].itemId,'b');assert.equal(result.records[0].booking.unitNumber,null);assert.equal(result.records[1].booking.unitNumber,10);
});
test('removed and added slots are represented for atomic assignment reconciliation',()=>{
 assert.equal(registeredEditCandidates(model,request,{...parsed,[equipmentLabel(2)]:''},'担当').records.length,1);
 const result=registeredEditCandidates(model,request,{...parsed,[equipmentLabel(3)]:'別機材'},'担当');assert.equal(result.records[2].booking.key,'request:case:2');assert.equal(result.records[2].booking.group,'case:2');assert.equal(result.records[2].booking.unitNumber,null);
});
test('an unchanged parent pickup suppressed by extension is never restored by a contact edit',()=>{
 const parent={...model,records:records.map(r=>({...r,booking:{...r.booking,pickup:'',pickupRequired:false}}))};
 const result=registeredEditCandidates(parent,request,parsed,'担当');assert.equal(result.records[0].booking.pickup,'');
});
test('invalid dates and unknown equipment cannot proceed to persistence',()=>{
 assert.throws(()=>registeredEditCandidates(model,request,{...parsed,[L.usageEnd]:'2026-11-01'},'担当'));
 assert.throws(()=>registeredEditCandidates(model,request,{...parsed,[equipmentLabel(1)]:'存在しない'},'担当'));
});
