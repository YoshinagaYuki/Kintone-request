import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@/lib/supabase/server';
import {getCurrentAdmin,isActiveAdmin} from '@/lib/admin-users';
import {categoryName} from '@/lib/item-categories';
export async function POST(req:NextRequest){
 const db=await createClient();const admin=await getCurrentAdmin(db);if(!isActiveAdmin(admin))return NextResponse.json({error:'有効な管理者権限が必要です'},{status:403});
 let name:string;try{name=categoryName((await req.json()).name);}catch(e){return NextResponse.json({error:e instanceof SyntaxError?'入力内容を確認してください':e instanceof Error?e.message:'種別名を入力してください'},{status:400});}
 const code='custom_'+crypto.randomUUID().replace(/-/g,'');const result=await db.from('item_categories').insert({code,name,created_by:admin.auth_user_id}).select('code,name').single();
 if(result.error)return NextResponse.json({error:result.error.code==='23505'?'同じ名前の種別がすでに登録されています':'種別を追加できませんでした。時間をおいて再度お試しください。'},{status:result.error.code==='23505'?409:500});
 return NextResponse.json({category:result.data},{status:201,headers:{'Cache-Control':'no-store'}});
}
