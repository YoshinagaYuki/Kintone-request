import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getMinimumOrderQuantity,parseMinimumOrderQuantity} from '../lib/system-settings';
const db=(value:string|null)=>({from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:value===null?null:{value}})})})})});
test('zero minimum remains zero when read instead of reverting to 100',async()=>{assert.equal(await getMinimumOrderQuantity(db('0')as any),0);assert.equal(await getMinimumOrderQuantity(db('25')as any),25);assert.equal(await getMinimumOrderQuantity(db(null)as any),0);});
test('settings accept zero and positive integers and reject truncated invalid numbers',()=>{for(const v of [0,'0',1,'99','100'])assert.equal(parseMinimumOrderQuantity(v),Number(v));for(const v of [-1,'-1',0.5,'1.5','100abc','',null,Infinity,'9007199254740992'])assert.equal(parseMinimumOrderQuantity(v),null);});
