import test from 'node:test';
import assert from 'node:assert/strict';
import {isCustomCategory,localBookingInput,localUsage} from '../lib/inventory/custom-category';
import {inventoryViewHref} from '../lib/inventory/view-navigation';
const input={id:'11111111-1111-4111-8111-111111111111',item_id:'22222222-2222-4222-8222-222222222222',staff_id:'33333333-3333-4333-8333-333333333333',store_name:'店舗',quantity:2,start_date:'2026-12-12',end_date:'2026-12-13',delivery_date:'2026-12-11',pickup_date:'2026-12-14',booking_status:'hold',note:'',revision:0};
test('custom brand routing preserves product/date and rejects arbitrary paths',()=>{
 const code='custom_7fba257f438540a3a3d32750ef6069a0';assert.equal(isCustomCategory(code),true);assert.equal(isCustomCategory('allmight'),false);
 assert.equal(inventoryViewHref(`/admin/inventory/${code}?start=2026-12-11&product=item`),`/admin/inventory/${code}?start=2026-12-11&product=item`);
 assert.equal(inventoryViewHref('/admin/inventory/unknown'),null);assert.equal(inventoryViewHref(`https://example.com/admin/inventory/${code}`),null);
});
test('custom inventory includes both transport days in stock usage',()=>{
 const b=localBookingInput(input);assert.equal(localUsage([b],'2026-12-10'),0);assert.equal(localUsage([b],'2026-12-11'),2);assert.equal(localUsage([b],'2026-12-14'),2);assert.equal(localUsage([b],'2026-12-15'),0);
 const none=localBookingInput({...input,delivery_date:'',pickup_date:''});assert.equal(localUsage([none],'2026-12-11'),0);assert.equal(localUsage([none],'2026-12-12'),2);
});
test('invalid dates, quantity, revisions and statuses cannot be saved',()=>{
 for(const patch of [{quantity:0},{quantity:1.5},{end_date:'2026-12-11'},{delivery_date:'2026-12-13'},{pickup_date:'2026-12-12'},{revision:-1},{booking_status:'approved'},{staff_id:''},{note:'x'.repeat(2001)}])assert.throws(()=>localBookingInput({...input,...patch}));
 assert.equal(localBookingInput({...input,booking_status:'registered',revision:1,rental_amount:50000,billing_month:'2026-12'}).booking_status,'registered');
});
