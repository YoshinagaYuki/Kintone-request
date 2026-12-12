import {after} from 'next/server';
import {sendLocalApplicationMail} from '@/lib/inventory/local-mail-server';
import {NextResponse} from 'next/server';
import {createAdminClient} from '@/lib/supabase/admin';
import {localBookingInput} from '@/lib/inventory/custom-category';
import {localDetailsInput,sameLocalPayload} from '@/lib/inventory/local-business';
import {addDays} from '@/lib/inventory/gantt';
const hits=new Map<string,{count:number;until:number}>();
export async function POST(req:Request){
 const ip=req.headers.get('x-forwarded-for')?.split(',')[0]??'unknown',now=Date.now(),prior=hits.get(ip);if(prior&&prior.until>now&&prior.count>=10)return NextResponse.json({error:'送信が続いています。しばらく待ってから再度お試しください'},{status:429});if(hits.size>10000)for(const [key,value]of hits)if(value.until<now)hits.delete(key);hits.set(ip,{count:prior&&prior.until>now?prior.count+1:1,until:prior&&prior.until>now?prior.until:now+60000});
 let body,b;try{const text=await req.text();if(text.length>15000)throw Error('入力データが大きすぎます');body=JSON.parse(text);const details=localDetailsInput(body.details,true);b=localBookingInput({id:body.id,item_id:body.item_id,staff_id:body.staff_id,store_name:body.store_name,quantity:body.quantity,start_date:body.start_date,end_date:body.end_date,delivery_date:addDays(body.start_date,-1),pickup_date:addDays(body.end_date,1),billing_month:body.billing_month,details,note:body.note??'',revision:0,booking_status:'hold',rental_amount:null,delivery_fee:0});if(!b.billing_month)throw Error('請求対象月を選択してください');}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'入力内容を確認してください'},{status:400});}
 const db=createAdminClient();const setting=await db.from('inventory_business_settings').select('category').eq('public_slug',String(body.slug)).eq('applications_enabled',true).maybeSingle();if(!setting.data)return NextResponse.json({error:'受付できない事業です'},{status:400});
 const [item,staff]=await Promise.all([db.from('item_name_master').select('id').eq('id',b.item_id).eq('category',setting.data.category).eq('is_active',true).is('archived_at',null).maybeSingle(),db.from('staff_members').select('id').eq('id',b.staff_id).eq('is_active',true).maybeSingle()]);if(!item.data||!staff.data)return NextResponse.json({error:'商品・担当者を選び直してください'},{status:400});
 const {id,revision,...payload}=b;const saved=await db.from('inventory_local_applications').insert({id,category:setting.data.category,item_id:b.item_id,payload});if(saved.error){if(saved.error.code==='23505'){const row=await db.from('inventory_local_applications').select('payload').eq('id',id).single();if(row.data&&sameLocalPayload(row.data.payload,payload))return NextResponse.json({ok:true});}return NextResponse.json({error:'送信できませんでした。入力内容は保持されています'},{status:503});}
 after(()=>sendLocalApplicationMail(id,'application'));
 return NextResponse.json({ok:true},{status:201});
}
