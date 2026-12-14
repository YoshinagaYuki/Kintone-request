import {NextRequest,NextResponse} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
import {createAdminClient} from '@/lib/supabase/admin';
import {loadInventoryModel} from '@/lib/inventory/model';
import {cancellationTargets,executeCancellation,type CancellationTarget} from '@/lib/inventory/case-cancellation';
import {getRecord,findRecords,deleteRecordsAtomic,KintoneApiError} from '@/lib/kintone/client';
import {withInventorySheetPush} from '@/lib/inventory/sheet-push';
export const maxDuration=120;
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function grants(db:ReturnType<typeof createAdminClient>,id:string){const [forms,categories]=await Promise.all([db.from('admin_user_businesses').select('form_type_id').eq('admin_user_id',id),db.from('admin_user_categories').select('category').eq('admin_user_id',id)]);if(forms.error||categories.error)throw Error('担当事業を確認できません');return {forms:forms.data.map(r=>r.form_type_id),categories:categories.data.map(r=>r.category)};}
const readable=(job:any,g:{forms:string[];categories:string[]})=>job.source_kind==='request'?g.forms.includes(job.form_type_id):g.categories.includes(job.category);
export async function GET(){const a=await inventoryAccess();if('error'in a)return json({error:a.error},a.status);try{const db=createAdminClient(),g=await grants(db,a.admin.id),r=await db.from('inventory_case_cancellations').select('source_key,source_kind,form_type_id,category,management_no,store_name,error').eq('status','pending').order('created_at');if(r.error)throw r.error;return json({jobs:r.data.filter(j=>readable(j,g)).map(j=>({key:j.source_key,number:j.management_no,store:j.store_name,error:j.error}))});}catch{return json({error:'キャンセルの処理状況を取得できません'},503);}}
export const POST=withInventorySheetPush(async(req:NextRequest)=>{
 const a=await inventoryAccess();if('error'in a)return json({error:a.error},a.status);
 let key='';
 try{
  const body=await req.json();key=body.key;
  if(typeof key!=='string'||key.length>200||body.confirm!==true)throw Error('キャンセルする案件を確認してください');
  const db=createAdminClient(),g=await grants(db,a.admin.id);
  const prior=await db.from('inventory_case_cancellations').select('*').eq('source_key',key).maybeSingle();if(prior.error)throw prior.error;
  let job=prior.data;
  if(job){if(!readable(job,g))return json({error:'担当事業の案件のみキャンセルできます'},403);}
  else{
   if(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>500)throw Error('キャンセル理由を500文字以内で入力してください');
   let kind:'request'|'local',id:string,expected:string,number='',formId:string|null=null,source:{app:number;id:string}|undefined;
   if(key.startsWith('local:')){
    kind='local';id=key.split(':')[1];const r=await db.from('inventory_local_bookings').select('*,item_name_master!inner(category)').eq('id',id).single();if(r.error||!r.data||r.data.cancelled_at)throw Error('予定が見つかりません');if(!g.categories.includes(r.data.item_name_master.category))return json({error:'担当事業の案件のみキャンセルできます'},403);if(r.data.revision!==body.revision)throw Error('予定が更新されています。開き直してください');expected=String(r.data.revision);
    const j=await db.from('inventory_local_shipping_jobs').select('management_no,shipping_record_id').eq('booking_id',id).maybeSingle();if(j.error)throw j.error;number=j.data?.management_no??'';
   }else{
    const model=await loadInventoryModel(a.db,'','all',{calendar:true});if(model.version!==body.version)throw Error('予定が更新されています。画面を更新して開き直してください');
    const selected=model.records.find(r=>r.booking.key===key);if(!selected)throw Error('予定が見つかりません');
    let requestId=selected.booking.kind==='request'?selected.booking.id:selected.booking.awaitingRequestId;
    if(!requestId&&selected.booking.managementNo){const r=await db.from('requests').select('id').eq('management_no',selected.booking.managementNo).is('deleted_at',null);if(r.error||r.data.length!==1)throw Error('元の申請を一意に確認できません。申請との紐付けを確認してください');requestId=r.data[0].id;}
    if(!requestId)throw Error('管理番号未発行の仮押さえは「仮押さえをキャンセル」から取り消してください');
    kind='request';id=requestId;const r=await db.from('requests').select('*,form_types(kintone_app_id)').eq('id',id).single();if(r.error||!r.data||r.data.deleted_at)throw Error('申請が見つかりません');formId=r.data.form_type_id;if(!g.forms.includes(formId!))return json({error:'担当事業の申請のみキャンセルできます'},403);expected=r.data.updated_at;number=r.data.management_no??'';if(r.data.kintone_record_id)source={app:r.data.form_types.kintone_app_id,id:r.data.kintone_record_id};
   }
   let targets:CancellationTarget[]=[];
   if(number){if(!/^\d{1,20}$/.test(number))throw Error('管理番号を確認してください');const records:{app:number;record:Awaited<ReturnType<typeof getRecord>>['record']}[]=[];
    for(const app of [...new Set([...(source?[source.app]:[]),11])]){const found=await findRecords(app,`管理番号 = "${number}" limit 2`);if(found.length>1)throw Error('同じ管理番号のレコードが複数あります。削除を止めました');for(const record of found)records.push({app,record});}
    // Missing records are allowed for retry/reconciliation; any mismatched identity is refused.
    if(source){try{const current=await getRecord(source.app,source.id);if(!records.some(r=>r.app===source!.app&&String(r.record.$id?.value)===source!.id))records.push({app:source.app,record:current.record});}catch(e){if(!(e instanceof KintoneApiError&&e.code==='GAIA_RE01'))throw e;}}
    targets=cancellationTargets(number,source,records,kind==='local'?id:undefined);
   }else if(source)throw Error('管理番号が未設定の連携済み申請です。管理番号を確認してください');
   const saved=await db.rpc('begin_inventory_case_cancellation',{p_actor:a.admin.auth_user_id,p_key:key,p_kind:kind,p_id:id,p_expected:expected,p_reason:body.reason.trim(),p_targets:targets});
   if(saved.error)throw Error('キャンセルできませんでした。連携中、または延長・コピー先がある場合は先にその案件を確認してください。元の申請は保持されています');job=saved.data;
  }
  if(job.status==='succeeded')return json({ok:true});
  try{await executeCancellation(job.targets,{read:async(app,id)=>{try{return await getRecord(app,id);}catch(e){if(e instanceof KintoneApiError&&e.code==='GAIA_RE01')return null;throw e;}},remove:deleteRecordsAtomic});}
  catch{await db.from('inventory_case_cancellations').update({error:'レンタル管理の取消済み。kintone削除が未完了です。「kintone削除を再試行」を押してください。変更や権限の問題がある場合は管理者に確認してください。'}).eq('source_key',key).eq('status','pending');return json({error:'在庫は解放しましたが、kintoneの削除を完了できませんでした。画面を閉じても取消記録は保持されます。再試行してください。',pending:true},502);}
  const done=await db.from('inventory_case_cancellations').update({status:'succeeded',error:null,completed_at:new Date().toISOString()}).eq('source_key',key).select('source_key');if(done.error||!done.data?.length)throw Error('削除結果の記録を確認できません。再試行してください');return json({ok:true});
 }catch(e){return json({error:e instanceof Error?e.message:'キャンセルできませんでした'},409);}
});
