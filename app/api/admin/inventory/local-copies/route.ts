import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { readInventoryRows } from "@/lib/inventory/read-pages";
import { adminLocalBooking } from '@/lib/inventory/admin-reservation';
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { inventoryAccess } from "@/lib/inventory/access";
import { canManageCategory } from "@/lib/inventory/local-access";
import { loadLocalBookings } from "@/lib/inventory/local-data-server";
import { localCopyDefaults, localCopyInput } from "@/lib/inventory/local-copy";
import { localSlotKey } from "@/lib/inventory/local-controls";
import {
  allocateLocalLines,
  localAllocationChoices,
  localStart,
  localEnd,
} from "@/lib/inventory/local-allocation";
import { syncLocalShipping } from "@/lib/inventory/local-shipping-server";
import type { LocalBooking } from "@/lib/inventory/custom-category";

const error = (message: string, status = 400) => NextResponse.json({ error: message }, { status });
async function copy(req: Request, save: boolean) {
  const a = await inventoryAccess();
  if ("error" in a) return error(a.error ?? "権限を確認してください。", a.status);
  try {
    const body = save ? await req.json() : { key: new URL(req.url).searchParams.get("key") };
    const { id, slot } = localSlotKey(body.key);
    const { db } = a;
    const clock = await db.from("inventory_change_clock").select("version").eq("id", 1).single();
    if (clock.error) throw Error("在庫を確認できませんでした。");
    const [row, job] = await Promise.all([
      db
        .from("inventory_local_bookings")
        .select("*,item_name_master!inner(category)")
        .eq("id", id)
        .eq("booking_status", "registered")
        .is("cancelled_at", null)
        .single(),
      db.from("inventory_local_shipping_jobs").select("management_no").eq("booking_id", id).single(),
    ]);
    if (
      !row.data ||
      job.error ||
      !job.data?.management_no ||
      row.data.hidden_slots?.includes(slot) ||
      slot >= row.data.quantity
    )
      return error("本登録済みの予定を選んでください。", 404);
    const category = row.data.item_name_master.category;
    if (!(await canManageCategory(a.admin, category)))
      return error("担当事業の権限を確認してください。", 403);
    const [catalog, staff] = await Promise.all([
      readInventoryRows(() => db
        .from("item_name_master")
        .select("id,name,unit_number_start")
        .eq("category", category)
        .eq("is_active", true)
        .is("archived_at", null)
        .order("sort_order").order("id")),
      readInventoryRows(() => db.from("staff_members").select("id,name").eq("is_active", true).order("id")),
    ]);
    if (catalog.error || staff.error) throw Error("商品・担当者を確認できませんでした。");
    const defaults = localCopyDefaults(
      row.data,
      category,
      job.data.management_no,
      catalog.data,
      staff.data,
      clock.data.version,
    );
    if (!save) return NextResponse.json(defaults, { headers: { "Cache-Control": "no-store" } });
    const { version: _, ...operation } = body;
    const fingerprint = createHash("sha256").update(JSON.stringify(operation)).digest("hex");
    const [bookings, context] = await Promise.all([
      loadLocalBookings(db, category, true),
      readCalendarContext(db, ["repairs", "stocks", "plans"]),
    ]);
    const prior = bookings.find((r) => r.id === body.id);
    const result = (b: LocalBooking, syncWarning?: string) =>
      NextResponse.json({ ok: true, requestId: "local-" + b.id, status: b.booking_status, syncWarning });
    if (prior) {
      if (prior.cancelled_at || prior.transport?._copy?.fingerprint !== fingerprint)
        return error("同じ登録番号で別の予定が作成されています。", 409);
      return result(prior);
    }
    if (context.error) throw Error("在庫を確認できませんでした。");
    const { stocks, plans } = context.data;
    const b = localCopyInput(row.data, defaults, body, staff.data, fingerprint);
    if (
      bookings.some(
        (other) =>
          !other.cancelled_at &&
          other.transport?._copy?.parent === id &&
          other.start_date <= b.end_date &&
          other.end_date >= b.start_date,
      )
    )
      return error("同じ期間の延長・追加貸出がすでに登録されています。", 409);
    const items = catalog.data.map((item) => ({
      ...item,
      ...stocks.find((s) => s.item_id === item.id),
      repairs: context.data.repairs.filter((r) => r.item_id === item.id),
      schedule: plans.filter((s) => s.item_id === item.id),
    }));
    b.equipment_lines = allocateLocalLines(
      b.equipment_lines,
      localAllocationChoices(b.equipment_lines, undefined, true),
      items,
      bookings.map(adminLocalBooking),
      localStart(b),
      localEnd(b),
      [],
      b,
    );
    const fields = { ...b, unit_numbers: b.equipment_lines.length === 1 ? b.equipment_lines[0].numbers : [] };
    const saved = await db.rpc("save_local_shared_booking", {
      p_data: fields,
      p_revision: 0,
      p_expected: clock.data.version,
    });
    if (saved.error)
      return error("在庫・予定が更新されました。内容を確認してもう一度保存してください。", 409);
    if (b.booking_status === "registered") {
      try {
        await syncLocalShipping(b.id);
      } catch {
        return result(b, "申請を保存しました。配送連携の状況を申請詳細で確認してください。");
      }
    }
    return result(b);
  } catch (e) {
    return error(e instanceof Error ? e.message : "延長・追加貸出を保存できませんでした。");
  }
}
export const GET = (req: Request) => copy(req, false);
export const POST = (req: Request) => copy(req, true);
