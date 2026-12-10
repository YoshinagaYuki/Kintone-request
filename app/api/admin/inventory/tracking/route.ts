import {NextRequest,NextResponse} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
import {createAdminClient} from '@/lib/supabase/admin';
import {loadInventoryModel} from '@/lib/inventory/model';
import {findRecords} from '@/lib/kintone/client';
import {fetchShipmentTracking,readShipmentTracking,type StoredShipment} from '@/lib/inventory/shipment-tracking';
export const maxDuration=60;
const response=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req:NextRequest){
 const access=await inventoryAccess();if('error'in access)return response({error:access.error},access.status);
 try{
  const key=req.nextUrl.searchParams.get('key');if(!key||key.length>250)return response({error:'予定を確認してください'},400);
  const model=await loadInventoryModel(access.db,'','all');const row=model.records.find(r=>r.booking.key===key);if(!row)return response({error:'予定が見つかりません'},404);
  const app=model.items.find(i=>i.id===row.itemId)?.inventory_role==='rental_kit'?49:10,business=app===49?'tezukuru':'allmight';
  const db=createAdminClient(),grant=await db.from('admin_user_businesses').select('form_types!inner(kintone_app_id)').eq('admin_user_id',access.admin.id).eq('form_types.kintone_app_id',app).limit(1);
  if(grant.error)throw Error('事業の権限を確認できません');if(!grant.data?.length)return response({error:'この事業の追跡情報を確認する権限がありません'},403);
  const number=row.booking.managementNo;if(!/^\d{1,20}$/.test(number))return response({error:'本登録後に追跡情報を確認できます'},409);
  const saved=await db.from('inventory_shipment_tracking').select('tracking,checked_at,source').eq('business',business).eq('management_no',number).maybeSingle();if(saved.error)throw Error('保存済みの追跡情報を取得できません');
  const result=await readShipmentTracking(saved.data as StoredShipment|null,req.nextUrl.searchParams.get('refresh')==='1',{
   now:()=>new Date().toISOString(),fetch:()=>fetchShipmentTracking(number,app,Number(process.env.KINTONE_APP_ID_SHIPPING??'11'),(app,query,fields)=>findRecords(app,query,fields,AbortSignal.timeout(5000))),
   save:async(tracking,checkedAt)=>{const r=await db.rpc('save_inventory_shipment_tracking',{p_business:business,p_management_no:number,p_tracking:tracking,p_checked_at:checkedAt});if(r.error||!r.data)throw Error('追跡情報を保存できません');return r.data as StoredShipment;},
  });return response({...result,managementNo:number});
 }catch{return response({error:'追跡情報を取得できませんでした。時間をおいて再度お試しください。'},502);}
}
