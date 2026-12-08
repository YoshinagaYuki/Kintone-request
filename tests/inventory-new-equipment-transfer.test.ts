import {test} from 'node:test';import assert from 'node:assert/strict';
import {applyEquipmentCodes} from '../lib/kintone/shipping-mapping';import {applyAllmightPricing} from '../lib/allmight/pricing';
test('new content transfers under its exact product name without borrowing an unrelated shipping code',()=>{
 const r:any={配送機器:{value:'HAJI  Check'},ドロップダウン_7:{value:'ATD'},配送機器_0:{value:'あひるサンダー'},配送機器_1:{value:''},ドロップダウン_10:{value:'STCB'}};applyEquipmentCodes(r);
 assert.equal(r.配送機器.value,'HAJI  Check');assert.equal(r.ドロップダウン_7.value,'');assert.equal(r.ドロップダウン_11.value,'ATD');assert.equal(r.ドロップダウン_10.value,'');
 const price:any={レンタル機材:{value:'HAJI  Check'},日付_0:{value:'2026-12-10'},日付_1:{value:'2026-12-12'}};assert.deepEqual(applyAllmightPricing(price,{'HAJI  Check':{d3:50000,d14:70000,d21:90000,month:100000,extra:5000}}).warnings,[]);assert.equal(price.利用金額.value,'50000');
});
