import "server-only";
import { isMaster, type AdminUser } from "@/lib/admin-users";
import type { ServiceDb } from "./server";

const uuid = /^([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?::\d{1,4})?$/;
type Target = { key: string; requestId?: string; issued: boolean };
export async function messageTarget(db: ServiceDb, admin: AdminUser, key: unknown): Promise<Target | null> {
  if (typeof key !== "string" || key.length > 250 || /[\x00-\x1f]/.test(key)) return null;
  const adminId = admin.id;
  const [kind] = key.split(":");
  const id = key.slice(kind.length + 1).match(uuid)?.[1];
  if (!id && kind !== "sheet") return null;
  let app: number;
  let target: Target;
  if (kind === "request") {
    const row = await db
      .from("requests")
      .select("status,management_no,form_types!inner(kintone_app_id)")
      .eq("id", id!)
      .is("deleted_at", null)
      .eq("status", "registered")
      .maybeSingle();
    if (row.error) throw Error();
    if (!row.data) return null;
    app = (row.data.form_types as unknown as { kintone_app_id: number }).kintone_app_id;
    target = { key: `request:${id}`, requestId: id, issued: !!row.data.management_no };
  } else if (kind === "local" || kind === "application") {
    let category: string,
      issued = false;
    if (kind === "application") {
      // Approving an application creates a booking with the same id. Both
      // editors refer to the same handover, even during an interrupted sync.
      const row = await db
        .from("inventory_local_applications")
        .select("category")
        .eq("id", id!)
        .eq("status", "pending")
        .maybeSingle();
      if (row.error) throw Error();
      if (!row.data) return null;
      category = row.data.category;
    } else {
      const [row, job] = await Promise.all([
        db
          .from("inventory_local_bookings")
          .select("booking_status,item_name_master!inner(category)")
          .eq("id", id!)
          .is("cancelled_at", null)
          .maybeSingle(),
        db.from("inventory_local_shipping_jobs").select("management_no").eq("booking_id", id!).maybeSingle(),
      ]);
      if (row.error || job.error) throw Error();
      if (!row.data) return null;
      category = (row.data.item_name_master as unknown as { category: string }).category;
      issued = row.data.booking_status === "registered" && !!job.data?.management_no;
    }
    const [business, grant] = await Promise.all([
      db
        .from("inventory_business_settings")
        .select("category")
        .eq("category", category)
        .eq("public_slug", "ryogames")
        .eq("shipping_enabled", true)
        .maybeSingle(),
      isMaster(admin)
        ? null
        : db
            .from("admin_user_categories")
            .select("category")
            .eq("admin_user_id", adminId)
            .eq("category", category)
            .maybeSingle(),
    ]);
    if (business.error || grant?.error) throw Error();
    if (!business.data || (grant && !grant.data)) return null;
    return { key: `local:${id}`, issued };
  } else if (kind === "hold" || kind === "sheet") {
    const row = await db
      .from("dsp_draft_targets")
      .select("category,target_key")
      .eq("booking_key", key)
      .eq("active", true)
      .maybeSingle();
    if (row.error) throw Error();
    if (!row.data) return null;
    app = row.data.category === "allmight" ? 10 : row.data.category === "tezukuru" ? 49 : 0;
    target = { key: row.data.target_key, issued: false };
  } else return null;
  if (![10, 49].includes(app)) return null;
  if (!isMaster(admin)) {
    const grant = await db
      .from("admin_user_businesses")
      .select("form_types!inner(kintone_app_id)")
      .eq("admin_user_id", adminId)
      .eq("form_types.kintone_app_id", app)
      .limit(1);
    if (grant.error) throw Error();
    if (!grant.data?.length) return null;
  }
  return target;
}
