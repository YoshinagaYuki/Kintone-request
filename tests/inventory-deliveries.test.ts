import{test}from'node:test';import assert from'node:assert/strict';import{deliveryRows,deliveryWeek,deliveriesInWeek}from'../lib/inventory/deliveries';import type{InventoryRecord}from'../lib/inventory/model';
const record=(id:string,date:string,itemId='a',no='1046'):InventoryRecord=>({itemId,booking:{key:`request:case:${id}`,id:'case',group:id,kind:'request',staff:'担当者',store:'店舗',managementNo:no,status:'registered',start:date,end:date,delivery:date,pickup:'',from:date,to:date,href:''}});
const items=[{id:'a',name:'A'},{id:'b',name:'B'}];
test('Monday-Friday week includes the whole week even when opened on Sunday; next week crosses years',()=>{assert.deepEqual(deliveryWeek('2026-11-01'),{monday:'2026-10-26',friday:'2026-10-30'});assert.deepEqual(deliveryWeek('2026-12-31',1),{monday:'2027-01-04',friday:'2027-01-08'});});
test('list includes all products, aggregates repeated units, and keeps missing management numbers explicit',()=>{const a=record('1','2026-10-26');const rows=deliveryRows([a,record('2','2026-10-26','b'),record('3','2026-10-26'),record('4','2026-10-27','a','')],items);assert.equal(rows.length,2);assert.deepEqual(rows[0].contents,[{name:'A',quantity:2},{name:'B',quantity:1}]);assert.equal(rows[1].managementNo,'');assert.deepEqual(rows[0].staff,['担当者']);});
test('exclude weekends, deleted, no-delivery, blocked, and unknown delivery dates; next week is separate',()=>{const no=record('no','2026-10-27');no.booking.deliveryRequired=false;const deleted={...record('deleted','2026-10-27'),deleted:true};const blocked=record('blocked','2026-10-27');blocked.booking.status='blocked';const rows=deliveryRows([record('mon','2026-10-26'),record('fri','2026-10-30'),record('sat','2026-10-31'),record('next','2026-11-02'),record('unknown',''),no,deleted,blocked],items);assert.deepEqual(deliveriesInWeek(rows,'2026-10-28').map(r=>r.date),['2026-10-26','2026-10-30']);assert.deepEqual(deliveriesInWeek(rows,'2026-10-28',1).map(r=>r.date),['2026-11-02']);});
test('duplicate record identity is not counted twice; separate unnumbered requests remain distinct',()=>{const a=record('1','2026-10-26','a','');const b=record('2','2026-10-26','b','');b.booking.id='other';assert.equal(deliveryRows([a,a,b],items).length,2);});

test('system application wins over spreadsheet entries with the same management number, even if store or shipping changed',()=>{const original=record('sheet','2026-10-27');original.booking.kind='imported';original.booking.store='旧店舗名';const current=record('current','2026-10-29');const rows=deliveryRows([original,current],items);assert.equal(rows.length,1);assert.equal(rows[0].store,'店舗');assert.equal(rows[0].date,'2026-10-29');assert.equal(rows[0].contents[0].quantity,1);current.booking.deliveryRequired=false;assert.equal(deliveryRows([original,current],items).length,0);});

import {incompleteDeliveries} from '../lib/inventory/delivery-completion';
import {loadWarehouseDeliveryTracking} from '../lib/inventory/delivery-tracking';
test('weekly pickup is grouped by pickup day independently of outbound date, completion and need',()=>{
 const a=record('a','2026-12-28'),b=record('b','2026-12-21'),c=record('c','2026-12-28');
 for(const r of [a,b,c])r.booking.pickup='2026-12-28';
 b.booking.deliveryRequired=false;
 c.booking.pickupRequired=false;
 const rows=deliveryRows([a,b,c],items,'pickup');
 assert.equal(rows.length,1);
 assert.equal(rows[0].contents[0].quantity,2);
 const key=deliveryRows([a],items)[0].key;
 assert.equal(key,JSON.stringify(['number:1046','2026-12-28']));
 assert.notEqual(key,rows[0].key);
 assert.equal(incompleteDeliveries(rows,{[key]:{key,completed:true,completedAt:null}}).length,1);
 b.booking.pickup='2027-01-04';
 assert.equal(deliveriesInWeek(deliveryRows([b],items,'pickup'),'2026-12-29',1).length,1);
 assert.deepEqual(deliveryRows([c,{...a,deleted:true},record('d','2026-12-28')],items,'pickup'),[]);
});
test('pickup tracking uses the return slip only, including when the outbound slip is missing',async()=>{
 const t=await loadWarehouseDeliveryTracking(['1046'],10,11,async(app,_query,fields)=>{
   assert.ok(fields.includes('tracking_no_pickup'));
   assert.ok(!fields.includes('tracking_no_ship'));
   return [{管理番号:{value:'1046'},tracking_no_pickup:{value:app===11?'return':'old'},carrier_pickup:{value:'佐川'}}];
 },'pickup');
 assert.equal(t['1046'].number,'return');
 assert.equal(t['1046'].carrier,'佐川');
});
