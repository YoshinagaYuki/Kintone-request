import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarRequestVisible,calendarRequestRows,linkedHoldReplaced,calendarCopyRows} from '../lib/inventory/calendar-visibility';
test('only final registered requests appear; pending, staff approval, processing and failed registration stay hidden',()=>{
 for(const status of ['pending','approved','processing','register_failed','rejected'])assert.equal(calendarRequestVisible({status,management_no:'1234'}),false);
 assert.equal(calendarRequestVisible({status:'registered',management_no:'1234'}),true);
 assert.equal(calendarRequestVisible({status:'registered',management_no:null}),false);
 assert.equal(calendarRequestVisible({status:'registered',management_no:'1234',deleted_at:'2026-12-04'}),false);
});
test('hiding calendar requests does not remove pending requests required by approval and editing APIs',()=>{
 const rows=[{id:'pending',status:'pending',management_no:null},{id:'done',status:'registered',management_no:'1234'}];
 assert.deepEqual(calendarRequestRows(rows,true).map(r=>r.id),['done']);assert.equal(calendarRequestRows(rows,false),rows);
});
test('a linked admin hold stays visible while pending and is replaced exactly when registration completes',()=>{
 const links=[{request_id:'case',requests:{status:'pending',deleted_at:null}}];
 assert.equal(linkedHoldReplaced(links,new Set(),true),false);
 assert.equal(linkedHoldReplaced(links,new Set(),false),true);
 links[0].requests.status='registered';assert.equal(linkedHoldReplaced(links,new Set(['case']),true),true);
 links[0].requests.deleted_at='2026-12-04' as any;assert.equal(linkedHoldReplaced(links,new Set(['case']),true),false);
});
test('pending copied applications cannot alter the displayed source assignment or collection date',()=>{
 const copies=[{child_request_id:'pending'},{child_request_id:'done'}];
 assert.deepEqual(calendarCopyRows(copies,new Set(['done']),true),[{child_request_id:'done'}]);assert.equal(calendarCopyRows(copies,new Set(),false),copies);
});
import {markAwaitingRequests} from '../lib/inventory/calendar-visibility';
test('restored admin reservations point to their pending request instead of opening an unavailable source editor',()=>{
 const records:{booking:{key:string;kind:string;awaitingRequestId?:string}}[]=[{booking:{key:'hold:one:0',kind:'hold'}},{booking:{key:'sheet:two',kind:'imported'}},{booking:{key:'request:pending:0',kind:'request'}}];
 const result=markAwaitingRequests(records,[{source_key:'hold:one:0',request_id:'pending'},{source_key:'sheet:two',request_id:'done'}],new Set(['pending']));
 assert.equal(result[0].booking.awaitingRequestId,'pending');assert.equal(result[1].booking.awaitingRequestId,undefined);assert.equal(result[2].booking.awaitingRequestId,undefined);assert.equal('awaitingRequestId'in records[0].booking,false);
});
test('an administrator copy saved as a reservation remains yellow while an unrelated applicant stays hidden',()=>{
 const rows=[{id:'public',status:'pending',management_no:null},{id:'admin-copy',status:'pending',management_no:null}];
 assert.deepEqual(calendarRequestRows(rows,true,new Set(['admin-copy'])).map(r=>r.id),['admin-copy']);
});
