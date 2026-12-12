import {NextResponse} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
import {loadLocalBookings,loadLocalJobs} from '@/lib/inventory/local-data-server';
export async function GET(req:Request,{params}:{params:Promise<{business:string}>}){
 const a=await inventoryAccess();if('error' in a)return NextResponse.json({error:a.error},{status:a.status});const month=new URL(req.url).searchParams.get('month')??'';if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))return NextResponse.json({error:'対象月を指定してください'},{status:400});const {business}=await params;const setting=await a.db.from('inventory_business_settings').select('category').eq('public_slug',business).single();if(!setting.data)return NextResponse.json({error:'事業を確認してください'},{status:404});
 const bookings=(await loadLocalBookings(a.db,setting.data.category)).filter(b=>b.booking_status==='registered'&&b.billing_month===month),jobs=await loadLocalJobs(a.db,bookings.map(b=>b.id)),items=await a.db.from('item_name_master').select('id,name').eq('category',setting.data.category);
 const escape=(v:unknown)=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
 const rows=[['管理番号','会社名','店舗名','コンテンツ','台数','利用開始','利用終了','請求対象月','コンテンツ代（税抜）','配送費（税抜）','合計（税抜）','請求・入金状況','入金日'],...bookings.map(b=>[jobs.find(j=>j.booking_id===b.id)?.management_no,b.details?.company,b.store_name,items.data?.find(i=>i.id===b.item_id)?.name,b.quantity,b.start_date,b.end_date,b.billing_month,b.rental_amount,b.delivery_fee,(b.rental_amount??0)+(b.delivery_fee??0),b.invoice_state==='paid'?'入金済み':b.invoice_state==='invoiced'?'請求済み':'未請求',b.paid_date])];
 return new Response('\uFEFF'+rows.map(row=>row.map(escape).join(',')).join('\r\n'),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="rental-revenue-${month}.csv"`,'Cache-Control':'private, no-store'}});
}
