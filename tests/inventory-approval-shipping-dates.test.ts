import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {approvalShippingDates} from '../lib/inventory/approval-shipping-dates';
import {approvalCorrections} from '../lib/mail/approval-corrections';
import {ganttEntry,type InventoryRequest} from '../lib/inventory/gantt';
test('approval uses the extension state rather than querying a synthetic request column',()=>{
 const route=readFileSync('app/api/admin/requests/[id]/approve/route.ts','utf8');
 assert.doesNotMatch(route,/\.select\(\s*["'][^"']*pickup_cancelled/);
 assert.match(route,/from\('inventory_extensions'\).*'parent_request_id'.*'complete'/);
 const changed=approvalShippingDates(data,{delivery:'2026-12-16',pickup:'invalid'},10,true);
 assert.equal(changed['集荷日付'],data['集荷日付']);
});
const data={'利用開始日':'2026-12-20','利用最終日':'2026-12-22','配送日付':'2026-12-19','集荷日付':'2026-12-23','機器商品①':'JET Cola',_internal_rental_fee:100000,_approved_delivery_fee:20000};
test('approval changes shipping dates in stored fields and inventory while keeping rental and negotiated fees',()=>{const next=approvalShippingDates(data,{delivery:'2026-12-18',pickup:'2026-12-24'},10);assert.equal(next['利用開始日'],data['利用開始日']);assert.equal(next._internal_rental_fee,100000);assert.equal(next._approved_delivery_fee,20000);assert.equal(data['配送日付'],'2026-12-19');const e=ganttEntry({id:'x',parsed_data:next} as InventoryRequest);assert.deepEqual([e?.delivery,e?.pickup,e?.from,e?.to],['2026-12-18','2026-12-24','2026-12-18','2026-12-24']);assert.deepEqual(approvalCorrections(data,[],next).map(r=>r.key),['配送日付','集荷日付'].sort());});
test('tezukuru inferred usage stays fixed when shipping dates are adjusted',()=>{const next=approvalShippingDates(data,{delivery:'2026-12-18',pickup:'2026-12-24'},49);assert.equal(next._inventory_usage_start,'2026-12-20');assert.equal(next._inventory_usage_end,'2026-12-22');const e=ganttEntry({id:'x',parsed_data:next} as InventoryRequest,'tezukuru');assert.equal(e?.start,'2026-12-20');assert.equal(e?.end,'2026-12-22');});
test('reject invalid dates and shipping inside the rental period; support same day and absent legs',()=>{assert.throws(()=>approvalShippingDates(data,{delivery:'2026-12-21',pickup:'2026-12-24'},10),/以前/);assert.throws(()=>approvalShippingDates(data,{delivery:'2026-12-19',pickup:'2026-12-21'},10),/以降/);assert.throws(()=>approvalShippingDates(data,{delivery:'2026-02-30',pickup:'2026-12-24'},10));assert.equal(approvalShippingDates(data,undefined,10),data);const next=approvalShippingDates({...data,_inventory_delivery_required:false,_inventory_pickup_required:false},{delivery:'',pickup:''},10);assert.equal(next['配送日付'],data['配送日付']);assert.equal(approvalShippingDates(data,{delivery:'2026-12-20',pickup:'2026-12-22'},10)['配送日付'],'2026-12-20');});
