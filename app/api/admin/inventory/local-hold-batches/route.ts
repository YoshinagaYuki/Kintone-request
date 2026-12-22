import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { readInventoryRows } from "@/lib/inventory/read-pages";
import { adminRange, adminLocalBooking } from '@/lib/inventory/admin-reservation';
import { parseTransport } from "@/lib/inventory/shipping-policy";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { inventoryAccess } from "@/lib/inventory/access";
import { isCustomCategory, localBookingInput } from "@/lib/inventory/custom-category";
import { equipmentLinesInput } from "@/lib/inventory/local-equipment";
import { allocateLocalLines } from "@/lib/inventory/local-allocation";
import { loadLocalBookings } from "@/lib/inventory/local-data-server";
export async function POST(req: Request) {
  const a = await inventoryAccess();
  if ("error" in a) return NextResponse.json({ error: a.error }, { status: a.status });
  try {
    const raw = await req.json();
    const body = {...raw,...adminRange(raw)};
    if (!isCustomCategory(body.business)) throw Error("事業を選択してください");
    const { version, ...operation } = body,
      hash = createHash("sha256").update(JSON.stringify(operation)).digest("hex"),
      prior = await a.db
        .from("inventory_local_bookings")
        .select("id,transport,cancelled_at")
        .eq("id", body.batch_id)
        .maybeSingle();
    if (prior.data) {
      if (prior.data.transport?._hold_hash === hash && !prior.data.cancelled_at)
        return NextResponse.json({ ok: true, bookingKey: `local:${prior.data.id}` });
      throw Error("同じ登録番号で別の内容が登録されています");
    }
    const [catalog, context, bookings] = await Promise.all([
      readInventoryRows(() => a.db
        .from("item_name_master")
        .select("id,name,unit_number_start")
        .eq("category", body.business)
        .eq("is_active", true)
        .is("archived_at", null)
        .order("id")),
      readCalendarContext(a.db, ["repairs", "stocks", "plans"]),
      loadLocalBookings(a.db, body.business),
    ]);
    if (catalog.error || context.error) throw Error("在庫を確認できません");
    const { stocks, plans } = context.data;
    const rawLines = Array.isArray(body.lines)
      ? body.lines.map((l: { quantity: number; numbers?: unknown[] }) => ({
          ...l,
          numbers: l.numbers ?? Array.from({ length: l.quantity }, () => "auto"),
        }))
      : body.lines;
    const inputLines = equipmentLinesInput(rawLines);
    if (inputLines.reduce((n, l) => n + l.quantity, 0) > 5)
      throw Error("申請1件につき5台までです。5台ごとに分けて登録してください");
    const items = (catalog.data ?? []).map((i) => ({
      ...i,
      ...stocks.find((s) => s.item_id === i.id),
      repairs: context.data.repairs.filter((r) => r.item_id === i.id),
      schedule: plans.filter((s) => s.item_id === i.id),
    }));
    if (!inputLines.length) throw Error("商品を選択してください");
    const from = body.from || body.delivery || body.start,
      to = body.to || body.pickup || body.end;
    const lines = allocateLocalLines(inputLines, rawLines, items, bookings.map(adminLocalBooking), from, to);
    if (body.note != null && (typeof body.note !== "string" || body.note.length > 2000))
      throw Error("備考は2,000文字以内で入力してください。");
    const b = localBookingInput({
      id: body.batch_id,
      item_id: lines[0].item_id,
      staff_id: body.staff_id,
      external_staff_name: body.staff_mode === "external" ? body.staff_name : null,
      quantity: lines.reduce((n, l) => n + l.quantity, 0),
      equipment_lines: lines,
      store_name: body.store_name,
      start_date: body.start,
      end_date: body.end,
      delivery_date: body.deliveryRequired === false ? null : body.delivery || null,
      pickup_date: body.pickupRequired === false ? null : body.pickup || null,
      occupied_from: from,
      occupied_to: to,
      booking_status: body.holdPhase === "waiting_shipping" ? "waiting_shipping" : "hold",
      transport: {
        ...parseTransport(body.transport, { deferTime: true }),
        _hold_hash: hash,
        _hold_note: body.note ?? "",
      },
      note: "",
      details: {},
      rental_amount: null,
      delivery_fee: 0,
      billing_month: body.start.slice(0, 7),
      revision: 0,
    });
    const result = await a.db.rpc("create_local_shared_hold", { p_data: b, p_expected: version });
    if (result.error) throw Error("在庫が更新されました。最新の在庫を確認して再度登録してください");
    return NextResponse.json({ ok: true, bookingKey: `local:${b.id}` });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "登録できませんでした" },
      { status: 409 },
    );
  }
}
