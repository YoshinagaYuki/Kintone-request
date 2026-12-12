import test from 'node:test';
import assert from 'node:assert/strict';
import {localBoardLanes,localBoardRecords} from '../lib/inventory/local-board';
import {localBookingInput} from '../lib/inventory/custom-category';
const item={id:'22222222-2222-4222-8222-222222222222',name:'ぺったんお餅つき',schedule:[{item_id:'22222222-2222-4222-8222-222222222222',effective_date:'2026-12-13',total_count:5,reserve_count:1},{item_id:'22222222-2222-4222-8222-222222222222',effective_date:'2026-12-23',total_count:5,reserve_count:0}]};
const b={id:'11111111-1111-4111-8111-111111111111',item_id:item.id,staff_id:'33333333-3333-4333-8333-333333333333',store_name:'店舗',quantity:2,start_date:'2026-12-13',end_date:'2026-12-14',delivery_date:'2026-12-12',pickup_date:'2026-12-15',booking_status:'hold' as const,note:'',revision:1};
test('reserve change shows five physical rows; fifth device is reserve only until the change date',()=>{
 const lanes=localBoardLanes(item,['2026-12-13','2026-12-22','2026-12-23'],[]);assert.equal(lanes.length,5);assert.deepEqual(lanes.map(l=>l.number),[1,2,3,4,5]);assert.equal(lanes[4].bookings.length,1);assert.equal(lanes[4].bookings[0].status,'blocked');assert.equal(lanes[4].bookings[0].to,'2026-12-22');
});
test('quantity is projected once per device with stable explicit numbers; finance and dates are not rewritten',()=>{
 const records=localBoardRecords([{...b,unit_numbers:[1,2]}],[],[{booking_id:b.id,management_no:'1500'}]);assert.equal(records.length,2);assert.deepEqual(records.map(r=>r.booking.unitNumber),[1,2]);assert.equal(records[0].booking.managementNo,'1500');assert.equal(records[0].booking.from,'2026-12-12');const lanes=localBoardLanes(item,['2026-12-13','2026-12-14'],records);assert.equal(lanes[0].bookings[0].store,'店舗');
 const unassigned=localBoardRecords([b],[],[]);assert.deepEqual(unassigned.map(r=>r.booking.unitNumber),[null,null]);assert.equal(localBoardLanes(item,['2026-12-13'],unassigned).filter(l=>l.kind==='unassigned').length,2);
});
test('device numbers cannot repeat, exceed quantity or exceed the supported range',()=>{
 for(const unit_numbers of [[1,1],[1,2,3],[0,2],[251,null]])assert.throws(()=>localBookingInput({...b,unit_numbers}));assert.deepEqual(localBookingInput({...b,unit_numbers:[1,null]}).unit_numbers,[1,null]);
});
