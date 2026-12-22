import { repairRecords } from "@/lib/inventory/repairs";
import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { readInventoryRows } from "@/lib/inventory/read-pages";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { inventoryAccess } from "@/lib/inventory/access";
import { canManageCategory } from "@/lib/inventory/local-access";
import { localSlotKey, localControlPlan } from "@/lib/inventory/local-controls";
import { loadLocalBookings, loadLocalJobs } from "@/lib/inventory/local-data-server";
import { localBoardRecords } from "@/lib/inventory/local-board";
import { puzzleGroups } from "@/lib/inventory/unit-puzzle-server";
import type { InventoryModel } from "@/lib/inventory/model";

const invalid = () => NextResponse.json({ error: "この事業の予定を操作できません。" }, { status: 403 });
const stale = () =>
  NextResponse.json(
    { error: "在庫が変更されました。もう一度予定を開いて確認してください。" },
    { status: 409 },
  );
async function run(req: Request, read: boolean) {
  const a = await inventoryAccess();
  if ("error" in a) return NextResponse.json({ error: a.error }, { status: a.status });
  const db = a.db;
  try {
    const body = read ? { key: new URL(req.url).searchParams.get("key") } : await req.json();
    const { id } = localSlotKey(body?.key);
    const [clock, root] = await Promise.all([
      db.from("inventory_change_clock").select("version").eq("id", 1).single(),
      db
        .from("inventory_local_bookings")
        .select("item_name_master!inner(category)")
        .eq("id", id)
        .is("cancelled_at", null)
        .single(),
    ]);
    if (clock.error || root.error) return stale();
    const category = (root.data.item_name_master as unknown as { category: string }).category;
    if (!(await canManageCategory(a.admin, category))) return invalid();
    const [catalog, context, staff, bookings] = await Promise.all([
      readInventoryRows(() => db.from("item_name_master").select("id,name,unit_number_start").eq("category", category).order("id")),
      readCalendarContext(db, ["repairs", "stocks", "plans"]),
      readInventoryRows(() => db.from("staff_members").select("id,name").order("id")),
      loadLocalBookings(db, category),
    ]);
    if (catalog.error || context.error || staff.error) return stale();
    const { stocks, plans } = context.data;
    const jobs = await loadLocalJobs(
      db,
      bookings.map((b) => b.id),
    );
    const items = catalog.data.map((i) => ({
      ...i,
      category,
      ...stocks.find((s) => s.item_id === i.id),
      repairs: context.data.repairs.filter((r) => r.item_id === i.id),
      schedule: plans.filter((s) => s.item_id === i.id),
    }));
    const allRecords = localBoardRecords(bookings, staff.data, jobs);
    allRecords.push(...repairRecords(context.data.repairs,items));
    const model: InventoryModel = {
      items,
      allRecords,
      records: allRecords.filter((r) => !r.deleted),
      version: Number(clock.data.version),
      staff: staff.data,
    };
    if (read) {
      const source = model.records.find((r) => r.booking.key === body.key);
      const item = items.find((i) => i.id === source?.itemId);
      if (!source || !item) return stale();
      return NextResponse.json(
        {
          item: { id: item.id, name: item.name },
          version: model.version,
          selected:
            model.records.find((r) => r.booking.group === source.booking.group)?.booking.key ?? body.key,
          groups: puzzleGroups(model, item.id),
          total: Math.max(item.total_count ?? 0, ...item.schedule.map((p) => p.total_count)),
          first: item.unit_number_start ?? 1,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const signature = createHash("sha256")
      .update(
        JSON.stringify({
          actor: a.admin.id,
          action: body.action,
          key: body.key,
          operation: body.operation_id,
          moves: body.moves,
          version: body.version,
        }),
      )
      .digest("hex");
    if (body.action === "reassign") {
      if (typeof body.operation_id !== "string" || !/^[a-f0-9-]{36}$/.test(body.operation_id))
        throw Error("番号の移動先を確認してください");
      if (bookings.some((b) => b.last_inventory_action === signature)) return NextResponse.json({ ok: true });
    }
    const plan = localControlPlan(body, model, bookings);
    if (plan.warnings.length && JSON.stringify(plan.warnings) !== body.warning_ack)
      return NextResponse.json({ code: "rotation_warning", warnings: plan.warnings }, { status: 409 });
    const result = await db.rpc("apply_local_inventory_actions", {
      p_expected: model.version,
      p_category: category,
      p_action: body.action,
      p_changes: plan.changes,
      p_signature: signature,
    });
    if (result.error) return stale();
    return NextResponse.json({ ok: true, possible: body.possible });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "操作できませんでした。最新の在庫を確認してください。" },
      { status: 409 },
    );
  }
}
export function GET(req: Request) {
  return run(req, true);
}
export function POST(req: Request) {
  return run(req, false);
}
