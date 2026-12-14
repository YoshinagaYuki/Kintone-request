import {NextResponse} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
import {isCustomCategory,localBookingInput,type LocalBooking} from '@/lib/inventory/custom-category';
import {adaptLocalSharedForm} from '@/lib/inventory/local-shared-form';
import {bookingLines} from '@/lib/inventory/local-equipment';
import {allocateLocalLines} from '@/lib/inventory/local-allocation';
import {loadLocalBookings} from '@/lib/inventory/local-data-server';
import {sameLocalPayload} from '@/lib/inventory/local-business';
import {syncLocalShipping} from '@/lib/inventory/local-shipping-server';
import {sendLocalApplicationMail} from '@/lib/inventory/local-mail-server';
export async function POST(req:Request){
 const a=await inventoryAccess();if('error' in a)return NextResponse.json({error:a.error},{status:a.status});
 try{
  const body=await req.json(),clock=await a.db.from('inventory_change_clock').select('version').eq('id',1).single();if(clock.error)throw Error('在庫を確認できません');
  let base:LocalBooking|undefined;
  const before=await a.db.from('inventory_local_bookings').select('*').eq('id',body.id).maybeSingle();if(before.error)throw Error('予定を確認できません');base=before.data??undefined;
  if(!base&&body.shared_payload&&body.source_application_id){
   const app=await a.db.from('inventory_local_applications').select('id,payload').eq('id',body.source_application_id).eq('status','pending').single();
   if(!app.data||app.data.id!==body.id)throw Error('未承認の申請を取得できません');
   base={...app.data.payload,id:body.id,revision:0,source_application_id:app.data.id};
  }
  let adapted=body;
  const rootId=base?.item_id??body.item_id;
  const root=await a.db.from('item_name_master').select('category,is_active').eq('id',rootId).single();
  if(!root.data||!isCustomCategory(root.data.category)||!root.data.is_active&&!base?.revision)throw Error('有効な事業の商品を選択してください');
  const category=root.data.category;
  const [catalog,staff,stocks,plans,existing]=await Promise.all([
   a.db.from('item_name_master').select('id,name,is_active,unit_number_start').eq('category',category),
   a.db.from('staff_members').select('id,name').eq('is_active',true),
   a.db.from('inventory_stock').select('*'),a.db.from('inventory_stock_schedule').select('*'),loadLocalBookings(a.db,category)
  ]);if(catalog.error||staff.error||stocks.error||plans.error)throw Error('在庫情報を取得できません');
  if(body.shared_payload){if(!base)throw Error('保存済みの申請を取得できません');adapted={...adaptLocalSharedForm(body.shared_payload,catalog.data??[],staff.data??[],base),id:body.id,revision:body.revision,booking_status:body.booking_status??base.booking_status};}
  const b=localBookingInput(adapted),lines=bookingLines(b);
  if(lines.some(l=>!catalog.data?.some(i=>i.id===l.item_id&&(i.is_active||bookingLines(base??b).some(old=>old.item_id===i.id)&&!!base?.revision))))throw Error('有効な貸出商品を選択してください');
  if(base?.revision&&body.revision!==base.revision)throw Error('別の画面で変更されています。画面を更新してください');
  // A note or monetary edit must not change physical assignments. All allocations use the same clock-guarded transaction.
  const physicalChanged=!base||!base.revision||!sameLocalPayload(bookingLines(base),lines)||['start_date','end_date','delivery_date','pickup_date','occupied_from','occupied_to'].some(k=>!sameLocalPayload((base as any)[k],(b as any)[k]));
  if(physicalChanged||lines.some(l=>l.numbers.some(n=>n!==null))){
   const items=(catalog.data??[]).map(i=>({...i,...stocks.data?.find(s=>s.item_id===i.id),schedule:plans.data?.filter(s=>s.item_id===i.id)}));
   b.equipment_lines=allocateLocalLines(lines,lines.map(l=>({numbers:l.numbers.map(n=>n??'unassigned')})),items,existing.filter(row=>row.id!==b.id),b.occupied_from??b.delivery_date??b.start_date,b.occupied_to??b.pickup_date??b.end_date);
   b.unit_numbers=b.equipment_lines.length===1?b.equipment_lines[0].numbers:[];
  }
  const {revision,...fields}=b;
  const saved=await a.db.rpc('save_local_shared_booking',{p_data:fields,p_revision:revision,p_expected:clock.data.version});
  if(saved.error){
   if(revision===0){const prior=await a.db.from('inventory_local_bookings').select('*').eq('id',b.id).single();if(prior.data&&!prior.data.cancelled_at&&prior.data.created_by===a.admin.auth_user_id&&Object.entries(fields).every(([k,v])=>sameLocalPayload(prior.data[k],v)))return finish(b.id);}
   return NextResponse.json({error:'在庫・予定が更新されています。画面を更新して再度確認してください'},{status:409});
  }
  return finish(b.id);
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'保存できませんでした'},{status:400});}
}
export async function DELETE(req:Request){
 const a=await inventoryAccess();if('error' in a)return NextResponse.json({error:a.error},{status:a.status});
 let b;try{b=await req.json();if(typeof b.id!=='string'||!Number.isInteger(b.revision)||b.revision<1)throw Error();}catch{return NextResponse.json({error:'予定を選び直してください'},{status:400});}
 const saved=await a.db.from('inventory_local_bookings').update({cancelled_at:new Date().toISOString()}).eq('id',b.id).eq('revision',b.revision).is('cancelled_at',null).select('id');
 if(saved.error||!saved.data?.length)return NextResponse.json({error:'取消できませんでした。最新の予定を確認してください'},{status:409});return finish(b.id);
}
async function finish(id:string){try{await syncLocalShipping(id);const a=await inventoryAccess();if(!('error' in a)){const b=await a.db.from('inventory_local_bookings').select('source_application_id').eq('id',id).single();if(b.data?.source_application_id)await sendLocalApplicationMail(b.data.source_application_id,'approval');}return NextResponse.json({ok:true});}catch(e){return NextResponse.json({ok:true,syncWarning:e instanceof Error?e.message:'配送連携に失敗しました'});}}
