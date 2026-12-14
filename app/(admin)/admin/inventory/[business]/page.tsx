import {loadLocalBookings,loadLocalJobs} from '@/lib/inventory/local-data-server';
import {notFound} from 'next/navigation';
import Link from 'next/link';
import {createClient} from '@/lib/supabase/server';
import {getCurrentAdmin,isActiveAdmin} from '@/lib/admin-users';
import type {LocalBooking} from '@/lib/inventory/custom-category';
import {isCustomCategory} from '@/lib/inventory/custom-category';
import {CustomInventory} from '@/components/admin/custom-inventory';
export const dynamic='force-dynamic';
export default async function Page({params,searchParams}:{params:Promise<{business:string}>;searchParams:Promise<{product?:string;start?:string;reserve?:string;period?:string;end?:string;booking?:string;application?:string}>}){
 const {business}=await params;if(!isCustomCategory(business))notFound();
 const db=await createClient();if(!isActiveAdmin(await getCurrentAdmin(db)))return <main className="p-8">管理者としてログインしてください。</main>;
 const category=await db.from('item_categories').select('code,name').eq('code',business).single();if(category.error||!category.data)notFound();
 const results=await Promise.all([
  db.from('item_name_master').select('id,name,is_active,unit_number_start').eq('category',business).order('sort_order'),
  db.from('inventory_stock').select('item_id,total_count,reserve_count'),
  db.from('inventory_stock_schedule').select('item_id,effective_date,total_count,reserve_count'),
  loadLocalBookings(db,business).then(data=>({data,error:null})).catch(()=>({data:[],error:true})),
  db.from('staff_members').select('id,name').eq('is_active',true).order('sort_order')
 ]);
 if(results.some(r=>r.error)||results[3].data!.length>5000)return <main className="p-8" role="alert">在庫データを取得できませんでした。画面を更新してください。</main>;
 const deadlines=await db.from('inventory_hold_deadlines').select('*').eq('category',business).limit(1000);if(deadlines.error||deadlines.data.length>=1000)return <main className="p-8">仮押さえ期限を取得できませんでした。画面を更新してください。</main>;
 const clock=await db.from('inventory_change_clock').select('version').eq('id',1).single();
 const settings=await db.from('inventory_business_settings').select('public_slug,shipping_enabled').eq('category',business).maybeSingle();
 const jobs=await loadLocalJobs(db,(results[3].data??[]).map(b=>b.id));
 const initial=await searchParams;let application=null;
 if(initial.application){const app=await db.from('inventory_local_applications').select('id,payload').eq('id',initial.application).eq('category',business).eq('status','pending').maybeSingle();if(app.data)application={...app.data.payload,id:app.data.id,revision:0,source_application_id:app.data.id,booking_status:'registered'};}
 const items=(results[0].data??[]).filter(i=>i.is_active||(results[3].data??[]).some(b=>b.item_id===i.id||b.equipment_lines?.some((l:{item_id:string})=>l.item_id===i.id))),stocks=results[1].data??[],plans=results[2].data??[],bookings=results[3].data??[],staff=results[4].data??[],ids=new Set(items.map(i=>i.id));
 return <main className="inventory-workspace mx-auto w-full max-w-[1900px] px-4 py-4 sm:px-6">{items.length?<CustomInventory deadlines={deadlines.data??[]} category={category.data.code} businessName={category.data.name} version={Number(clock.data?.version??0)} items={items} stocks={stocks.filter(s=>ids.has(s.item_id))} plans={plans.filter(s=>ids.has(s.item_id))} bookings={bookings.filter(b=>ids.has(b.item_id)) as LocalBooking[]} staff={staff} initial={initial} businessSettings={settings.data} shippingJobs={jobs.filter(j=>bookings.some(b=>b.id===j.booking_id))} application={application}/>:<p>商品を追加すると在庫を設定できます。<Link className="ml-2 text-indigo-700 underline" href="/admin/items">商品マスタを開く</Link></p>}</main>;
}
