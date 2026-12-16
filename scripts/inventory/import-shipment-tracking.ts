/**
 * One-off copy from the common warehouse app. A dry run is the default.
 * Only the existing snapshot RPC is used. No customer notifications or
 * kintone writes. Do not log names, numbers, tokens, or request bodies.
 */
import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { findRecords, type KintoneRawRecord } from "../../lib/kintone/client";
import {
  SHIPMENT_TRACKING_FIELDS,
  shipmentTracking,
  type StoredShipment,
  type ShipmentTracking,
} from "../../lib/inventory/shipment-tracking";
import { missingWarehouseNumbers, trackingNumber } from "../../lib/dsp/legacy";
import { DSP_KINDS, readCarrier } from "../../lib/dsp/shared";

loadEnvConfig(process.cwd());
async function main() {
  const apply = process.argv.includes("--apply");
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const checkedAt = new Date().toISOString();
  const [requests, cached] = await Promise.all([
    db
      .from("requests")
      .select("management_no,form_types!inner(kintone_app_id)")
      .in("form_types.kintone_app_id", [10, 49])
      .is("deleted_at", null)
      .eq("status", "registered")
      .not("management_no", "is", null)
      .limit(1000),
    db
      .from("inventory_shipment_tracking")
      .select("business,management_no,tracking,checked_at,source")
      .limit(1000),
  ]);
  if (requests.error || cached.error || requests.data.length >= 1000 || cached.data.length >= 1000)
    throw Error("Read failed");
  const numbers = new Map<string, string>();
  for (const r of requests.data) {
    const n = String(r.management_no);
    if (!/^\d{1,20}$/.test(n) || numbers.has(n)) throw Error("Unclear match");
    numbers.set(
      n,
      (r.form_types as unknown as { kintone_app_id: number }).kintone_app_id === 10 ? "allmight" : "tezukuru",
    );
  }
  const found = new Map<string, KintoneRawRecord[]>();
  const keys = [...numbers.keys()];
  for (let i = 0; i < keys.length; i += 40) {
    const chunk = keys.slice(i, i + 40);
    const records = await findRecords(
      Number(process.env.KINTONE_APP_ID_SHIPPING ?? 11),
      "管理番号 in (" + chunk.map((n) => '"' + n + '"').join(",") + ") limit 500",
      SHIPMENT_TRACKING_FIELDS,
    );
    if (records.length >= 500) throw Error("Ambiguous results");
    for (const r of records) {
      const n = String(r["管理番号"]?.value);
      if (!chunk.includes(n)) throw Error("Unexpected result");
      found.set(n, [...(found.get(n) ?? []), r]);
    }
  }
  const cache = new Map(cached.data.map((x) => [x.business + ":" + x.management_no, x as StoredShipment]));
  const writes: { business: string; key: string; tracking: ShipmentTracking }[] = [];
  const counts = {
    mode: apply ? "apply" : "dry-run",
    cases: keys.length,
    unmatched: 0,
    ambiguous: 0,
    unverifiedFields: 0,
    delivery: 0,
    pickup: 0,
    saved: 0,
  };
  for (const [key, business] of numbers) {
    const ship = shipmentTracking(found.get(key) ?? []);
    if (!ship.found) counts.unmatched++;
    if (ship.ambiguous) counts.ambiguous++;
    for (const k of DSP_KINDS)
      if (ship[k].number && (!readCarrier(ship[k].carrier) || !trackingNumber(ship[k].number)))
        counts.unverifiedFields++;
    const before = cache.get(business + ":" + key);
    const tracking = missingWarehouseNumbers(before, ship);
    if (!tracking) continue;
    for (const k of DSP_KINDS) if (!before?.tracking[k].number && tracking[k].number) counts[k]++;
    writes.push({ key, business, tracking });
  }
  if (apply) {
    for (let offset = 0; offset < writes.length; offset += 6)
      await Promise.all(
        writes.slice(offset, offset + 6).map(async (w) => {
          const result = await db.rpc("save_inventory_shipment_tracking", {
            p_business: w.business,
            p_management_no: w.key,
            p_tracking: w.tracking,
            p_checked_at: checkedAt,
          });
          if (result.error || !result.data) throw Error("Snapshot unavailable");
          if (
            result.data.source === "kintone" &&
            DSP_KINDS.every((k) => result.data.tracking[k].number === w.tracking[k].number)
          )
            counts.saved++;
        }),
      );
  }
  console.log({ ...counts, candidates: writes.length });
}
main().catch(() => {
  console.error("既存の伝票の照合を完了できませんでした。接続・管理番号の重複・取得上限をご確認ください。");
  process.exitCode = 1;
});
