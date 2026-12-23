import {parseApplicantRecipients,parseEmailRecipients} from '../email-recipients';
import {validDate} from './gantt';
import type {LocalBooking} from './custom-category';
export type LocalDetails={slip_to:string;slip_cc:string;company:string;applicant_name:string;applicant_email:string;applicant_cc?:string;applicant_phone:string;delivery_address:string;delivery_postal:string;delivery_recipient:string;delivery_phone:string;pickup_address:string;pickup_postal:string;pickup_recipient:string;pickup_phone:string;emergency_name:string;emergency_phone:string;delivery_arrangement:'normal'|'charter';pickup_arrangement:'normal'|'charter';delivery_time:string;pickup_time:string};
export const emptyLocalDetails:LocalDetails={slip_to:'',slip_cc:'',company:'',applicant_name:'',applicant_email:'',applicant_cc:'',applicant_phone:'',delivery_address:'',delivery_postal:'',delivery_recipient:'',delivery_phone:'',pickup_address:'',pickup_postal:'',pickup_recipient:'',pickup_phone:'',emergency_name:'',emergency_phone:'',delivery_arrangement:'normal',pickup_arrangement:'normal',delivery_time:'',pickup_time:''};
export function localDetailsInput(value:unknown,required=false):LocalDetails{
 if(value!=null&&(typeof value!=='object'||Array.isArray(value)))throw Error('配送情報を確認してください');
 const input=(value??{}) as Record<string,unknown>,result={...emptyLocalDetails};
 for(const key of Object.keys(result) as (keyof LocalDetails)[]){
  const value=input[key];if(value===undefined)continue;
  const raw=(key==='applicant_email'||key==='applicant_cc')&&typeof value==='string'?value.replace(/[\r\n]+/g,','):value;
  if(typeof raw!=='string'||raw.length>(key==="applicant_email"||key==="applicant_cc"?6000:500)||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(raw))throw Error('連絡先・住所の入力内容を確認してください');
  (result as Record<string,string>)[key]=raw.trim();
 }
 for(const kind of ['delivery','pickup'] as const){
  if(!['normal','charter'].includes(result[`${kind}_arrangement`]))throw Error('配送・集荷の手配方法を確認してください');
  if(result[`${kind}_time`]&&!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(result[`${kind}_time`]))throw Error('時刻を確認してください');
 }
 if(result.applicant_email||result.applicant_cc){
  const recipients=parseApplicantRecipients(result.applicant_email,result.applicant_cc);
  if(!recipients.ok)throw Error(recipients.error);
  result.applicant_email=recipients.emails.join(',');
  result.applicant_cc=recipients.cc;
 }
 for(const key of ['slip_to','slip_cc']as const){if(result[key]){const emails=parseEmailRecipients(result[key]);if(!emails.ok)throw Error('メールアドレスを確認してください');result[key]=emails.emails.join(',');}}
 if(required&&(!result.company||!result.applicant_name||!result.applicant_email||!result.applicant_phone))throw Error('会社名・氏名・メール・電話番号を入力してください');
 return result;
}
export function localMoneyInput(body:Record<string,unknown>,status:string){
 const amount=(v:unknown,nullable=false)=>{if((v===null||v===undefined||v==='')&&nullable)return null;if(!Number.isInteger(v)||Number(v)<0||Number(v)>1000000000)throw Error('金額は0〜1,000,000,000円の整数で入力してください');return Number(v);};
 const rental_amount=amount(body.rental_amount,true),delivery_fee=amount(body.delivery_fee??0)!;
 const billing_month=body.billing_month==null||body.billing_month===''?null:String(body.billing_month);
 if(billing_month&&!/^20\d{2}-(0[1-9]|1[0-2])$/.test(billing_month))throw Error('請求対象月を選択してください');
 if(status==='registered'&&(rental_amount===null||!billing_month))throw Error('本登録には利用金額と請求対象月が必要です');
 const invoice_state=String(body.invoice_state??'not_issued'),paid_date=body.paid_date||null;if(!['not_issued','invoiced','paid'].includes(invoice_state))throw Error('請求・入金状況を確認してください');if(paid_date&&(!validDate(paid_date)||paid_date<'2000-01-01'||paid_date>'2100-12-31'))throw Error('入金日を確認してください');if(invoice_state==='paid'&&!paid_date)throw Error('入金済みにする場合は入金日を入力してください');
 return {rental_amount,delivery_fee,billing_month,invoice_state:invoice_state as 'not_issued'|'invoiced'|'paid',paid_date:paid_date as string|null};
}
export function localRevenue(bookings:LocalBooking[],month:string){
 const rows=bookings.filter(b=>b.booking_status==='registered'&&!b.cancelled_at&&b.billing_month===month);
 return{rental:rows.reduce((n,b)=>n+(b.rental_amount??0),0),delivery:rows.reduce((n,b)=>n+(b.delivery_fee??0),0),count:rows.length};
}

export function sameLocalPayload(a:unknown,b:unknown):boolean{const normalize=(v:unknown):unknown=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,normalize(v)])):v;return JSON.stringify(normalize(a))===JSON.stringify(normalize(b));}
