import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { inventoryAccess } from "@/lib/inventory/access";
import { loadInventoryModel } from "@/lib/inventory/model";
import { linkedBookings } from "@/lib/inventory/booking-bundles";
import { inventoryMemo } from "@/lib/inventory/memos";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCustomCategory } from "@/lib/inventory/custom-category";

const stale = () =>
  NextResponse.json(
    { error: "在庫が更新されています。画面を再読み込みしてから保存してください" },
    { status: 409 },
  );
export async function POST(req: NextRequest) {
  const access = await inventoryAccess();
  if ("error" in access) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const text = await req.text();
    if (text.length > 16000) throw Error("メモは2000文字以内で入力してください");
    const body = JSON.parse(text),
      memo = inventoryMemo(body.memo);
    if (typeof body.key !== "string" || !Number.isSafeInteger(body.version))
      throw Error("予定を開き直してください");
    let keys: string[], categories: string[];
    const local = body.key.match(/^local:([0-9a-f-]{36}):\d{1,4}$/);
    if (local) {
      // Use the same memo-only transaction as every other brand. An internal
      // note must not modify customer requests, enqueue shipping, or send mail.
      const row = await access.db
        .from("inventory_local_bookings")
        .select("item_name_master!inner(category)")
        .eq("id", local[1])
        .is("cancelled_at", null)
        .maybeSingle();
      const category = (row.data?.item_name_master as unknown as { category?: string })?.category;
      if (row.error || !category || !isCustomCategory(category)) throw Error("予定が見つかりません");
      keys = ["local:" + local[1]];
      categories = [category];
    } else {
      const model = await loadInventoryModel(access.db, "", "all");
      const selected = model.records.find((r) => r.booking.key === body.key);
      if (!selected) throw Error("予定が見つかりません");
      if (body.version !== model.version) return stale();
      keys = [...new Set([selected, ...linkedBookings(model.records, selected)].map((r) => r.booking.key!))];
      categories = ["allmight", "tezukuru"];
    }
    const result = await createAdminClient().rpc("save_inventory_memos", {
      p_actor: access.admin.auth_user_id,
      p_expected: body.version,
      p_keys: keys,
      p_memo: memo,
    });
    if (result.error?.message.includes("inventory_stale")) return stale();
    if (result.error) throw Error("メモを保存できませんでした");
    for (const category of categories) revalidatePath("/admin/inventory/" + category);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "メモを保存できませんでした" },
      { status: 400 },
    );
  }
}
