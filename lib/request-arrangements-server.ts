import "server-only";
import { unstable_cache } from "next/cache";
import { isActiveAdmin, isMaster, type AdminUser } from "./admin-users";
import { createAdminClient } from "./supabase/admin";
import { findRecords } from "./kintone/client";
import type { Arrangements, DispatchRow } from "./request-board";
import {
  type Access,
  type BoardSource,
  both,
  canReadArrangement,
  indexSources,
  legacyStates,
  needsLegacyLookup,
  readLegacyStates,
  sourceStates,
} from "./request-arrangements";

type Service = ReturnType<typeof createAdminClient>;
async function grants(db: Service, admin: AdminUser): Promise<Access> {
  if (isMaster(admin)) return "master";
  const [apps, categories] = await Promise.all([
    db.from("admin_business_access").select("kintone_app_id").eq("admin_user_id", admin.id),
    db.from("admin_category_access").select("category").eq("admin_user_id", admin.id),
  ]);
  if (apps.error || categories.error) throw Error("権限の確認に失敗しました");
  return {
    apps: new Set(apps.data.map((r) => r.kintone_app_id)),
    categories: new Set(categories.data.map((r) => r.category)),
  };
}

// Cache only per-direction states, never raw waybills or customer information.
// All authorization and DSP overrides are evaluated for every read, outside this cache.
async function queryStates(app: number, numbers: string[]) {
  if (!numbers.length || numbers.length > 50 || numbers.some((n) => !/^\d{1,20}$/.test(n)))
    throw Error("管理番号を確認してください");
  const rows = await findRecords(
    app,
    `管理番号 in (${numbers.map((n) => '"' + n + '"').join(",")}) limit 500`,
    ["管理番号", "tracking_no_ship", "tracking_no_pickup"],
    AbortSignal.timeout(4500),
  );
  if (rows.length >= 500) throw Error("伝票を特定できません");
  return legacyStates(rows);
}
// A new minute gets a fresh read instead of serving the previous stale window first.
const batchStates = unstable_cache(
  (app: number, numbers: string[], _minute: number) => queryStates(app, numbers),
  ["request-board-shipments-v1"],
  { revalidate: 60 },
);

async function externalStates(sources: BoardSource[], refresh: boolean) {
  const failed = new Set<string>();
  async function readBatches(app: number, numbers: string[]) {
    const batches: Promise<Record<string, Arrangements>>[] = [];
    for (let i = 0; i < numbers.length; i += 50) {
      const chunk = numbers.slice(i, i + 50);
      const lookup = refresh
        ? queryStates(app, chunk)
        : batchStates(app, chunk, Math.floor(Date.now() / 60000));
      batches.push(
        lookup.catch(() => {
          // Do not fall back to a different application if the warehouse itself is unavailable.
          for (const number of chunk) failed.add(number);
          return Object.fromEntries(chunk.map((n) => [n, both("unknown")]));
        }),
      );
    }
    return Object.assign({}, ...(await Promise.all(batches))) as Record<string, Arrangements>;
  }
  const candidates = sources.filter(needsLegacyLookup);
  const latest = await readLegacyStates(
    candidates,
    Number(process.env.KINTONE_APP_ID_SHIPPING ?? 11),
    readBatches,
  );
  for (const s of candidates) if (failed.has(s.management_no)) latest.delete(s.case_key);
  return { latest, stale: failed.size > 0 };
}

// "rows" must come from the signed-in user's RLS-scoped request index. The privileged
// delivery view is never exposed to the browser, including for partially authorized staff.
export async function boardArrangements(admin: AdminUser | null, rows: DispatchRow[], refresh = false) {
  const states: Record<string, Arrangements> = {};
  const registered = rows.filter((r) => r.status === "registered" && r.management_no);
  if (!isActiveAdmin(admin) || !registered.length) return { states, stale: false };
  const db = createAdminClient();
  const access = await grants(db, admin);
  const approved = registered.filter((r) => canReadArrangement(r, access));
  for (const row of registered) states[row.id] = both("restricted");
  if (!approved.length) return { states, stale: false };
  const result = await db
    .from("rental_request_dispatch")
    .select("case_key,business,management_no,no_delivery,no_pickup,data,cached,delivery,pickup,rental_owned")
    .in("management_no", [...new Set(approved.map((r) => r.management_no!))])
    .limit(1000);
  if (result.error || result.data.length >= 1000) throw Error("伝票の取得に失敗しました");
  const byId = indexSources(approved, result.data as BoardSource[]);
  const { latest, stale } = await externalStates([...byId.values()], refresh);
  for (const r of approved) {
    const src = byId.get(r.id);
    states[r.id] = src ? sourceStates(src, latest.get(src.case_key)) : both("unknown");
  }
  return { states, stale };
}
