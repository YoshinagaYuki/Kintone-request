import {validateRentalPricing} from '@/lib/allmight/price-catalog';
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";



/** 名称マスターの更新 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
  }

  const kit=await supabase.from('item_name_master').select('inventory_role,category').eq('id',id).maybeSingle();if(kit.data?.inventory_role==='rental_kit')return NextResponse.json({error:'レンタル品マスタから編集してください'},{status:400});

  let body: {
    rental_pricing?:unknown;
    category?: string;
    name?: string;
    aliases?: string[];
    sort_order?: number;
    is_active?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "不正なリクエストです" }, { status: 400 });
  }

  const update: Record<string, unknown> = {};
  if(body.rental_pricing!==undefined){try{update.rental_pricing=validateRentalPricing(body.rental_pricing);}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'料金を確認してください'},{status:400});}}

  if (typeof body.name === "string") {
    const name = body.name.trim();
    if (!name) return NextResponse.json({ error: "正式名称は必須です" }, { status: 400 });
    update.name = name;
  }
  if (typeof body.category === "string") {
    const category=await supabase.from('item_categories').select('code').eq('code',body.category).maybeSingle();
    if (category.error||!category.data) {
      return NextResponse.json({ error: "種別が不正です" }, { status: 400 });
    }
    if(kit.data&&kit.data.category!==body.category){
      const [stock,assignments,localBookings]=await Promise.all([supabase.from('inventory_stock').select('item_id').eq('item_id',id).limit(1),supabase.from('inventory_unit_assignments').select('item_id').eq('item_id',id).limit(1),supabase.from('inventory_local_bookings').select('id').eq('item_id',id).limit(1)]);
      if(stock.error||assignments.error||localBookings.error)return NextResponse.json({error:'商品の在庫利用状況を確認できません。再度お試しください。'},{status:503});
      if(stock.data?.length||assignments.data?.length||localBookings.data?.length)return NextResponse.json({error:'在庫管理中の商品は種別を変更できません。新しい種別に別の商品として追加してください。'},{status:409});
    }
    update.category = body.category;
  }
  if (Array.isArray(body.aliases)) {
    update.aliases = body.aliases.map((a) => String(a).trim()).filter(Boolean);
  }
  if (Number.isInteger(body.sort_order)) update.sort_order = body.sort_order;
  if (typeof body.is_active === "boolean") {update.is_active = body.is_active;if(body.is_active)update.archived_at=null;}

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "更新項目がありません" }, { status: 400 });
  }

  const { error } = await supabase.from("item_name_master").update(update).eq("id", id);
  if (error) {
    return NextResponse.json({ error: `更新に失敗しました: ${error.message}` }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

/** 名称マスターの削除 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
  }

  const kit=await supabase.from('item_name_master').select('inventory_role').eq('id',id).maybeSingle();if(kit.data?.inventory_role==='rental_kit')return NextResponse.json({error:'レンタル品マスタから削除してください'},{status:400});
  const { error } = await supabase.from("item_name_master").update({is_active:false,archived_at:new Date().toISOString()}).eq("id", id);
  if (error) {
    return NextResponse.json({ error: "削除できませんでした。画面を更新して再度お試しください。" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
