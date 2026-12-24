import {test} from 'node:test';import assert from 'node:assert/strict';
import {monthlyBills,validateMonthlyBills,monthlyParsed,withoutMonthlyMetadata} from '../lib/inventory/monthly-billing';
import {monthlyAdjustment} from '../lib/inventory/monthly-revenue';
import {requestDateSnapshot} from '../lib/kintone/request-dates';
import {confirmationMapping,applyConfirmationShipping} from '../lib/inventory/confirmation-shipping';
const filled=(rows:ReturnType<typeof monthlyBills>)=>rows.map((r,i)=>({...r,sales:String((i+1)*10000)}));
test('monthly invoices preserve January 3 through March 4 without extending to month end',()=>{
 const rows=validateMonthlyBills(filled(monthlyBills('2027-01-03','2027-03-04','2027-01-02','2027-03-05')));
 assert.deepEqual(rows.map(r=>[r.start,r.end,r.delivery,r.pickup]),[['2027-01-03','2027-01-31','2027-01-02',''],['2027-02-01','2027-02-28','',''],['2027-03-01','2027-03-04','','2027-03-05']]);
});
test('leap February and year boundaries use actual calendar months',()=>{
 assert.deepEqual(monthlyBills('2027-12-28','2028-03-01').map(r=>[r.month,r.end]),[['2027-12','2027-12-31'],['2028-01','2028-01-31'],['2028-02','2028-02-29'],['2028-03','2028-03-01']]);
});
test('manual end and shipping edits are allowed, with contiguous months and no phantom transport',()=>{
 const rows=filled(monthlyBills('2027-01-03','2027-03-04','2027-01-02','2027-03-05'));rows[2].end='2027-03-10';rows[2].pickup='2027-03-12';assert.equal(validateMonthlyBills(rows)[2].end,'2027-03-10');
 for(const bad of [rows.map((r,i)=>i===1?{...r,start:'2027-02-02'}:r),rows.map((r,i)=>i===1?{...r,delivery:'2027-02-01'}:r),rows.map((r,i)=>i===0?{...r,pickup:'2027-02-01'}:r),rows.map((r,i)=>i===2?{...r,pickup:'2027-03-09'}:r)])assert.throws(()=>validateMonthlyBills(bad));
});
test('entered monthly revenue is integer yen, including zero',()=>{
 const rows=filled(monthlyBills('2027-01-03','2027-02-02'));rows[0].sales='0';assert.equal(validateMonthlyBills(rows)[0].sales,'0');for(const sales of ['-1','2.1','1000000000','NaN'])assert.throws(()=>validateMonthlyBills(rows.map((r,i)=>i?{...r,sales}:r)));
});
test('monthly metadata keeps original input intact and suppresses unnecessary shipping in normal registration',()=>{
 const base={企業名:'会社',_approved_delivery_fee:'5000'},row=filled(monthlyBills('2027-01-03','2027-03-04'))[1];const parsed=monthlyParsed(base,row,'root',1);
 assert.equal(parsed['◯月分として請求'],'2027年2月分');assert.equal(parsed._approved_delivery_fee,'0');assert.equal(base._approved_delivery_fee,'5000');
 assert.deepEqual(requestDateSnapshot(parsed,10),{'日付_0':'2027-02-01','日付_1':'2027-02-28','納品_日付':'','集荷_日付':''});
 const mapping={mappings:[{fmt_label:'配送日付',kintone_code:'納品_日付',required:true},{fmt_label:'集荷日付',kintone_code:'集荷_日付',required:true}]};
 assert.equal(confirmationMapping(mapping as any,parsed).mappings.every(m=>!m.required),true);const record:any={};applyConfirmationShipping(record,parsed,mapping as any);assert.equal(record['手配種別'].value,'手配不要');assert.equal(record['集荷_手配種別'].value,'手配不要');
});
test('tax-exclusive monthly total is exact with existing adjustments and delivery charges',()=>{
 assert.equal(monthlyAdjustment('105000','5000','80000'),'30000');assert.equal(monthlyAdjustment('80000','30000','80000'),'30000');assert.equal(monthlyAdjustment('80000','30000','120000'),'-10000');assert.throws(()=>monthlyAdjustment('bad',0,100));
});

