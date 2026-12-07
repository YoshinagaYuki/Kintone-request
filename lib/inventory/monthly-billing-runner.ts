import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {runInventoryChange} from './change-runner';
import {applyMonthlyRevenue} from '../kintone/monthly-revenue';
import {getRecord} from '../kintone/client';
/** One durable, leased step. Used by approval and the resume screen alike. */
export async function runMonthlyBillingStep(db:SupabaseClient,requestId:string,actor:string){
 const membership=await db.from('monthly_billing_members').select('group_id').eq('request_id',requestId).single();
 if(membership.error)throw Error('月別登録が見つかりません');
 const group=membership.data.group_id,token=crypto.randomUUID();
 const lease=await db.rpc('claim_monthly_billing_step',{p_actor:actor,p_group:group,p_token:token});
 if(lease.error||!lease.data)throw Error('ほかの画面で月別登録が進行中です。少し待って再開してください');
 try{
  const sync=await db.from('inventory_change_jobs').select('id,status').eq('id',group).maybeSingle();
  if(sync.error)throw Error('連携状態を確認できません');
  if(sync.data&&sync.data.status!=='succeeded'){const result=await runInventoryChange(db,group,actor);if(result.status!=='succeeded')throw Error(result.error||'元の申請の連携処理中です');}
  const pending=await db.from('monthly_billing_members').select('request_id,position,sales').eq('group_id',group).is('applied_at',null).order('position').limit(1).maybeSingle();
  if(pending.error)throw Error('次の登録月を取得できません');
  if(!pending.data)return {ok:true,complete:true};
  const member=pending.data;
  if(member.position>0){const approve=await db.rpc('approve_monthly_billing_member',{p_actor:actor,p_request:member.request_id});if(approve.error)throw Error('先に最初の月の本登録を完了してください');}
  const r=await db.from('requests').select('status,deleted_at,kintone_record_id,form_types(kintone_app_id)').eq('id',member.request_id).single();
  if(r.error||r.data.deleted_at)throw Error('月別申請の最新状態を確認してください');
  if(r.data.status!=='registered'){
   if(member.position===0)throw Error('最初の月の申請を承認して本登録してください');
   const {registerRequestToKintone}=await import('../kintone/register-request');
   const result=await registerRequestToKintone(db,member.request_id,actor,{suppressNotifications:true,skipMonthlyCompletion:true});
   if(!result.ok)throw Error(result.error);
  }
  const saved=await db.from('requests').select('kintone_record_id,form_types(kintone_app_id)').eq('id',member.request_id).single();
  if(saved.error||!saved.data.kintone_record_id)throw Error('管理番号を確認できません');
  const app=(saved.data.form_types as any).kintone_app_id;
  const current=await getRecord(app,saved.data.kintone_record_id);
  const sales=member.sales===null?String(current.record[app===49?'数値_31':'計算']?.value??''):String(member.sales);
  if(!/^\d{1,9}$/.test(sales))throw Error('月別の通常料金を確認できません。売上を指定してください');
  const revenue=await applyMonthlyRevenue(app,saved.data.kintone_record_id,sales);
  const history=await db.from('request_histories').insert({request_id:member.request_id,action:'edited',actor,detail:{source:'monthly_sales',...revenue}});
  if(history.error)throw Error('売上の履歴を保存できません');
  const done=await db.from('monthly_billing_members').update({sales:Number(sales),applied_at:new Date().toISOString()}).eq('request_id',member.request_id).eq('group_id',group);
  if(done.error)throw Error('売上の反映状態を保存できません');
  return {ok:true,requestId:member.request_id,complete:false};
 }finally{await db.from('monthly_billing_groups').update({lease_token:null,lease_at:null}).eq('id',group).eq('lease_token',token);}
}
