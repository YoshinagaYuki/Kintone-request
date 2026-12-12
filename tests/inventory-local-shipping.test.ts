import test from 'node:test';
import assert from 'node:assert/strict';
import {localShippingRecord,assertLocalShippingSaved,LOCAL_EQUIPMENT_FIELDS} from '../lib/inventory/local-shipping';
import {localRevenue,localDetailsInput,sameLocalPayload} from '../lib/inventory/local-business';
import {localBookingInput} from '../lib/inventory/custom-category';
const b=localBookingInput({id:'11111111-1111-4111-8111-111111111111',item_id:'22222222-2222-4222-8222-222222222222',staff_id:'33333333-3333-4333-8333-333333333333',store_name:'店舗',quantity:2,start_date:'2026-12-12',end_date:'2026-12-13',delivery_date:'2026-12-11',pickup_date:'2026-12-14',booking_status:'registered',note:'社外に共有しない社内メモ',revision:1,rental_amount:60000,delivery_fee:15000,billing_month:'2026-12',details:{company:'取引先',delivery_address:'東京都内配送先',delivery_recipient:'受領者',delivery_phone:'0000000000',pickup_address:'東京都内集荷先',pickup_recipient:'集荷担当',pickup_phone:'0000000001',emergency_name:'緊急担当',emergency_phone:'0000000002'}});
test('registered local business maps quantity, dates, separate addresses and emergency to App11 only',()=>{
 const r=localShippingRecord(b,'1500','ぺったんお餅つき',"ЯyoGame'S",'担当者');
 assert.equal(r['配送機器'].value,'ぺったんお餅つき');assert.equal(r['配送機器_0'].value,'ぺったんお餅つき');assert.equal(r['配送機器_1'].value,'');
 assert.equal(r['納品_日付'].value,'2026-12-11');assert.equal(r['集荷_日付'].value,'2026-12-14');assert.equal(r['納品_住所'].value,'東京都内配送先');assert.equal(r['集荷_住所'].value,'東京都内集荷先');assert.equal(r['緊急連絡先'].value,'緊急担当');
 assert.equal(r['利用金額'],undefined);assert.equal(r['調整額'],undefined);assert.equal(JSON.stringify(r).includes('社外に共有しない'),false);assert.equal(String(r['補足欄'].value).includes('\n'),false);
});
test('editing only dates retains the same equipment count and never appends a third unit',()=>{
 const before=localShippingRecord(b,'1500','ぺったんお餅つき',"ЯyoGame'S",'担当者'),after=localShippingRecord({...b,delivery_date:'2026-12-10'},'1500','ぺったんお餅つき',"ЯyoGame'S",'担当者');
 assert.equal(LOCAL_EQUIPMENT_FIELDS.filter(k=>after[k].value).length,2);for(const k of LOCAL_EQUIPMENT_FIELDS)assert.deepEqual(after[k],before[k]);assert.equal(after['管理番号'].value,before['管理番号'].value);assert.equal(b.rental_amount,60000);
 assert.doesNotThrow(()=>assertLocalShippingSaved(after,after));assert.throws(()=>assertLocalShippingSaved(after,{...after,'配送機器_1':{value:'余分な1台'}}));
});
test('cancelled/no-delivery/no-pickup bookings clear dates and set arrangement to unnecessary',()=>{
 const c=localShippingRecord({...b,cancelled_at:'2026-12-12'},'1500','機器',"ЯyoGame'S",'担当者');assert.equal(c['納品_日付'].value,'');assert.equal(c['集荷_日付'].value,'');assert.equal(c['手配種別'].value,'手配不要');
 const n=localShippingRecord({...b,delivery_date:null,pickup_date:null},'1500','機器',"ЯyoGame'S",'担当者');assert.equal(n['手配種別'].value,'手配不要');assert.equal(n['集荷_手配種別'].value,'手配不要');
});
test('sales use manually agreed amounts and target month; pending/cancelled rows do not count',()=>{
 assert.deepEqual(localRevenue([b,{...b,cancelled_at:'2026-12-12'},{...b,booking_status:'hold'},{...b,billing_month:'2027-01'}],'2026-12'),{rental:60000,delivery:15000,count:1});
 assert.throws(()=>localBookingInput({...b,rental_amount:null}));assert.throws(()=>localBookingInput({...b,billing_month:null}));assert.throws(()=>localDetailsInput({applicant_email:'a@b.com\nCc: other@b.com'}));assert.throws(()=>localDetailsInput({},true));
 assert.equal(sameLocalPayload({a:1,b:{z:2,x:3}},{b:{x:3,z:2},a:1}),true);assert.equal(sameLocalPayload({details:{email:'one'}},{details:{email:'two'}}),false);
});
import {executeLocalShipping,type LocalShippingPorts} from '../lib/inventory/local-shipping-flow';
import type {KintoneRawRecord} from '../lib/kintone/client';
test('uncertain create is recovered with the persisted number and the existing shipment',async()=>{
 let issued=0,created=0,updated=0,saved:KintoneRawRecord|null=null,number='',recordId='';
 const ports:LocalShippingPorts={issue:async()=>{issued++;return '1501';},persist:async p=>{if(p.management_no)number=String(p.management_no);if(p.shipping_record_id)recordId=String(p.shipping_record_id);},find:async()=>saved?[{$id:{value:'100'},補足欄:saved['補足欄']}]:[],read:async()=>({record:saved!,revision:'1'}),create:async r=>{created++;saved=r;throw Error('connection lost after server committed');},update:async(_id,r)=>{updated++;saved=r;}};
 const input={booking:b,itemName:'ぺったんお餅つき',businessName:"ЯyoGame'S",staffName:'担当者'};
 await assert.rejects(()=>executeLocalShipping(input,ports));assert.equal(number,'1501');assert.equal(recordId,'');
 const result=await executeLocalShipping({...input,managementNo:number},ports);
 assert.equal(result.managementNo,'1501');assert.equal(recordId,'100');assert.equal(issued,1);assert.equal(created,1);assert.equal(updated,1);
});
test('a missing or ambiguous linked shipment never creates another record',async()=>{
 let created=0;const ports:LocalShippingPorts={issue:async()=>{throw Error('must not issue');},persist:async()=>{},find:async()=>[],read:async()=>{throw Error('must not read');},create:async()=>{created++;return {recordId:'new'};},update:async()=>{}};
 const input={booking:b,itemName:'機器',businessName:"ЯyoGame'S",staffName:'担当者',managementNo:'1502',shippingRecordId:'existing'};
 await assert.rejects(()=>executeLocalShipping(input,ports));ports.find=async()=>[{$id:{value:'1'}},{$id:{value:'2'}}];await assert.rejects(()=>executeLocalShipping(input,ports));ports.find=async()=>[{$id:{value:'1'},補足欄:{value:'another case'}}];await assert.rejects(()=>executeLocalShipping(input,ports));assert.equal(created,0);
});
