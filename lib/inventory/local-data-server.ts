import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {LocalBooking} from './custom-category';
export async function loadLocalBookings(db:SupabaseClient,category:string,includeCancelled=false){
 const rows:LocalBooking[]=[];
 for(let offset=0;offset<10000;offset+=500){let q=db.from('inventory_local_bookings').select('*,item_name_master!inner(category)').eq('item_name_master.category',category).order('id').range(offset,offset+499);if(!includeCancelled)q=q.is('cancelled_at',null);const r=await q;if(r.error)throw Error('案件を取得できませんでした');rows.push(...(r.data??[]) as unknown as LocalBooking[]);if((r.data?.length??0)<500)return rows;}
 throw Error('案件数が上限を超えています。表示範囲を確認してください');
}
export type LocalJob={booking_id:string;management_no:string|null;status:string;error:string|null};
export async function loadLocalJobs(db:SupabaseClient,ids:string[]){const rows:LocalJob[]=[];for(let i=0;i<ids.length;i+=200){const r=await db.from('inventory_local_shipping_jobs').select('booking_id,management_no,status,error').in('booking_id',ids.slice(i,i+200));if(r.error)throw Error('配送連携の状況を取得できませんでした');rows.push(...r.data??[]);}return rows;}
