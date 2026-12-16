import { NextRequest, NextResponse } from "next/server";
import { inventoryAccess } from "@/lib/inventory/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadInventoryModel } from "@/lib/inventory/model";
import { findRecords } from "@/lib/kintone/client";
import {
  fetchShipmentTracking,
  readShipmentTracking,
  type StoredShipment,
} from "@/lib/inventory/shipment-tracking";
import { getDspTracking } from "@/lib/dsp/tracking-server";
import { withDspTracking } from "@/lib/dsp/tracking";
import { isMaster } from "@/lib/admin-users";

export const maxDuration = 60;
const response = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(req: NextRequest) {
  const access = await inventoryAccess();
  if ("error" in access) return response({ error: access.error }, access.status);
  try {
    const key = req.nextUrl.searchParams.get("key");
    if (!key || key.length > 250) return response({ error: "予定を確認してください" }, 400);
    const db = createAdminClient();
    const id = key.match(/^request:([0-9a-f-]{36}):\d+$/)?.[1];
    let app: number, number: string;
    if (id) {
      // A single registered case should not have to load the complete inventory board.
      const result = await access.db
        .from("requests")
        .select("management_no,form_types!inner(kintone_app_id)")
        .eq("id", id)
        .eq("status", "registered")
        .is("deleted_at", null)
        .maybeSingle();
      if (result.error || !result.data) return response({ error: "予定が見つかりません" }, 404);
      app = (result.data.form_types as unknown as { kintone_app_id: number }).kintone_app_id;
      number = result.data.management_no ?? "";
    } else {
      const model = await loadInventoryModel(access.db, "", "all");
      const row = model.records.find((r) => r.booking.key === key && !r.deleted);
      if (!row) return response({ error: "予定が見つかりません" }, 404);
      app = model.items.find((i) => i.id === row.itemId)?.inventory_role === "rental_kit" ? 49 : 10;
      number = row.booking.managementNo;
    }
    if (![10, 49].includes(app) || !/^\d{1,20}$/.test(number))
      return response({ error: "本登録後に追跡情報を確認できます" }, 409);
    const business = app === 49 ? "tezukuru" : "allmight";
    const adminId = access.admin.id;
    if (!isMaster(access.admin)) {
      const grant = await db
        .from("admin_user_businesses")
        .select("form_types!inner(kintone_app_id)")
        .eq("admin_user_id", adminId)
        .eq("form_types.kintone_app_id", app)
        .limit(1);
      if (grant.error || !grant.data?.length)
        return response({ error: "この事業の追跡情報を確認する権限がありません" }, 403);
    }
    const [saved, overlay] = await Promise.all([
      db
        .from("inventory_shipment_tracking")
        .select("tracking,checked_at,source")
        .eq("business", business)
        .eq("management_no", number)
        .maybeSingle(),
      id ? getDspTracking(db, `request:${id}`, number, business) : null,
    ]);
    const cached = saved.data as StoredShipment | null;
    const refresh = req.nextUrl.searchParams.get("refresh") === "1";
    if (overlay && (!refresh || (overlay.delivery && overlay.pickup)))
      return response({
        ...withDspTracking(overlay, cached ? { ...cached, stale: false } : undefined),
        managementNo: number,
      });
    if (saved.error) throw Error();
    try {
      const result = await readShipmentTracking(cached, refresh, {
        now: () => new Date().toISOString(),
        fetch: () =>
          fetchShipmentTracking(
            number,
            app,
            Number(process.env.KINTONE_APP_ID_SHIPPING ?? "11"),
            (app, query, fields) => findRecords(app, query, fields, AbortSignal.timeout(5000)),
          ),
        save: async (tracking, checkedAt) => {
          const r = await db.rpc("save_inventory_shipment_tracking", {
            p_business: business,
            p_management_no: number,
            p_tracking: tracking,
            p_checked_at: checkedAt,
          });
          if (r.error || !r.data) throw Error();
          return r.data as StoredShipment;
        },
      });
      return response({ ...withDspTracking(overlay, result), managementNo: number });
    } catch {
      if (!overlay) throw Error();
      return response({
        ...withDspTracking(overlay),
        managementNo: number,
        stale: true,
        warning: "配送管理に保存済みの伝票のみ表示しています。",
      });
    }
  } catch {
    return response({ error: "追跡情報を取得できませんでした。時間をおいて再度お試しください。" }, 502);
  }
}
