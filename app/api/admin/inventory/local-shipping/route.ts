import { getDspTracking } from "@/lib/dsp/tracking-server";
import { withDspTracking } from "@/lib/dsp/tracking";
import { readShipmentTracking, type StoredShipment } from "@/lib/inventory/shipment-tracking";
import { sendLocalApplicationMail } from "@/lib/inventory/local-mail-server";
import { NextResponse } from "next/server";
import { inventoryAccess } from "@/lib/inventory/access";
import { syncLocalShipping } from "@/lib/inventory/local-shipping-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { findRecords } from "@/lib/kintone/client";
import { shipmentTracking, SHIPMENT_TRACKING_FIELDS } from "@/lib/inventory/shipment-tracking";
export async function POST(req: Request) {
  const a = await inventoryAccess();
  if ("error" in a) return NextResponse.json({ error: a.error }, { status: a.status });
  let id;
  try {
    id = (await req.json()).id;
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) throw Error();
  } catch {
    return NextResponse.json({ error: "案件を選択してください" }, { status: 400 });
  }
  try {
    await syncLocalShipping(id);
    const booking = await a.db
      .from("inventory_local_bookings")
      .select("source_application_id")
      .eq("id", id)
      .single();
    if (booking.data?.source_application_id)
      await sendLocalApplicationMail(booking.data.source_application_id, "approval");
    const result = await a.db
      .from("inventory_local_shipping_jobs")
      .select("management_no,status")
      .eq("booking_id", id)
      .single();
    return NextResponse.json({ ok: result.data?.status === "succeeded", ...result.data });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "連携できませんでした" },
      { status: 503 },
    );
  }
}
export async function GET(req: Request) {
  const a = await inventoryAccess();
  if ("error" in a) return NextResponse.json({ error: a.error }, { status: a.status });
  const params = new URL(req.url).searchParams,
    id = params.get("id") ?? "";
  const result = await a.db
    .from("inventory_local_shipping_jobs")
    .select("management_no,status,tracking,tracking_checked_at")
    .eq("booking_id", id)
    .maybeSingle();
  const number = result.data?.management_no;
  if (!result.data || !number || !/^\d{1,20}$/.test(number))
    return NextResponse.json({ error: "本登録・配送連携後に追跡情報を取得できます" }, { status: 400 });
  const db = createAdminClient();
  const json = (data: unknown) => NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  const cached: StoredShipment | null = result.data.tracking
    ? { tracking: result.data.tracking, checked_at: result.data.tracking_checked_at, source: "kintone" }
    : null;
  const refresh = params.get("refresh") === "1";
  try {
    const overlay = await getDspTracking(db, `local:${id}`, number, "ryogames");
    if (overlay && (!refresh || (overlay.delivery && overlay.pickup)))
      return json({
        ...withDspTracking(overlay, cached ? { ...cached, stale: false } : undefined),
        managementNo: number,
      });
    try {
      const snapshot = await readShipmentTracking(cached, refresh, {
        now: () => new Date().toISOString(),
        fetch: async () =>
          shipmentTracking(
            await findRecords(
              Number(process.env.KINTONE_APP_ID_SHIPPING ?? 11),
              `管理番号 = "${number}" limit 2`,
              SHIPMENT_TRACKING_FIELDS,
              AbortSignal.timeout(8000),
            ),
          ),
        save: async (tracking, checked_at) => {
          if (tracking.found) {
            const saved = await db
              .from("inventory_local_shipping_jobs")
              .update({ tracking, tracking_checked_at: checked_at })
              .eq("booking_id", id)
              .eq("management_no", number);
            if (saved.error) throw Error();
          }
          return { tracking, checked_at, source: "kintone" };
        },
      });
      return json({ ...withDspTracking(overlay, snapshot), managementNo: number });
    } catch {
      if (!overlay) throw Error();
      return json({
        ...withDspTracking(overlay),
        managementNo: number,
        stale: true,
        warning: "配送管理に保存済みの伝票のみ表示しています。",
      });
    }
  } catch {
    return NextResponse.json({ error: "追跡情報を取得できませんでした" }, { status: 503 });
  }
}
