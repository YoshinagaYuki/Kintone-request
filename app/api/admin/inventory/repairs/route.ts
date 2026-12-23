import { NextResponse } from "next/server";
import { inventoryAccess } from "@/lib/inventory/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageCategory } from "@/lib/inventory/local-access";
import { isCustomCategory } from "@/lib/inventory/custom-category";
import { loadInventoryModel } from "@/lib/inventory/model";
import { loadLocalBookings } from "@/lib/inventory/local-data-server";
import { localBoardRecords } from "@/lib/inventory/local-board";
import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { unitStart, stockOn } from "@/lib/inventory/board";
import { repairConflict, type Repair } from "@/lib/inventory/repairs";
import { validDate, addDays } from "@/lib/inventory/gantt";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const stale = () => fail("在庫が更新されました。画面を再読み込みして予定をご確認ください。", 409);
export async function POST(req: Request) {
  const a = await inventoryAccess();
  if ("error" in a) return fail(a.error ?? "管理者権限を確認してください", a.status);
  try {
    const input = await req.json();
    const { item_id, unit_number, id, version, action } = input;
    const uuid = /^[a-f0-9-]{36}$/i;
    if (
      !uuid.test(item_id) ||
      (id && !uuid.test(id)) ||
      !Number.isInteger(unit_number) ||
      !Number.isSafeInteger(version) ||
      !["save", "release", "delete"].includes(action)
    )
      return fail("商品・機器番号を確認してください");
    const db = createAdminClient();
    const { data: item } = await db
      .from("item_name_master")
      .select("id,name,category,inventory_role,unit_number_start")
      .eq("id", item_id)
      .single();
    if (!item) return fail("商品を確認してください");
    const category = item.category;
    if (category === "allmight" || category === "tezukuru") {
      const access = await db
        .from("admin_business_access")
        .select("admin_user_id")
        .eq("admin_user_id", a.admin.id)
        .eq("kintone_app_id", category === "allmight" ? 10 : 49)
        .limit(1);
      if (
        !access.data?.length ||
        (category === "tezukuru" ? item.inventory_role !== "rental_kit" : !!item.inventory_role)
      )
        return fail("この商品を操作できません", 403);
    } else if (!isCustomCategory(category) || !(await canManageCategory(a.admin, category)))
      return fail("この事業を操作できません", 403);

    const ctx = await readCalendarContext(a.db, ["stocks", "plans", "repairs"]);
    if (ctx.error) return fail("在庫を確認できませんでした", 503);
    const existing = ctx.data.repairs.find(
      (r) =>
        r.id === id && r.item_id === item_id && r.unit_number === (input.original_unit_number ?? unit_number),
    );
    if ((id || action !== "save") && !existing) return stale();
    let cancel = false;
    const r: Repair = {
      id: id || "",
      item_id,
      unit_number,
      start_date: input.start_date,
      end_date: input.end_date || null,
      note: typeof input.note === "string" ? input.note.trim() : "",
    };
    if (action === "delete" && existing) {
      cancel = true;
      Object.assign(r, existing);
    } else if (action === "release" && existing) {
      const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
      if (existing.end_date && existing.end_date < today) return stale();
      cancel = existing.start_date >= today;
      Object.assign(r, existing, { end_date: cancel ? existing.end_date : addDays(today, -1) });
    } else {
      if (
        !validDate(r.start_date) ||
        r.start_date < "2000-01-01" ||
        r.start_date > "2100-12-31" ||
        (r.end_date !== null &&
          (!validDate(r.end_date) || r.end_date < r.start_date || r.end_date > "2100-12-31")) ||
        r.note.length > 200
      )
        return fail("修理期間とメモを確認してください");
      const stock = {
        ...item,
        ...ctx.data.stocks.find((s) => s.item_id === item_id),
        schedule: ctx.data.plans.filter((p) => p.item_id === item_id),
      };
      const first = unitStart(stock);
      if (unit_number < first || unit_number >= first + (stockOn(stock, r.start_date)?.total ?? 0))
        return fail("開始日時点の機器番号を確認してください");
      const records =
        category === "allmight" || category === "tezukuru"
          ? (await loadInventoryModel(a.db, "", category)).records
          : localBoardRecords(await loadLocalBookings(a.db, category), [], []);
      const conflict = repairConflict(records, r);
      if (conflict) return fail(conflict, 409);
    }
    const result = await db.rpc("save_inventory_repair", {
      p_actor: a.admin.auth_user_id,
      p_expected: version,
      p_item: item_id,
      p_unit: r.unit_number,
      p_start: r.start_date,
      p_end: r.end_date,
      p_note: r.note,
      p_id: id || null,
      p_cancel: cancel,
    });
    if (result.error) {
      if (result.error.message.includes("repair_overlap"))
        return fail("同じ機器の修理期間と重複しています。", 409);
      if (result.error.message.includes("stale_inventory")) return stale();
      if (result.error.message.includes("access_denied")) return fail("この事業を操作できません", 403);
      throw result.error;
    }
    return NextResponse.json({ ok: true });
  } catch {
    return fail("修理情報を保存できませんでした。在庫を再確認してください。", 500);
  }
}
