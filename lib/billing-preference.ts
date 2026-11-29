import {addDays,validDate} from './inventory/gantt';
import {monthlyBills} from './inventory/monthly-billing';
export type BillingPart={month:string;start:string;end:string};
export const BILLING_PREFERENCE='請求分割希望';
export function crossesMonth(start:string,end:string){return validDate(start)&&validDate(end)&&start<=end&&start.slice(0,7)!==end.slice(0,7);}
export function defaultBillingParts(start:string,end:string):BillingPart[]{try{return monthlyBills(start,end).map(({month,start,end})=>({month,start,end}));}catch{return[];}}
export function removeBillingPart(rows:BillingPart[],index:number){if(rows.length<=2)return rows;const next=rows.map(r=>({...r}));if(index)next[index-1].end=next[index].end;else next[1].start=next[0].start;next.splice(index,1);return next;}
export function validateBillingPreference(value:unknown,start:string,end:string):BillingPart[]{
 if(!crossesMonth(start,end)||!Array.isArray(value)||value.length<2||value.length>24)throw Error('請求の分割は、月をまたぐ利用期間で2〜24行に指定してください。');
 const rows=value.map((r,i)=>{if(!r||typeof r!=='object'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)||!validDate(r.start)||!validDate(r.end)||r.start>r.end||r.start<start||r.end>end||r.month<start.slice(0,7)||r.month>end.slice(0,7))throw Error(`請求${i+1}行目の月・期間を確認してください。`);return{month:r.month,start:r.start,end:r.end};});
 if(rows[0].start!==start||rows.at(-1)!.end!==end||rows.some((r,i)=>i>0&&r.start!==addDays(rows[i-1].end,1)))throw Error('請求の期間は利用開始日から最終日まで、重複・空白なく指定してください。');
 if(new Set(rows.map(r=>r.month)).size!==rows.length)throw Error('同じ請求月は1行にまとめてください。');return rows;
}

export function readBillingPreference(value:unknown):BillingPart[]{try{const rows=typeof value==='string'?JSON.parse(value):value;return Array.isArray(rows)&&rows.length>=2&&rows.length<=24?rows.map(r=>({month:String(r.month??''),start:String(r.start??''),end:String(r.end??'')})):[];}catch{return[];}}
export function billingPreferenceData(rows:BillingPart[]){return rows.length?{_billing_request:JSON.stringify(rows),[BILLING_PREFERENCE]:rows.map((r,i)=>`${i+1}回目：${r.month.replace('-','年')}月分（${r.start}〜${r.end}）`).join('\n')}:{_billing_request:'',[BILLING_PREFERENCE]:''};}
