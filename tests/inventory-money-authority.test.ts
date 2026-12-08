import {test} from 'node:test';import assert from 'node:assert/strict';
import {applyApprovalFees,approvalFees} from '../lib/approval-fees';import {applyAllmightPricing} from '../lib/allmight/pricing';import {validateRentalPricing} from '../lib/allmight/price-catalog';
const total=(r:any)=>['利用金額','利用金額_0','利用金額_1','利用金額_2','利用金額_3','配送費'].reduce((s,k)=>s+Number(r[k]?.value||0),0)-Number(r.調整額?.value||0);
test('explicit rental and shipping produce the intended total, with either discount or surcharge',()=>{
 for(const [rental,shipping]of[['80000','5000'],['150000','3000'],['0','0']]){const r:any={利用金額:{value:'100000'},利用金額_0:{value:'20000'},調整額:{value:'9000'}};const data=approvalFees({}, {delivery_fee:shipping,rental_fee:rental});applyApprovalFees(r,data);assert.equal(total(r),Number(rental)+Number(shipping));const before=structuredClone(r);applyApprovalFees(r,data);assert.deepEqual(r,before);assert.equal(r.計算,undefined);}
});
test('blank quote retains normal pricing and existing adjustments; shipping-only changes do not erase discounts',()=>{const r:any={利用金額:{value:'100000'},配送費:{value:'2000'},調整額:{value:'10000'}};applyApprovalFees(r,approvalFees({}, {delivery_fee:'5000',rental_fee:''}));assert.equal(total(r),95000);assert.equal(r.調整額.value,'10000');});
test('product master pricing supports a new product without any JS rate table and clears removed slots',()=>{
 const r:any={日付_0:{value:'2026-12-10'},日付_1:{value:'2026-12-12'},レンタル機材:{value:'新コンテンツ'},利用金額_0:{value:'90000'}};
 assert.deepEqual(applyAllmightPricing(r,{'新コンテンツ':validateRentalPricing({d3:12345,month:50000,extra:1000})}).warnings,[]);assert.equal(r.利用金額.value,'12345');assert.equal(r.利用金額_0.value,'0');
 applyApprovalFees(r,approvalFees({}, {delivery_fee:'2000',rental_fee:'10000'}));assert.equal(total(r),12000);
 for(const v of [{d3:-1},{month:1.2},{extra:'500'},[]])assert.throws(()=>validateRentalPricing(v));
});
import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';
test('kintone customization protects managed values and contains no independent pricing calculation',()=>{let handler:any;runInNewContext(readFileSync('external/kintone-rental-management-pricing.js','utf8'),{kintone:{events:{on:(_events:any,fn:any)=>handler=fn},app:{record:{getHeaderMenuSpaceElement:()=>null}}}});const r:any={external_project_id:{value:'rental-management:11111111-1111-4111-8111-111111111111'},利用金額:{value:'45000'},配送費:{value:'5000'},調整額:{value:'1000'}};handler({type:'app.record.edit.show',record:r});assert.equal(r.利用金額.disabled,true);assert.equal(r.利用金額.value,'45000');assert.equal(total(r),49000);});

test('changing contents or tariff later preserves the explicitly quoted total, including delivery changes',()=>{
 const data=approvalFees({}, {rental_fee:'80000',delivery_fee:'5000'}),r:any={日付_0:{value:'2026-12-10'},日付_1:{value:'2026-12-12'},レンタル機材:{value:'新コンテンツ'}};
 applyAllmightPricing(r,{'新コンテンツ':{d3:100000}});applyApprovalFees(r,data);assert.equal(total(r),85000);
 r.日付_1.value='2026-12-23';applyAllmightPricing(r,{'新コンテンツ':{d14:150000}});applyApprovalFees(r,data);assert.equal(total(r),85000);
 applyApprovalFees(r,approvalFees(data,{delivery_fee:'7000'}));assert.equal(total(r),87000);
});
