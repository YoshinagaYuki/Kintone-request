import {redirect} from 'next/navigation';
import {createAdminClient} from '@/lib/supabase/admin';
import Link from 'next/link';
import {AllmightApplyForm} from '@/components/apply/allmight-apply-form';
export const dynamic='force-dynamic';
export default async function Page({params}:{params:Promise<{slug:string}>}){
 const {slug:business}=await params;const db=createAdminClient();const setting=await db.from('inventory_business_settings').select('category').eq('public_slug',business).eq('applications_enabled',true).maybeSingle();if(!setting.data)redirect('/apply');
 const [category,items,staff]=await Promise.all([db.from('item_categories').select('name').eq('code',setting.data.category).single(),db.from('item_name_master').select('id,name').eq('category',setting.data.category).eq('is_active',true).is('archived_at',null).order('sort_order'),db.from('staff_members').select('id,name').eq('is_active',true).order('sort_order')]);
 if(category.error||items.error||staff.error)return <main className="p-8">受付情報を取得できませんでした。時間をおいて再度お試しください。</main>;
 return <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-10"><div className="application-page-heading flex items-start justify-between gap-4"><div><h1 className="text-xl font-bold sm:text-2xl">{category.data.name} 案件申請</h1><p className="mt-2 text-sm leading-relaxed text-gray-600">各項目を入力して申請してください。</p></div><Link href="/admin/requests" className="shrink-0 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50">管理者画面</Link></div><AllmightApplyForm formTypeId={setting.data.category} productOptions={(items.data??[]).map(i=>i.name)} submission={{endpoint:'/api/business-applications',business}}/></main>;
}
