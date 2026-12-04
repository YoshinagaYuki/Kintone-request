import {test} from 'node:test';
import assert from 'node:assert/strict';
import {unitPuzzlePreview,type PuzzleGroup} from '../lib/inventory/unit-puzzle';
import {prepareUnitPuzzle} from '../lib/inventory/unit-puzzle-server';
import {approvalCcRecipients,RENTAL_REQUIRED_CC} from '../lib/mail/rental-notification-policy';
const group=(key:string,number:number,start='2026-12-12',end='2026-12-13'):PuzzleGroup=>({key,group:key,itemId:'item',number,movable:true,entries:[{key,store:key,managementNo:'1204',kind:'request',status:'registered',start,end,from:'2026-12-10',to:'2026-12-15'}]});
test('moving 6 into an occupied 2 explains the blocker, and a direct swap resolves it',()=>{
 const groups=[group('a',6),group('b',2)];assert.deepEqual(unitPuzzlePreview(groups,[{key:'a',number:2}]).conflicts,[{a:'a',b:'b',number:2}]);
 assert.equal(unitPuzzlePreview(groups,[{key:'a',number:2},{key:'b',number:6}]).conflicts.length,0);
});
test('three-way puzzle can be committed only after every occupied destination is resolved',()=>{
 const groups=[group('a',6),group('b',2),group('c',3)];
 assert.equal(unitPuzzlePreview(groups,[{key:'a',number:2},{key:'b',number:3}]).conflicts.length,1);
 assert.equal(unitPuzzlePreview(groups,[{key:'a',number:2},{key:'b',number:3},{key:'c',number:6}]).conflicts.length,0);
});
test('tight transport-only overlaps are warnings; actual simultaneous use and maintenance remain blockers',()=>{
 const a=group('a',6,'2026-12-10','2026-12-11'),b=group('b',2,'2026-12-12','2026-12-13');
 const p=unitPuzzlePreview([a,b],[{key:'a',number:2}]);assert.equal(p.conflicts.length,0);assert.equal(p.warnings.length,1);
 b.entries[0].status='blocked';b.movable=false;assert.equal(unitPuzzlePreview([a,b],[{key:'a',number:2}]).conflicts.length,1);
 assert.throws(()=>unitPuzzlePreview([b],[{key:'b',number:1}]));
});
test('number reassignment preserves every date, invoice, parsed identity and all entries in the same physical group',()=>{
 const rs=[group('a',6),group('b',2)].map(g=>({itemId:'item',booking:{...g.entries[0],id:g.key,group:g.group,unitNumber:g.number,delivery:'2026-12-11',pickup:'2026-12-14',href:''}}));
 const model:any={items:[{id:'item',name:'あひるサンダー',total_count:6,reserve_count:0}],records:rs};const before=JSON.stringify(model);
 const p=prepareUnitPuzzle(model,'item',[{key:'a',number:2},{key:'b',number:6}]);
 assert.equal(JSON.stringify(model),before);assert.deepEqual(p.candidates.map(r=>[r.booking.unitNumber,r.booking.start,r.booking.end,r.booking.managementNo]),[[2,'2026-12-12','2026-12-13','1204'],[6,'2026-12-12','2026-12-13','1204']]);assert.equal(p.assignments[0].previous_number,6);
 assert.throws(()=>prepareUnitPuzzle(model,'item',[{key:'a',number:2}]));assert.throws(()=>prepareUnitPuzzle(model,'item',[{key:'a',number:7}]));
});
test('approval mail CC includes the exact confirmed master staff and the mandatory CC; never guesses external addresses',()=>{
 const staff=[{name:'担当者',email:'staff@example.com',is_active:true},{name:'別人',email:'other@example.com',is_active:true}];
 assert.deepEqual(approvalCcRecipients('担当者',false,staff),[RENTAL_REQUIRED_CC,'staff@example.com']);assert.deepEqual(approvalCcRecipients('外部企業 山田',true,staff),[RENTAL_REQUIRED_CC]);
 assert.throws(()=>approvalCcRecipients('未登録',false,staff));assert.throws(()=>approvalCcRecipients('担当者',false,[{name:'担当者',email:null}]));
 assert.deepEqual(approvalCcRecipients('担当者',false,[{name:'担当者',email:RENTAL_REQUIRED_CC}]),[RENTAL_REQUIRED_CC]);
});
import {layoutBoard,bookingOn} from '../lib/inventory/board';
test('a confirmed tight rotation stays in the actual numbered row and usage remains visible over another shipping buffer',()=>{
 const a:any={...group('a',1,'2026-12-10','2026-12-11').entries[0],id:'a',group:'a',unitNumber:1,rotationOverride:true,delivery:'2026-12-09',pickup:'2026-12-12',href:''};
 const b:any={...group('b',1,'2026-12-12','2026-12-13').entries[0],id:'b',group:'b',unitNumber:1,rotationOverride:true,delivery:'2026-12-11',pickup:'2026-12-14',href:''};
 const lanes=layoutBoard({id:'item',name:'機材',total_count:2,reserve_count:0},['2026-12-10','2026-12-11','2026-12-12','2026-12-13'],[a,b]);
 assert.equal(lanes.filter(l=>l.kind==='overflow').length,0);assert.equal(bookingOn(lanes[0],'2026-12-11')?.id,'a');assert.equal(bookingOn(lanes[0],'2026-12-12')?.id,'b');
 const overlapping={...b,start:'2026-12-11'};assert.equal(layoutBoard({id:'item',name:'機材',total_count:2,reserve_count:0},['2026-12-10','2026-12-11','2026-12-12'],[a,overlapping]).filter(l=>l.kind==='overflow').length,1);
});
