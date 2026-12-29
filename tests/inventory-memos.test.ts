import{test}from'node:test';import assert from'node:assert/strict';import{inventoryMemo,bookingMemoSearch,searchBookingMemos,withBookingMemos}from'../lib/inventory/memos';import type{InventoryRecord}from'../lib/inventory/model';
const record=(key:string,status='hold',itemId='a'):InventoryRecord=>({itemId,booking:{key,id:key.split(':')[1],kind:key.startsWith('request:')?'request':'hold',group:key,staff:'担当者',store:'店舗',managementNo:status==='registered'?'1234':'',status,start:'2026-12-01',end:'2026-12-02',from:'2026-11-30',to:'2026-12-03',delivery:'2026-11-30',pickup:'2026-12-03',href:''}});
test('memo accepts multiline plain text, clearing, and enforces its limit',()=>{assert.equal(inventoryMemo(' 件名\nメール本文 '),'件名\nメール本文');assert.equal(inventoryMemo(''),'');assert.throws(()=>inventoryMemo('a'.repeat(2001)));assert.throws(()=>inventoryMemo({text:'x'}));});
test('hold and registered memos survive loading and transfer on confirmation, with explicit clearing respected',()=>{const holds=[record('hold:h:0'),record('request:r:0','registered','b')];const edits=[{booking_key:'hold:h:0',patch:{memo:'11/20 メール 延長相談'},deleted:false}];const loaded=withBookingMemos(holds,edits,[{source_key:'hold:h:0',request_id:'r'}]);assert.equal(loaded[0].booking.memo,'11/20 メール 延長相談');assert.equal(loaded[1].booking.memo,loaded[0].booking.memo);assert.equal(withBookingMemos(holds,[...edits,{booking_key:'request:r:0',patch:{memo:''},deleted:false}],[{source_key:'hold:h:0',request_id:'r'}])[1].booking.memo,'');assert.equal(holds[0].booking.memo,undefined);});
test('search covers holds and registered across products, normalizes text, excludes deleted and blocks',()=>{const rows=[record('hold:h:0'),record('request:r:0','registered','b')].map(r=>({...r,booking:{...r.booking,memo:'Ｍａｉｌ 件名 延長相談'}}));const names=new Map([['a','商品A'],['b','レンタルB']]);assert.equal(searchBookingMemos(rows,'mail 延長',names).length,2);assert.equal(searchBookingMemos(rows,'1234',names).length,1);assert.equal(searchBookingMemos(rows,'レンタルB',names).length,1);assert.equal(searchBookingMemos(rows.map(r=>({...r,deleted:true})),'mail',names).length,0);assert.equal(searchBookingMemos(rows,'',names).length,0);});

test("memo index normalizes each booking once across incremental and multi-word queries",()=>{
 const rows=[record("hold:h:0"),record("request:r:0","registered","b")];
 let reads=0;
 const names=new Map([["a","テスト機"],["b","レンタルB"]]);
 const get=names.get.bind(names);
 names.get=(id:string)=>{reads++;return get(id);};
 const search=bookingMemoSearch(rows,names);
 assert.deepEqual(search(""),[]);
 assert.equal(reads,0);
 assert.equal(search("店舗").length,2);
 assert.equal(search("１２３４ レンタル").length,1);
 assert.equal(search("レンタルＢ 店舗 1234")[0].booking.key,"request:r:0");
 assert.equal(reads,2);
});
