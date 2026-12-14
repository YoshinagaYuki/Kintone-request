import {test} from 'node:test';
import assert from 'node:assert/strict';
import {holdWorkflow} from '../lib/inventory/hold-workflow';
import {withHoldDeadlines,type HoldDeadline} from '../lib/inventory/hold-deadlines';
import type {InventoryRecord} from '../lib/inventory/model';
const record=(key='hold:one:0'):InventoryRecord=>({itemId:'a',booking:{key,id:key,group:key,bundleKey:'batch:one',kind:'hold',status:'hold',managementNo:'',staff:'担当',store:'店舗',start:'2027-01-01',end:'2027-01-03',from:'2026-12-30',to:'2027-01-05',delivery:'2026-12-31',pickup:'2027-01-04',href:'',holdCreatedAt:'2026-12-01T03:00:00Z',unitNumber:5}});
const state=(date='2026-12-20'):HoldDeadline=>({case_key:'batch:one',source_keys:['hold:one:0'],deadline_date:date,review_state:'checking',revision:1,updated_at:'2026-12-14T03:00:00Z'});
test('manual expiry uses Japan end of day, while the full last day triggers notice',()=>{
 const [r]=withHoldDeadlines([record()],[state()]);const start=Date.parse('2026-12-19T15:00:00Z');
 assert.equal(holdWorkflow([r.booking],start-1).dueToday,false);assert.equal(holdWorkflow([r.booking],start).dueToday,true);
 assert.equal(holdWorkflow([r.booking],Date.parse('2026-12-20T14:59:59Z')).overdue,false);assert.equal(holdWorkflow([r.booking],Date.parse('2026-12-20T15:00:00Z')).overdue,true);
});
test('checking retains allocation and alerts; same case inherits date without touching schedule or fees',()=>{
 const a=record(),b=record('hold:two:0'),[x,y]=withHoldDeadlines([a,b],[state()]);
 assert.equal(x.booking.holdReviewState,'checking');assert.equal(y.booking.holdDeadlineDate,'2026-12-20');
 for(const k of ['unitNumber','start','end','delivery','pickup','from','to','holdCreatedAt']as const)assert.equal(x.booking[k],a.booking[k]);
 const info=holdWorkflow([x.booking],Date.parse('2026-12-21'));assert.equal(info.checking,true);assert.equal(info.overdue,true);assert.equal(info.label,'確認中');
});
test('unrelated cases are isolated, newer explicit actions win, shipping waiting is excluded from expiry notifications',()=>{
 const a=record(),b=record('other');b.booking.bundleKey='other';const out=withHoldDeadlines([a,b],[state(),{...state('2026-12-28'),review_state:'open',updated_at:'2026-12-14T04:00:00Z'}]);
 assert.equal(out[0].booking.holdDeadlineDate,'2026-12-28');assert.equal(out[1].booking.holdDeadlineDate,undefined);
 out[0].booking.holdPhase='waiting_shipping';assert.equal(holdWorkflow([out[0].booking],Date.parse('2026-12-28T03:00:00Z')).dueToday,false);
});
test('three-day urgency is calculated by Japanese calendar days and explicit date works for undated legacy holds',()=>{
 const a=record();delete a.booking.holdCreatedAt;const[r]=withHoldDeadlines([a],[state('2027-01-02')]);
 assert.equal(holdWorkflow([r.booking],Date.parse('2026-12-30T01:00:00Z')).remainingDays,3);assert.equal(holdWorkflow([r.booking],Date.parse('2026-12-30T01:00:00Z')).soon,true);
});
