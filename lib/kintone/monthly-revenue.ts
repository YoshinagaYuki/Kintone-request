import 'server-only';
import {getRecord,updateRecord} from './client';
import type {KintoneRecord} from './mapper';
import {monthlyAdjustment} from '../inventory/monthly-revenue';
/** App10's calculated tax-exclusive total and App49's current final-sales field. */
export async function applyMonthlyRevenue(app:number,id:string,target:string){
 if(![10,49].includes(app)||!/^\d{1,9}$/.test(target))throw Error('月別売上の設定を確認してください');
 const current=await getRecord(app,id),field=app===49?'数値_31':'計算';if(current.record[field]===undefined||app===10&&current.record['調整額']===undefined)throw Error('kintoneの売上項目を確認できません');
 const before=String(current.record[field].value??'');if(before!==''&&Number(before)===Number(target))return {field,before,after:target};
 const patch:KintoneRecord=app===49?{'数値_31':{value:target}}:{'調整額':{value:monthlyAdjustment(current.record[field].value,current.record['調整額'].value,target)}};
 await updateRecord(app,id,patch,current.revision);
 const verified=await getRecord(app,id);if(Number(verified.record[field]?.value)!==Number(target))throw Error('月別売上がkintoneの登録額と一致しません。連携状態を確認してください');return {field,before,after:target};
}
