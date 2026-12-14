import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cancellationTargets,executeCancellation,cancellationFailure,type CancellationTarget} from '../lib/inventory/case-cancellation';
const record=(id:string,number='1314',revision='2')=>({$id:{value:id},$revision:{value:revision},管理番号:{value:number},補足欄:{value:'[rental-local:local-id]'}});
const targets=()=>cancellationTargets('1314',{app:10,id:'14'},[{app:10,record:record('14')},{app:11,record:record('25')}]);
test('cancellation rejects duplicate management numbers, wrong app record identity and local markers',()=>{
 assert.throws(()=>cancellationTargets('1314',undefined,[{app:11,record:record('1','999')}]),/一致/);
 assert.throws(()=>cancellationTargets('1314',{app:10,id:'14'},[{app:10,record:record('15')}]),/一致/);
 assert.throws(()=>cancellationTargets('1314',undefined,[{app:11,record:record('1')},{app:11,record:record('2')}]),/複数/);
 assert.throws(()=>cancellationTargets('1314',undefined,[{app:11,record:record('1')}],'other-id'),/一致/);
});
test('both app deletions share a single atomic request; retry after uncertain success skips already removed records',async()=>{
 const stored=new Map(targets().map(t=>[`${t.app}:${t.id}`,t]));let calls=0;
 const ports={read:async(app:number,id:string)=>{const t=stored.get(`${app}:${id}`);return t?{record:t.record,revision:t.revision}:null;},remove:async(ts:CancellationTarget[])=>{calls++;assert.equal(ts.length,2);ts.forEach(t=>stored.delete(`${t.app}:${t.id}`));}};
 await executeCancellation(targets(),ports);assert.equal(calls,1);await executeCancellation(targets(),ports);assert.equal(calls,1);
});
test('external edits and partial failure never report success',async()=>{
 let removed=false;
 await assert.rejects(()=>executeCancellation(targets(),{read:async()=>({record:record('14'),revision:'3'}),remove:async()=>{removed=true;}}),/変更/);assert.equal(removed,false);
 await assert.rejects(()=>executeCancellation(targets(),{read:async(app,id)=>({record:record(id),revision:'2'}),remove:async()=>{throw Error('permission denied');}}),/permission denied/);
});

test('permission failures explain why repeated retries cannot complete deletion',()=>{assert.match(cancellationFailure({status:403}),/権限不足・403/);assert.match(cancellationFailure({status:409}),/変更/);assert.match(cancellationFailure(Error('network')),/通信/);});
