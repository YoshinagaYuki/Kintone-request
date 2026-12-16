import test from "node:test";
import assert from "node:assert/strict";
import {eventShippingDates,reviewedEventPeriod} from "../lib/tezukuru-application";
import {requestKits} from "../lib/inventory/request-kits";
import {ganttEntry,type InventoryRequest} from "../lib/inventory/gantt";
import {rentalMetadata} from "../lib/inventory/rental-items";

test("staff can change dates without replacing the customer's event period",()=>{
 const dates=eventShippingDates("2027-01-01","2027-01-08");
 const approved=reviewedEventPeriod(dates.start,dates.end,"2026-12-28","2027-01-11");
 assert.deepEqual(approved,{_inventory_usage_start:"2027-01-01",_inventory_usage_end:"2027-01-08"});
 const entry=ganttEntry({id:"record",parsed_data:{...approved,"配送日付":"2026-12-28","集荷日付":"2027-01-11",_inventory_kit_names:["キット"]},created_at:"2026-12-21",status:"registered"} as unknown as InventoryRequest,"tezukuru");
 assert.equal(entry?.start,dates.start);
 assert.equal(entry?.end,dates.end);
 assert.equal(entry?.delivery,"2026-12-28");
 assert.equal(entry?.pickup,"2027-01-11");
});
test("same-day events and legitimately omitted legs keep valid boundaries",()=>{
 const day="2027-01-01";
 assert.deepEqual(reviewedEventPeriod(day,day,"",day),reviewedEventPeriod(day,day,day,null));
 assert.throws(()=>reviewedEventPeriod(day,day,"2027-01-02",""));
 assert.throws(()=>reviewedEventPeriod(day,day,day,"2026-12-31"));
 assert.throws(()=>reviewedEventPeriod(day,day,day,"not a date"));
});
const kits=[{id:"a",name:"キットA",is_active:true},{id:"b",name:"キットB",is_active:false}];
test("request-specific kits resolve current names, archived items, overrides and quantities",()=>{
 const parsed=rentalMetadata([{item_id:"a",quantity:3,name:"旧名称"}]);
 const lines=requestKits("id",parsed,kits,[{booking_key:"request:id:1",patch:{item_id:"b"}},{booking_key:"request:other:0",patch:{item_id:"b"}}]);
 assert.deepEqual(lines,[{item_id:"a",quantity:2,name:"キットA",inactive:false},{item_id:"b",quantity:1,name:"キットB",inactive:true}]);
 assert.deepEqual(requestKits("id",{_inventory_kit_names:["キットA","キットA","キットB"]},kits,[]),lines);
 assert.deepEqual(requestKits("id",{_inventory_rental_items:[],_inventory_kit_names:["キットA"]},kits,[]),[]);
 assert.throws(()=>requestKits("id",{_inventory_kit_names:["不明"]},kits,[]));
});