test('public form data cannot choose a monthly billing identity or revenue target',()=>{const data={店舗:'店舗',_monthly_root:'forged',_monthly_sales:'0',_monthly_index:2};assert.deepEqual(withoutMonthlyMetadata(data),{店舗:'店舗'});assert.equal(data._monthly_root,'forged');});

import {createMonthlyRecord,type MonthlyRegistrationPorts} from '../lib/inventory/monthly-registration';
test('a lost creation response never causes a second monthly record',async()=>{
 let attempted=false,created=0;const ports:MonthlyRegistrationPorts={claim:async()=>{if(attempted)return false;attempted=true;return true;},create:async()=>{created++;throw Error('response lost');},reset:async()=>{attempted=false;},definitelyRejected:()=>false};
 await assert.rejects(createMonthlyRecord(ports),/response lost/);await assert.rejects(createMonthlyRecord(ports),/重複発行/);assert.equal(created,1);
});
test('an existing monthly marker recovers identity without creating or claiming again',async()=>{
 const result=await createMonthlyRecord({find:async()=>['existing'],claim:async()=>{throw Error('must not claim');},create:async()=>{throw Error('must not create');},reset:async()=>{},definitelyRejected:()=>false});assert.equal(result.recordId,'existing');
 await assert.rejects(createMonthlyRecord({find:async()=>['one','two'],claim:async()=>true,create:async()=>({recordId:'new'}),reset:async()=>{},definitelyRejected:()=>false}),/複数/);
});
test('a definite rejected create releases only its retry guard',async()=>{
 let attempted=false,count=0;const ports:MonthlyRegistrationPorts={claim:async()=>{if(attempted)return false;attempted=true;return true;},create:async()=>{if(!count++)throw Error('rejected');return{recordId:'created'};},reset:async()=>{attempted=false;},definitelyRejected:()=>true};
 await assert.rejects(createMonthlyRecord(ports));assert.equal((await createMonthlyRecord(ports)).recordId,'created');
});

import {requestedMonthlyBills} from '../lib/inventory/requested-monthly-billing';
import {billingPreferenceData} from '../lib/billing-preference';
test('requested invoice splits become distinct registration rows with unchanged outer shipping dates',()=>{
 const p={...billingPreferenceData([{month:'2027-01',start:'2027-01-03',end:'2027-01-31'},{month:'2027-02',start:'2027-02-01',end:'2027-02-28'},{month:'2027-03',start:'2027-03-01',end:'2027-03-31'}]),利用開始日:'2027-01-03',利用最終日:'2027-03-31',配送日付:'2026-12-28',集荷日付:'2027-04-01'};
 const rows=validateMonthlyBills(requestedMonthlyBills(p));
 assert.deepEqual(rows.map(r=>[r.start,r.end,r.delivery,r.pickup,r.sales]),[['2027-01-03','2027-01-31','2026-12-28','',''],['2027-02-01','2027-02-28','','',''],['2027-03-01','2027-03-31','','2027-04-01','']]);
 assert.equal(requestedMonthlyBills({}).length,0);assert.throws(()=>requestedMonthlyBills({...p,_billing_request:'broken'}));
});
test('a three-month usage can use two requested invoices without restoring a third row',()=>{
 const p={...billingPreferenceData([{month:'2027-01',start:'2027-01-29',end:'2027-02-28'},{month:'2027-03',start:'2027-03-01',end:'2027-03-05'}]),利用開始日:'2027-01-29',利用最終日:'2027-03-05'};
 assert.equal(requestedMonthlyBills(p).length,2);assert.equal(requestedMonthlyBills(p)[1].end,'2027-03-05');
});
test('blank monthly sales keeps ordinary pricing, while explicit zero remains zero',()=>{
 const rows=monthlyBills('2027-01-03','2027-02-28');rows[1].sales='0';assert.deepEqual(validateMonthlyBills(rows).map(r=>r.sales),['','0']);
});
