import {internalLocalHold, inventoryApplicant} from "@/lib/inventory/applicant-mode";
import {NextResponse} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
export async function GET(req:Request){const a=await inventoryAccess();if('error' in a)return NextResponse.json({error:a.error},{status:a.status});const key=new URL(req.url).searchParams.get('key')??'',id=key.split(':')[1];const b=await a.db.from('inventory_local_bookings').select('*').eq('id',id??'').is('cancelled_at',null).single();if(!b.data)return NextResponse.json({error:'予定を取得できません'},{status:404});const root=await a.db.from('item_name_master').select('category').eq('id',b.data.item_id).single();const [category,items,staff]=await Promise.all([a.db.from('item_categories').select('name').eq('code',root.data?.category??'').maybeSingle(),a.db.from('item_name_master').select('id,name').eq('category',root.data?.category??''),a.db.from('staff_members').select('id,name').eq('is_active',true)]);const operatorName = internalLocalHold(b.data) ? inventoryApplicant(a.admin).operatorName : undefined;
const booking = operatorName
  ? { ...b.data, details: { ...b.data.details, applicant_name: operatorName } }
  : b.data;
return NextResponse.json({booking,operatorName,brand:category.data?.name,items:items.data,staff:staff.data,category:root.data?.category},{headers:{'Cache-Control':'no-store'}});}
