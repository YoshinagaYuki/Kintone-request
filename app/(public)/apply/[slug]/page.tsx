import {redirect} from 'next/navigation';
import {createAdminClient} from '@/lib/supabase/admin';
import {LocalBusinessApply} from '@/components/apply/local-business-apply';
export const dynamic='force-dynamic';
export default async function Page({params}:{params:Promise<{slug:string}>}){
 const {slug:business}=await params;const db=createAdminClient();const setting=await db.from('inventory_business_settings').select('category').eq('public_slug',business).eq('applications_enabled',true).maybeSingle();if(!setting.data)redirect('/apply');
 const [category,items,staff]=await Promise.all([db.from('item_categories').select('name').eq('code',setting.data.category).single(),db.from('item_name_master').select('id,name').eq('category',setting.data.category).eq('is_active',true).is('archived_at',null).order('sort_order'),db.from('staff_members').select('id,name').eq('is_active',true).order('sort_order')]);
 if(category.error||items.error||staff.error)return <main className="p-8">受付情報を取得できませんでした。時間をおいて再度お試しください。</main>;
 return <main className="mx-auto max-w-2xl px-4 py-8"><h1 className="mb-2 text-2xl font-bold">{category.data.name} 案件申請</h1><p className="mb-6 text-sm text-slate-600">ご希望の商品・利用期間と連絡先をご入力ください。担当者が確認後、貸出内容を確定します。</p><LocalBusinessApply slug={business} items={items.data??[]} staff={staff.data??[]}/></main>;
}
