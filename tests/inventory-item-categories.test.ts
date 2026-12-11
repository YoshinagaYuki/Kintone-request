import {test} from 'node:test';import assert from 'node:assert/strict';
import {categoryName,categoryLabel} from '../lib/item-categories';
test('new business and brand names are valid without adding hardcoded category codes',()=>{assert.equal(categoryName(' 新ブランド '),'新ブランド');assert.equal(categoryName('ＮＥＷ　ＢＲＡＮＤ'),'NEW BRAND');assert.equal(categoryName('新しい  事業'),'新しい 事業');assert.equal(categoryLabel([{code:'custom_123',name:'新ブランド'}],'custom_123'),'新ブランド');assert.equal(categoryLabel([],'legacy'),'legacy');});
test('reject empty, oversized, invalid category names instead of silently creating unusable options',()=>{for(const value of ['',null,123,'   ','a'.repeat(61),'A\x00B'])assert.throws(()=>categoryName(value),/種別名/);});
