import {assertCopySourceEditable} from './copy-guard';
import 'server-only';
import {createHash} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {validateMonthlyBills,monthlyParsed} from './monthly-billing';
import {loadInventoryModel,type InventoryRecord} from './model';
import {registeredEditCandidates} from '../requests/registered-edit-model';
import {slideConfirmationNumbers} from './confirmation-conflicts';
import {assertScreenCapacity} from './shared-screen';
import {slotSchedule,validateNumber} from './operations';
import {editConflictSchedule} from './edit-conflicts';
import {withShippingRecord} from './shipping-record';
import {rewriteInventoryFmt} from './request-change';
import {prepareInventoryKintoneChange} from './kintone-change';
export async function prepareMonthlyBilling(db:SupabaseClient,request:any,actor:string,rowsInput:unknown,groupId:string,expected:string){
 const rows=validateMonthlyBills(rowsInput);if(!/^[0-9a-f-]{36}$/i.test(groupId))throw Error('画面を開き直してください');
 const hash=createHash('sha256').update(JSON.stringify({id:request.id,actor,rows,expected})).digest('hex');
 const prior=await db.from('monthly_billing_groups').select('id,input_hash,created_by').eq('root_request_id',request.id).maybeSingle();if(prior.error)throw Error('月別登録の設定を確認できません');if(prior.data){if(prior.data.input_hash!==hash||prior.data.created_by!==actor)throw Error('この申請は月別登録済みです。各月の申請を確認してください');return prior.data.id;}
 if(!['registered','pending'].includes(request.status)||request.processing_at||request.deleted_at||request.updated_at!==expected)throw Error('申請の最新内容と連携状態を確認してから、画面を開き直してください');
 if(request.inventory_parent_request_id||request.parsed_data?._inventory_copy||request.parsed_data?._monthly_root)throw Error('延長・分割済みの申請は重ねて分割できません');
 const chain=await db.from('inventory_copy_requests').select('id').or(`child_request_id.eq.${request.id},parent_key.eq.request:${request.id}`).neq('state','cancelled').limit(1);if(chain.error||chain.data?.length)throw Error('すでに延長先のある申請は分割できません');
 const model=await loadInventoryModel(db,'','all');const first=rows[0],last=rows[rows.length-1];const base={...request.parsed_data,...request.approved_contents};
 if(base._internal_rental_fee!=null&&rows.some(r=>r.sales===''))throw Error('機器代を指定した請求分割では、各請求行の売上を入力してください。全体金額を各月に重複計上しないためです');
 const full={...base,'利用開始日':first.start,'利用最終日':last.end,_inventory_usage_start:first.start,_inventory_usage_end:last.end,'配送日付':first.delivery,'集荷日付':last.pickup,_inventory_delivery_required:!!first.delivery,_inventory_pickup_required:!!last.pickup};
 const prepared=registeredEditCandidates(model,request,full,request.approved_staff_name||request.company_staff_name_input||'');
 for(const r of prepared.previous)await assertCopySourceEditable(db,r.booking.key!);
 const edges=await db.from('inventory_extensions').select('child_request_id').eq('parent_request_id',request.id).neq('state','cancelled').limit(1);if(edges.error||edges.data?.length)throw Error('すでに延長先がある申請は分割できません');
 const chosen=slideConfirmationNumbers(model,prepared.records,prepared.existing).records;assertScreenCapacity(model,chosen,prepared.existing);
 const monthly=rows.map((row,index)=>{const hex=createHash('sha256').update(`${groupId}:${index}`).digest('hex'),id=index?`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20,32)}`:request.id;
  const parsed=monthlyParsed(base,row,request.id,index);const data=Object.fromEntries(Object.entries(parsed).filter(([key])=>!key.startsWith('_')));
  const records:InventoryRecord[]=chosen.map((r,slot)=>withShippingRecord({itemId:r.itemId,booking:{...r.booking,key:`request:${id}:${slot}`,id,group:`${request.id}:${slot}`,start:row.start,end:row.end,delivery:row.delivery,pickup:row.pickup,deliveryRequired:!!row.delivery,pickupRequired:!!row.pickup,from:row.delivery||row.start,to:row.pickup||row.end,shippingBase:{from:index===0?r.booking.shippingBase?.from??r.booking.from:row.start,to:index===rows.length-1?r.booking.shippingBase?.to??r.booking.to:row.end},extension:index>0,unitSwitches:undefined,sourceUnitSwitches:undefined}},model.items.find(i=>i.id===r.itemId)!.name,model.warehouseClosures));
  return{id,index,month:row.month,sales:row.sales===''?null:row.sales,parsed,raw:rewriteInventoryFmt(request.raw_text??'',data),records,slots:records.map((r,slot)=>({slot,item:r.itemId,number:r.booking.unitNumber??null,screen:r.booking.screenQuantity??0,from:r.booking.shippingBase?.from??r.booking.from,to:r.booking.shippingBase?.to??r.booking.to}))};});
 const candidates=monthly.flatMap(m=>m.records);for(const r of candidates)validateNumber(model,r,r.booking.unitNumber??null);assertScreenCapacity(model,candidates,prepared.existing);
 const conflict=editConflictSchedule(candidates,model.records,prepared.existing);const updates=request.status==='registered'?await prepareInventoryKintoneChange(db,request,monthly[0].parsed):[];
 const saved=await db.rpc('create_monthly_billing',{p_actor:actor,p_group:groupId,p_hash:hash,p_request:request.id,p_updated:expected,p_expected:model.version,p_rows:monthly.map(({records,...rest})=>rest),p_candidate:conflict.candidate,p_existing:conflict.existing,p_updates:updates});
 if(saved.error)throw Error(saved.error.message.includes('inventory_conflict')?'月別の確保期間が別の予定と重なっています':saved.error.message.includes('inventory_stale')?'在庫が更新されています。入力を残したまま再度保存してください':'月別登録を保存できませんでした。申請の状態・権限を確認してください');return groupId;
}
