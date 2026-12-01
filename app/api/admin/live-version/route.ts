import {NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';
import {getCurrentAdmin,isActiveAdmin} from '@/lib/admin-users';
export const dynamic='force-dynamic';
export async function GET(){
 const db=await createClient(),admin=await getCurrentAdmin(db);
 if(!isActiveAdmin(admin))return NextResponse.json({error:'管理者としてログインしてください'},{status:403,headers:{'Cache-Control':'no-store'}});
 const result=await db.from('inventory_change_clock').select('version').eq('id',1).single();
 if(result.error)return NextResponse.json({error:'更新状態を確認できません'},{status:503,headers:{'Cache-Control':'no-store'}});
 return NextResponse.json({version:String(result.data.version)},{headers:{'Cache-Control':'private, no-store'}});
}
