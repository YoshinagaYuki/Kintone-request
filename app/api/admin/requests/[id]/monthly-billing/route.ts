import {runMonthlyBillingStep} from '@/lib/inventory/monthly-billing-runner';
import {readBillingPreference} from '@/lib/billing-preference';
import {NextRequest,NextResponse,after} from 'next/server';
import {inventoryAccess} from '@/lib/inventory/access';
import {createAdminClient} from '@/lib/supabase/admin';
import {canManageInventoryRequest} from '@/lib/inventory/request-access';
import {prepareMonthlyBilling} from '@/lib/inventory/monthly-billing-server';
import {revalidatePath} from 'next/cache';
import {withInventorySheetPush} from '@/lib/inventory/sheet-push';
export const maxDuration=60;
async function access(id:string){const a=await inventoryAccess();if('error'in a)throw Error('管理者としてログインしてください');const db=createAdminClient();if(!await canManageInventoryRequest(db,id,a.admin.auth_user_id,[10,49]))throw Error('この事業の管理権限が必要です');return{db,actor:a.admin.auth_user_id};}
export async function GET(_req:NextRequest,{params}:{params:Promise<{id:string}>}){try{const{id}=await params,{db}=await access(id);const membership=await db.from('monthly_billing_members').select('group_id').eq('request_id',id).maybeSingle();if(membership.error)throw Error('月別登録を取得できません');if(!membership.data){const r=await db.from('requests').select('updated_at,status,parsed_data').eq('id',id).single();if(r.error)throw Error('申請を取得できません');const p=r.data.parsed_data??{};return NextResponse.json({group:null,source:{requested_billing:readBillingPreference(p._billing_request),updated_at:r.data.updated_at,status:r.data.status,start:p._inventory_usage_start||p['利用開始日'],end:p._inventory_usage_end||p['利用最終日'],delivery:p['配送日付']||'',pickup:p['集荷日付']||''}});}const g=await db.from('monthly_billing_groups').select('id,root_request_id,created_at').eq('id',membership.data.group_id).single();const r=await db.from('monthly_billing_members').select('request_id,position,billing_month,sales,applied_at,requests(status,management_no)').eq('group_id',g.data?.id).order('position');if(g.error||r.error)throw Error('登録状況を取得できません');return NextResponse.json({group:g.data,rows:r.data},{headers:{'Cache-Control':'no-store'}});}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'取得できません'},{status:400});}}
async function handler(req:NextRequest,{params}:{params:Promise<{id:string}>}){try{const{id}=await params,{db,actor}=await access(id);const body=await req.json();if(body.action==='plan'){
 const r=await db.from('requests').select('*,form_types(field_mapping,kintone_app_id)').eq('id',id).single();if(r.error)throw Error('申請が見つかりません');const group=await prepareMonthlyBilling(db,r.data,actor,body.rows,body.operation_id,body.expected_updated_at);revalidatePath('/admin/inventory/allmight');revalidatePath('/admin/inventory/tezukuru');revalidatePath(`/admin/requests/${id}`);return NextResponse.json({ok:true,group});
 }
 if(body.action==='sales'){if(typeof body.sales!=='string'||!/^\d{1,9}$/.test(body.sales))throw Error('売上は0以上の整数で入力してください');const source=await db.from('monthly_billing_members').select('group_id').eq('request_id',id).single(),target=await db.from('monthly_billing_members').select('group_id').eq('request_id',body.request_id).single();if(source.error||target.error||source.data.group_id!==target.data.group_id)throw Error('同じ案件の月を選択してください');const saved=await db.rpc('edit_monthly_billing_sales',{p_actor:actor,p_request:body.request_id,p_expected:Number(body.expected_sales),p_sales:Number(body.sales)});if(saved.error)throw Error('前の連携が完了しているか、売上がほかの画面で更新されていないか確認してください');revalidatePath('/admin/requests');return NextResponse.json({ok:true});}
 if(body.action!=='next')throw Error('操作を確認してください');
 const result=await runMonthlyBillingStep(db,id,actor);revalidatePath('/admin/inventory/allmight');revalidatePath('/admin/inventory/tezukuru');revalidatePath('/admin/requests');return NextResponse.json(result);
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'月別登録に失敗しました'},{status:409});}}
export const POST=withInventorySheetPush(handler);
