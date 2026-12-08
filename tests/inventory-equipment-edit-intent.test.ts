import {test} from 'node:test';
import assert from 'node:assert/strict';
import {updateRequestEquipment,assertEquipmentEditIntent} from '../lib/inventory/request-change';
import {ALLMIGHT_FMT_LABELS as L,equipmentLabel} from '../lib/allmight-fmt';
const source={[equipmentLabel(1)]:'あひるサンダーv2',[equipmentLabel(2)]:'あひるサンダーv2',[L.usageStart]:'2026-12-12',[L.usageEnd]:'2026-12-13',[L.deliveryDate]:'2026-12-11',[L.pickupDate]:'2026-12-14'};
const patch={start:'2026-12-12',end:'2026-12-13',delivery:'2026-12-10',pickup:'2026-12-14',staff:'担当',store:'店舗'} as any;
test('1245: changing delivery keeps exactly two v2 units and the other dates',()=>{const result=updateRequestEquipment(source,1,'あひるサンダーv2',[],patch);assertEquipmentEditIntent(source,result.data,[]);assert.equal(result.equipment.filter(Boolean).length,2);assert.equal(result.data[L.deliveryDate],'2026-12-10');for(const k of [L.usageStart,L.usageEnd,L.pickupDate])assert.equal(result.data[k],source[k]);assert.deepEqual(result.addedSlots,[]);});
test('rejects accidental third equipment before saving, even with a date change',()=>{const result=updateRequestEquipment({...source,[equipmentLabel(3)]:'あひるサンダーv2'},1,'あひるサンダーv2',[],patch);assert.throws(()=>assertEquipmentEditIntent(source,result.data,[]),/機器構成/);});
test('explicit addition and replacement allow only the requested slots',()=>{const result=updateRequestEquipment(source,1,'JET Cola',['あひるサンダーv2'],patch);assertEquipmentEditIntent(source,result.data,[1,...result.addedSlots]);assert.throws(()=>assertEquipmentEditIntent(source,result.data,[1]),/機器構成/);});
