import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inventoryViewHref,inventoryViewKey,inventoryReturnHref} from '../lib/inventory/view-navigation';
import {liveRefreshPage,shouldRefreshView} from '../lib/inventory/live-refresh';
const view='/admin/inventory/allmight?start=2026-12-01&end=2027-03-01&period=quarter&product=duck-v2';
test('return from reservation and registration keeps the current product, start, custom end and period',()=>{
 assert.equal(inventoryReturnHref(view,null,'/admin/inventory/allmight'),view);
 assert.equal(inventoryReturnHref(view,'/admin/inventory/tezukuru?product=other','/admin/inventory/tezukuru'),view);
 assert.equal(inventoryReturnHref('/admin/requests/registered',view,'/admin/inventory/allmight'),view);
});
test('separate business view memory and invalid return links cannot replace the inventory route',()=>{
 assert.notEqual(inventoryViewKey(view),inventoryViewKey('/admin/inventory/tezukuru'));
 for(const bad of ['https://evil.example/admin/inventory/allmight','//evil.example/admin/inventory/allmight','javascript:alert(1)','/admin/requests/secret','/admin/inventory/allmight/../../login'])assert.equal(inventoryViewHref(bad),null);
 assert.equal(inventoryReturnHref('/admin/requests/abc',view,'/admin/inventory/tezukuru'),'/admin/inventory/tezukuru');
 assert.equal(inventoryViewHref(view+'&redirect=https://evil.example'),view);
});
test('poll inventory, request list and detail only; never refresh an edit form or settings page',()=>{
 for(const path of ['/admin/inventory/allmight','/admin/inventory/tezukuru','/admin/requests','/admin/requests/case-123'])assert.equal(liveRefreshPage(path),true);
 for(const path of ['/admin/requests/case/edit','/admin/login','/admin/settings','/apply/allmight'])assert.equal(liveRefreshPage(path),false);
});
test('another browser changes a revision: defer through editing and refresh once when editing closes',()=>{
 const state={visible:true,online:true,locked:false,remote:'101',rendered:'100'};
 assert.equal(shouldRefreshView({...state,locked:true}),false);
 assert.equal(shouldRefreshView({...state,visible:false}),false);
 assert.equal(shouldRefreshView({...state,online:false}),false);
 assert.equal(shouldRefreshView(state),true);
 assert.equal(shouldRefreshView({...state,rendered:'101'}),false);
 assert.equal(shouldRefreshView({...state,rendered:undefined}),false);
});
import {createRevisionWatcher} from '../lib/inventory/live-refresh';
test('real polling controller fetches a revision, defers while editing and refreshes exactly once afterward',async()=>{
 let rendered='100',locked=true,refreshes=0,calls=0,visible=true,online=true;
 const watcher=createRevisionWatcher({state:()=>({visible,online,locked,rendered}),version:async()=>{calls++;return '101';},accept:v=>{rendered=v;},refresh:()=>{refreshes++;}});
 await watcher.check();assert.equal(rendered,'100');assert.equal(refreshes,0);
 locked=false;await watcher.check();await watcher.check();assert.equal(refreshes,1);assert.equal(rendered,'101');
 visible=false;await watcher.check();online=false;visible=true;await watcher.check();assert.equal(calls,3);
});
test('overlapping focus/timer checks share one request; disposed views cannot refresh',async()=>{
 let calls=0,refreshes=0,resolve!:(value:string)=>void;
 const watcher=createRevisionWatcher({state:()=>({visible:true,online:true,locked:false,rendered:'1'}),version:()=>{calls++;return new Promise<string>(r=>{resolve=r;});},accept:()=>{},refresh:()=>{refreshes++;}});
 const pending=watcher.check();await watcher.check();assert.equal(calls,1);watcher.stop();resolve('2');await pending;await watcher.check();assert.equal(refreshes,0);assert.equal(calls,1);
});
test('a failed connection does not reload the page and can recover on the next check',async()=>{
 let attempts=0,refreshes=0;
 const watcher=createRevisionWatcher({state:()=>({visible:true,online:true,locked:false,rendered:'1'}),version:async()=>{if(!attempts++)throw Error('offline');return '2';},accept:()=>{},refresh:()=>{refreshes++;}});
 await watcher.check();assert.equal(refreshes,0);await watcher.check();assert.equal(refreshes,1);
});

import {inventoryDestinationHref} from '../lib/inventory/view-navigation';
import {quickNavigationIndex,quickPages} from '../lib/admin-quick-navigation';
test('explicitly switching brand restores the destination product and search includes the third brand',()=>{
 const code='custom_'+'a'.repeat(32),dest='/admin/inventory/'+code;
 const pages=quickNavigationIndex([{code:'allmight',name:'オールマイト'},{code,name:"ЯyoGame'S"},{code:'../test',name:'other'}]);
 assert.deepEqual(quickPages('在庫',pages).map(p=>p.href),['/admin/inventory/allmight','/admin/inventory/tezukuru',dest]);
 assert.equal(quickPages('ryogames',pages)[0].href,dest);
 assert.equal(inventoryDestinationHref('/admin/inventory/allmight?product=one',dest+'?product=two',dest),dest+'?product=two');
 assert.equal(inventoryDestinationHref('/admin/inventory/allmight?product=one',null,dest),dest);
});
