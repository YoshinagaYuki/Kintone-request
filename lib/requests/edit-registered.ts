import 'server-only';
import {createHash} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {loadInventoryModel} from '../inventory/model';
import {registeredEditCandidates} from './registered-edit-model';
import {prepareInventoryKintoneChange} from '../inventory/kintone-change';
import {runInventoryChange} from '../inventory/change-runner';
import {slideConfirmationNumbers} from '../inventory/confirmation-conflicts';
import {assertScreenCapacity} from '../inventory/shared-screen';
import {editConflictSchedule} from '../inventory/edit-conflicts';
import {assertCopySourceEditable} from '../inventory/copy-guard';
import {revalidatePath} from 'next/cache';
export async function editRegisteredRequest(db:SupabaseClient,request:any,args:any,body:unknown){
 const hash=createHash('sha256').update(JSON.stringify({id:request.id,actor:args.p_actor,body})).digest('hex');
 const id=`${hash.slice(0,8)}-${hash.slice(8,12)}-${hash.slice(12,16)}-${hash.slice(16,20)}-${hash.slice(20,32)}`;
 const prior=await db.from('inventory_change_jobs').select('id,created_by,input_hash').eq('id',id).maybeSingle();
 if(prior.error)throw Error('保存状況を確認できません');
 if(prior.data){if(prior.data.created_by!==args.p_actor||prior.data.input_hash!==hash)throw Error('前の保存内容を確認してください');return finish();}
 if(request.updated_at!==args.p_expected_updated_at)throw Error('この申請は更新されています。最新内容を開いてから修正してください');
 if(request.processing_at)throw Error('前のkintone連携が完了してから修正してください');
 const parsed={...args.p_parsed_data,'担当者':args.p_company_staff_name_input};
 const model=await loadInventoryModel(db,'','all');
 const prepared=registeredEditCandidates(model,request,parsed,args.p_company_staff_name_input);
 const rentalChanged=prepared.previous.length!==prepared.records.length||prepared.records.some(r=>{const old=prepared.previous.find(p=>p.booking.key===r.booking.key);return !old||old.itemId!==r.itemId||['start','end','delivery','pickup'].some(k=>(old.booking as any)[k]!== (r.booking as any)[k]);});
 if(rentalChanged)for(const r of prepared.previous)await assertCopySourceEditable(db,r.booking.key!);
 const occupancyChanged=rentalChanged||prepared.records.some(r=>{const old=prepared.previous.find(p=>p.booking.key===r.booking.key);return !old||old.booking.from!==r.booking.from||old.booking.to!==r.booking.to;});
 let chosen=slideConfirmationNumbers(model,prepared.records,prepared.existing,{preserveUnassigned:!occupancyChanged});
 if(occupancyChanged)assertScreenCapacity(model,chosen.records,prepared.existing);
 let conflicts=editConflictSchedule(chosen.records,model.records,prepared.existing);
 if(conflicts.candidate.some(c=>conflicts.existing.some(e=>c.item_id===e.item_id&&c.unit_number===e.unit_number&&c.group_key!==e.group_key&&c.occupied_from<=e.occupied_to&&e.occupied_from<=c.occupied_to))){chosen=slideConfirmationNumbers(model,prepared.records,prepared.existing,{preserveUnassigned:!occupancyChanged,strict:true});conflicts=editConflictSchedule(chosen.records,model.records,prepared.existing);}
 const updates=await prepareInventoryKintoneChange(db,request,parsed);
 const values={applicant_name:args.p_applicant_name,applicant_phone:args.p_applicant_phone,applicant_email:args.p_applicant_email,company_staff_name_input:args.p_company_staff_name_input,customer_requests:args.p_customer_requests,is_structured:args.p_is_structured,...(args.p_set_sns?{sns_promotion_requested:args.p_sns_promotion_requested}:{}),...(args.p_set_rental?{rental_status:args.p_rental_status,requested_rental_plan_id:args.p_requested_rental_plan_id,approved_rental_plan_id:args.p_requested_rental_plan_id}:{} )};
 const saved=await db.rpc('save_registered_request_edit',{p_actor:args.p_actor,p_job:id,p_hash:hash,p_expected:model.version,p_request:request.id,p_updated:args.p_expected_updated_at,p_parsed:parsed,p_raw:args.p_raw_text,p_values:values,p_slots:chosen.records.map(r=>({key:r.booking.key,group:r.booking.group,item:r.itemId,number:r.booking.unitNumber??null,screen:r.booking.screenQuantity??0,clearSwitches:chosen.changes.some(c=>c.key===r.booking.key),from:r.booking.shippingBase?.from??r.booking.from,to:r.booking.shippingBase?.to??r.booking.to})),p_candidate:conflicts.candidate,p_existing:conflicts.existing,p_updates:updates});
 if(saved.error){
  console.error('[registered-request-edit] save failed',{requestId:request.id,code:saved.error.code,message:saved.error.message});
  const message=saved.error.message;
  throw Error(message.includes('inventory_conflict')?'別の予定と確保期間が重なっています':message.includes('inventory_stale')?'在庫が更新されています。入力は残っていますのでもう一度保存してください':message.includes('request_busy_or_changed')?'この申請は更新中、または他の操作で更新されています。入力内容を控えて最新の申請を開いてください':message.includes('コピー')?message:'保存できませんでした。入力内容は残っています。時間をおいてもう一度保存してください');
 }
 return finish();
 async function finish(){const sync=await runInventoryChange(db,id,args.p_actor);revalidatePath(`/admin/requests/${request.id}`);revalidatePath('/admin/inventory/allmight');revalidatePath('/admin/inventory/tezukuru');return{ok:sync.status==='succeeded',saved:true,job_id:id,sync,errors:sync.status==='succeeded'?undefined:['申請内容は保存済みですが、kintone連携が完了していません。下のボタンから同じ変更を再試行してください。',sync.error??'連携処理中です。']};}
}
