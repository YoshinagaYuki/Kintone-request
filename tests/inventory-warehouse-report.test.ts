import {test} from 'node:test';
import assert from 'node:assert/strict';
import {warehouseReport} from '../lib/inventory/warehouse-report';
import {deliveryRows,type DeliveryRow} from '../lib/inventory/deliveries';
const row=(date:string,createdAt:string[]):DeliveryRow=>({key:date,managementNo:'1314',store:'店',date,staff:[],contents:[{name:'商品A\n名称',quantity:2}],prefectures:['大阪府'],createdAt});
test('warehouse report includes weekend and JST Monday additions, two lines per case',()=>{
 const r=warehouseReport([row('2026-12-20',['2026-12-13T15:00:00Z']),row('2026-12-14',['2026-12-13T14:59:59Z']),row('2026-12-21',[])],'2026-12-16');
 assert.equal(r.count,2);assert.equal(r.sunday,'2026-12-20');assert.match(r.text,/12\/20（日）/);assert.match(r.text,/※12月14日に追記/);assert.equal(r.text.split('\n\n').every(s=>s.split('\n').length===2),true);
 assert.equal(warehouseReport([row('2026-12-14',['2026-12-13T14:59:59Z'])],'2026-12-16',true).count,0);
});
test('unknown destination and number are explicit; quantities retained',()=>{
 const r=row('2027-01-03',[]);r.managementNo='';r.prefectures=[];r.unconfirmed=true;
 assert.match(warehouseReport([r],'2026-12-31').text,/未発行.*要確認.*未確定/);assert.match(warehouseReport([r],'2026-12-31').text,/商品A 名称×2/);
});
test('delivery aggregation carries all addition dates and destination, omits no-delivery and cancelled',()=>{
 const booking:any={id:'1',key:'request:1:0',kind:'request',managementNo:'1',store:'店',staff:'担当',status:'registered',delivery:'2026-12-15',holdCreatedAt:'2026-12-14T01:00:00Z',transport:{address:'大阪府大阪市'}};
 const rows=deliveryRows([{itemId:'a',booking},{itemId:'a',booking:{...booking,key:'request:1:1'}},{itemId:'a',booking:{...booking,key:'request:1:2',deliveryRequired:false}},{itemId:'a',booking:{...booking,key:'request:1:3',status:'cancelled'}}],[{id:'a',name:'商品'}]);
 assert.equal(rows.length,1);assert.equal(rows[0].contents[0].quantity,2);assert.deepEqual(rows[0].prefectures,['大阪府']);assert.equal(rows[0].createdAt?.length,1);
});

test('report prefers saved application destination over stale transport settings',()=>{
 const booking:any={id:'1',key:'request:1:0',kind:'request',managementNo:'1',store:'店',staff:'担当',status:'registered',delivery:'2026-12-15',deliveryAddress:'愛知県幸田町',transport:{address:''}};
 const rows=deliveryRows([{itemId:'a',booking}],[{id:'a',name:'商品'}]);assert.deepEqual(rows[0].prefectures,['愛知県']);
});

test('warehouse copy excludes only confirmed outbound numbers, retains pickup-only and unresolved cases',()=>{
 const date='2026-12-20';
 const rows=['100','101','102','103',''].map(managementNo=>({...row(date,[]),managementNo}));
 const delivery={found:true,number:'123456',carrier:'佐川',url:''};
 const filter={today:'2026-12-16',tracking:{
  '100':delivery,
  '101':{...delivery,number:'  ',pickup:{number:'123456'}},
  '102':{...delivery,ambiguous:true},
 }};
 const report=warehouseReport(rows,date,false,filter);
 assert.equal(report.count,4);
 assert.equal(report.excluded,1);
 assert.deepEqual(report.uncertain,['102']);
 assert.ok(report.text.startsWith('今週分のリストを送信いたします。\n※すでに配送の伝票番号が登録されている分は除いております。\n\n'));
 assert.doesNotMatch(report.text,/100|123456/);
 for(const n of ['101','102','103','未発行'])assert.ok(report.text.includes('管理番号：'+n));
 assert.equal(warehouseReport(rows,date).count,5);
 assert.equal(warehouseReport([rows[0]],date,false,filter).text,'');
});
test('warehouse additions and selected-week greeting respect Sunday and Japan time',()=>{
 const date='2026-12-20';
 const rows=[row(date,['2026-12-13T15:00:00Z']),{...row(date,[]),managementNo:'1320'}];
 const report=warehouseReport(rows,date,true,{today:'2026-12-21',tracking:{}});
 assert.equal(report.count,1);
 assert.match(report.text,/^12\/14〜12\/20分の追記リスト/);
 assert.match(report.text,/※12月14日に追記/);
 assert.doesNotMatch(report.text,/今週|1320/);
});
