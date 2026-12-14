import {NextRequest,NextResponse} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
import {createAdminClient} from '@/lib/supabase/admin';
import {loadInventoryModel} from '@/lib/inventory/model';
import {localBoardRecords} from '@/lib/inventory/local-board';
import {loadLocalBookings,loadLocalJobs} from '@/lib/inventory/local-data-server';
import {holdWorkflow,holdWorkflowKeys} from '@/lib/inventory/hold-workflow';
import {isCustomCategory} from '@/lib/inventory/custom-category';
import {assertCopySourceEditable} from '@/lib/inventory/copy-guard';
import {validDate} from '@/lib/inventory/gantt';
import {withInventorySheetPush} from '@/lib/inventory/sheet-push';
export const POST=withInventorySheetPush(async(req:NextRequest)=>{
 const a=await inventoryAccess();if('error'in a)return NextResponse.json({error:a.error},{status:a.status});
 try{
  const body=await req.json();if(typeof body.key!=='string'||!Number.isSafeInteger(body.version)||!['deadline','checking','open','release'].includes(body.action)||body.action==='deadline'&&!validDate(body.date))throw Error('期限と操作内容を確認してください');
  const db=createAdminClient();let records,items,version;
  if(body.key.startsWith('local:')){
   if(!isCustomCategory(body.category))throw Error('事業を確認してください');
   const [bookings,catalog,clock]=await Promise.all([loadLocalBookings(a.db,body.category),a.db.from('item_name_master').select('id,name,category').eq('category',body.category),a.db.from('inventory_change_clock').select('version').eq('id',1).single()]);
   if(catalog.error||clock.error)throw Error('仮押さえ情報を確認できません');records=localBoardRecords(bookings,[],await loadLocalJobs(a.db,bookings.map(b=>b.id)));items=catalog.data;version=Number(clock.data.version);
  }else{const model=await loadInventoryModel(a.db,'','all',{calendar:true});records=model.records;items=model.items;version=model.version;}
  if(version!==body.version)return NextResponse.json({error:'他の変更が保存されています。画面を更新して再度お試しください。入力内容は保持しています。'},{status:409});
  const selected=records.find(r=>r.booking.key===body.key);if(!selected)throw Error('有効な仮押さえが見つかりません');
  const linked=records.filter(r=>!r.deleted&&(r.booking.key===body.key||!!selected.booking.bundleKey&&r.booking.bundleKey===selected.booking.bundleKey));
  if(linked.some(r=>r.booking.status!=='hold'||!!r.booking.managementNo||r.booking.holdPhase==='shipping_entered'))throw Error('本登録済みの案件は仮押さえの操作ができません。案件の編集・キャンセルをご利用ください');
  const categories=[...new Set(linked.map(r=>items.find(i=>i.id===r.itemId)?.category))];if(categories.length!==1||!categories[0])throw Error('担当事業を確認してください');
  const category=categories[0],keys=holdWorkflowKeys(linked);
  if(body.action==='release')for(const key of keys)if(!key.startsWith('local:'))await assertCopySourceEditable(db,key);
  const saved=await db.rpc('manage_inventory_hold_deadline',{p_actor:a.admin.auth_user_id,p_expected:version,p_case:selected.booking.bundleKey??body.key,p_category:category,p_keys:keys,p_action:body.action,p_date:body.action==='deadline'?body.date:null,p_phase:holdWorkflow(linked.map(r=>r.booking)).phase});
  if(saved.error)throw Error(saved.error.message.includes('inventory_stale')?'予定が更新されています。画面を更新してください':saved.error.message.includes('permission')?'この事業を操作する権限がありません':'保存できませんでした。期限は本日以降を指定し、本登録・コピー先・連携処理の状態を確認してください');
  return NextResponse.json({ok:true});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'保存できませんでした'},{status:400});}
});
