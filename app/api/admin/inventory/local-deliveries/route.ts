import {canManageCategory} from '@/lib/inventory/local-access';
import {deliveryTrackingForRental} from '@/lib/dsp/tracking-server';
import {NextResponse} from 'next/server';
import {createHash} from 'node:crypto';
import {inventoryAccess} from '@/lib/inventory/access';
import {createAdminClient} from '@/lib/supabase/admin';
import {loadLocalBookings,loadLocalJobs} from '@/lib/inventory/local-data-server';
import {localBoardRecords} from '@/lib/inventory/local-board';
import {deliveryRows} from '@/lib/inventory/deliveries';
import {loadDeliveryTracking} from '@/lib/inventory/delivery-tracking';
import {findRecords} from '@/lib/kintone/client';
import {completionRange,completionDelivery} from '@/lib/inventory/delivery-completion';
import {autoCheckDeliverySnapshot,COMPLETION_FIELDS,completionView} from '@/lib/inventory/delivery-auto-server';
import {isCustomCategory} from '@/lib/inventory/custom-category';
async function context(req:Request){const a=await inventoryAccess();if('error'in a)throw Error(a.error);const params=req.method==='GET'?Object.fromEntries(new URL(req.url).searchParams):await req.json();if(!isCustomCategory(params.business))throw Error('事業を選択してください');const setting=await a.db.from('inventory_business_settings').select('category').eq('category',params.business).single();if(!setting.data)throw Error('事業を確認してください');return{a,params,business:params.business as string};}
async function snapshot(category:string,range?:{from:string;to:string}){const db=createAdminClient(),bookings=await loadLocalBookings(db,category),[jobs,settings,items,staff]=await Promise.all([loadLocalJobs(db,bookings.map(b=>b.id)),db.from("inventory_business_settings").select("public_slug").eq("category",category).maybeSingle(),db.from('item_name_master').select('id,name').eq('category',category),db.from('staff_members').select('id,name')]);if(settings.error||items.error||staff.error)throw Error("配送情報を取得できませんでした");const rows=deliveryRows(localBoardRecords(bookings,staff.data??[],jobs),items.data??[]).filter(r=>!range||(r.date>=range.from&&r.date<=range.to));return{rows,tracking:await (settings.data?.public_slug==='ryogames'?deliveryTrackingForRental(rows.map(r=>r.managementNo),'ryogames'):loadDeliveryTracking(rows.map(r=>r.managementNo),Number(process.env.KINTONE_APP_ID_SHIPPING??11),findRecords))};}
export async function GET(req:Request){try{const{a,business,params}=await context(req),range=completionRange(params.from,params.to);if(params.tracking==='1'){
 if(!await canManageCategory(a.admin,business))return NextResponse.json({error:'この事業の配送情報を確認できません。'},{status:403});
 const {rows,tracking}=await snapshot(business,range);
 return NextResponse.json({tracking,...(params.warehouse==='1'?{rows}:{})},{headers:{'Cache-Control':'no-store'}});
}const r=await createAdminClient().from('inventory_delivery_completions').select(COMPLETION_FIELDS).eq('business',business).gte('delivery_date',range.from).lte('delivery_date',range.to);if(r.error)throw Error('配送記録を取得できません');return NextResponse.json({completions:r.data.map(completionView)});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'取得できません'},{status:400});}}
export async function POST(req:Request){try{const{business,params}=await context(req),range=completionRange(params.from,params.to);return NextResponse.json({completions:await autoCheckDeliverySnapshot(business,range.from,range.to,()=>snapshot(business))});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'確認できません'},{status:400});}}
export async function PUT(req:Request){try{const{a,business,params}=await context(req);if(typeof params.completed!=='boolean'||typeof params.key!=='string')throw Error('完了の記録を確認してください');const row=completionDelivery((await snapshot(business)).rows,params.key);const r=await createAdminClient().from('inventory_delivery_completions').upsert({business,delivery_id:createHash('sha256').update(row.key).digest('hex'),delivery_key:row.key,delivery_date:row.date,completed:params.completed,updated_by:a.admin.auth_user_id,completion_source:'manual',auto_disabled:params.automatic!==true,auto_lease:null,auto_lease_until:null,...(params.automatic===true?{auto_checked_at:null}:{})},{onConflict:'business,delivery_id'}).select(COMPLETION_FIELDS).single();if(r.error)throw Error('完了の記録を保存できません');return NextResponse.json({completion:completionView(r.data)});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'保存できません'},{status:400});}}
