import "server-only";
import { createAdminClient } from "../supabase/admin";
import type { ServiceDb } from "./server";
import type { DspBusiness } from "./shared";
import { combineDeliveryTracking, type DspOverlay } from "./tracking";
import { loadDeliveryTracking, loadWarehouseDeliveryTracking } from "../inventory/delivery-tracking";
import { findRecords } from "../kintone/client";

export async function getDspTracking(db: ServiceDb, key: string, number: string, business: DspBusiness) {
  const result = await db
    .from("dsp_tracking")
    .select("delivery,pickup,updated_at")
    .eq("case_key", key)
    .eq("management_no", number)
    .eq("business", business)
    .maybeSingle();
  if (result.error) throw Error("配送管理の伝票を取得できませんでした。");
  return result.data as DspOverlay | null;
}

export async function deliveryTrackingForRental(numbers: string[], business: DspBusiness) {
  const current = [...new Set(numbers.filter((n) => /^\d{1,20}$/.test(n)))];
  const db = createAdminClient();
  const shippingApp = Number(process.env.KINTONE_APP_ID_SHIPPING ?? 11);
  const overrides = [];
  for (let i = 0; i < current.length; i += 80) {
    const result = await db
      .from("dsp_shipments")
      .select("management_no,delivery")
      .eq("business", business)
      .in("management_no", current.slice(i, i + 80))
      .not("delivery", "is", null);
    if (result.error) throw Error("配送管理の伝票を取得できませんでした。");
    overrides.push(...result.data);
  }
  return combineDeliveryTracking(current, overrides, (remaining) =>
    business === "ryogames"
      ? loadDeliveryTracking(remaining, shippingApp, findRecords)
      : loadWarehouseDeliveryTracking(remaining, business === "allmight" ? 10 : 49, shippingApp, findRecords),
  );
}
