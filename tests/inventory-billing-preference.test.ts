import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crossesMonth,defaultBillingParts,removeBillingPart,validateBillingPreference,billingPreferenceData,readBillingPreference} from '../lib/billing-preference';
import {validateMonthlyBills} from '../lib/inventory/monthly-billing';
test('split choice is eligible only for a valid range crossing months, including year change',()=>{
 assert.equal(crossesMonth('2027-01-03','2027-01-31'),false);
 assert.equal(crossesMonth('2027-01-31','2027-02-01'),true);
 assert.equal(crossesMonth('2027-12-31','2028-01-01'),true);
 assert.equal(crossesMonth('','2027-02-01'),false);
 assert.equal(crossesMonth('2027-03-01','2027-02-01'),false);
});
test('Jan29–Mar5 supports three or two bills while preserving original dates',()=>{
 const three=defaultBillingParts('2027-01-29','2027-03-05');
 assert.equal(validateBillingPreference(three,'2027-01-29','2027-03-05').length,3);
 const two=removeBillingPart(three,1);
 assert.equal(two[0].start,'2027-01-29');assert.equal(two[0].end,'2027-02-28');assert.equal(two[1].end,'2027-03-05');
 assert.equal(validateBillingPreference(two,'2027-01-29','2027-03-05').length,2);
 assert.equal(validateMonthlyBills(two.map((r,i)=>({...r,sales:'10000',delivery:i?'':'2027-01-28',pickup:i?'2027-03-06':''}))).length,2);
});
test('billing request rejects holes, overlap, duplicate months and changed outer dates',()=>{
 const rows=defaultBillingParts('2027-01-29','2027-03-05');
 for(const patch of [{start:'2027-02-02'},{start:'2027-01-31'},{month:'2027-01'},{month:'2027-04'},{start:'bad'}])assert.throws(()=>validateBillingPreference(rows.map((r,i)=>i===1?{...r,...patch}:r),'2027-01-29','2027-03-05'));
 assert.throws(()=>validateBillingPreference(rows,'2027-01-28','2027-03-05'));
});
test('stored preference is plain readable text plus metadata, never an authoritative invoice',()=>{
 const rows=defaultBillingParts('2027-01-29','2027-03-05'),stored=billingPreferenceData(rows);
 assert.deepEqual(readBillingPreference(stored._billing_request),rows);assert.match(stored['請求分割希望'],/3回目/);
 assert.equal(Object.keys(stored).some(k=>k.startsWith('_monthly_')),false);
 assert.deepEqual(readBillingPreference('bad'),[]);assert.deepEqual(readBillingPreference(billingPreferenceData([])._billing_request),[]);
});
