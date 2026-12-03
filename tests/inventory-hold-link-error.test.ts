import {test} from 'node:test';
import assert from 'node:assert/strict';
import {holdLinkError} from '../lib/inventory/matching';
test('hold-link failures identify product mismatch, cancellation, another request and registration in progress separately',()=>{
 assert.match(holdLinkError('selected quantity exceeds matching requested equipment'),/申請内容を修正/);
 assert.match(holdLinkError('hold already linked'),/別の申請/);
 assert.match(holdLinkError('hold unavailable'),/取り消された/);
 assert.match(holdLinkError('request is processing'),/登録処理中/);
 assert.doesNotMatch(holdLinkError('internal database secret'),/internal database secret/);
});
