import {sendLocalApplicationMail} from '@/lib/inventory/local-mail-server';
import {sameLocalPayload} from '@/lib/inventory/local-business';
import {syncLocalShipping} from '@/lib/inventory/local-shipping-server';
import {NextResponse} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
import {isCustomCategory,localBookingInput} from '@/lib/inventory/custom-category';
export async function POST(req:Request){
 const access=await inventoryAccess();if('error' in access)return NextResponse.json({error:access.error},{status:access.status});
 let b;try{b=localBookingInput(await req.json());}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'入力内容を確認してください'},{status:400});}
 const item=await access.db.from('item_name_master').select('category,is_active').eq('id',b.item_id).single();
 if(item.error||!item.data||(!item.data.is_active&&b.revision===0)||!isCustomCategory(item.data.category))return NextResponse.json({error:'有効な追加種別の商品を選択してください'},{status:400});
 const {revision,...fields}=b;
 if(revision===0){
  const result=await access.db.from('inventory_local_bookings').insert({...fields,created_by:access.admin.auth_user_id});
  if(result.error){
   if(result.error.code==='23505'){
    const prior=await access.db.from('inventory_local_bookings').select('*').eq('id',b.id).single();
    if(prior.data&&!prior.data.cancelled_at&&prior.data.created_by===access.admin.auth_user_id&&Object.entries(fields).every(([k,v])=>sameLocalPayload(prior.data[k],v)))return await finish(b.id);
   }
   return NextResponse.json({error:'保存できませんでした。担当者と最新の登録内容を確認してください'},{status:409});
  }
 }else{
  const result=await access.db.from('inventory_local_bookings').update(fields).eq('id',b.id).eq('revision',revision).is('cancelled_at',null).select('id');
  if(result.error||!result.data?.length)return NextResponse.json({error:'別の画面で変更されています。画面を更新してから再度編集してください'},{status:409});
 }
 return await finish(b.id);
}
export async function DELETE(req:Request){
 const access=await inventoryAccess();if('error' in access)return NextResponse.json({error:access.error},{status:access.status});
 let b;try{b=await req.json();if(typeof b.id!=='string'||!Number.isInteger(b.revision)||b.revision<1)throw Error();}catch{return NextResponse.json({error:'予定を選び直してください'},{status:400});}
 const result=await access.db.from('inventory_local_bookings').update({cancelled_at:new Date().toISOString()}).eq('id',b.id).eq('revision',b.revision).is('cancelled_at',null).select('id');
 if(result.error||!result.data?.length)return NextResponse.json({error:'取消できませんでした。最新の予定を確認してください'},{status:409});
 return await finish(b.id);
}

async function finish(id:string){try{await syncLocalShipping(id);const app=await (await inventoryAccess());if(!('error' in app)){const booking=await app.db.from('inventory_local_bookings').select('source_application_id').eq('id',id).single();if(booking.data?.source_application_id)await sendLocalApplicationMail(booking.data.source_application_id,'approval');}return NextResponse.json({ok:true});}catch(e){return NextResponse.json({ok:true,syncWarning:e instanceof Error?e.message:'配送連携に失敗しました'});}}
