import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";
import { getCurrentAdmin, isActiveAdmin, isMaster } from "../admin-users";
import { dspAllowed, dspEtag } from "./auth";
import { dspCase, type DspSource } from "./model";
import { DEFAULT_TEMPLATES, type DspTemplates } from "./notifications";
import { type DspList, type DspCase } from "./shared";

export type ServiceDb = ReturnType<typeof createAdminClient>;
export type DspSettings = {
  access_id: string;
  enabled: boolean;
  version: number;
  delivery_auto: boolean;
  pickup_auto: boolean;
  delivery_subject: string | null;
  pickup_subject: string | null;
  delivery_body: string | null;
  pickup_body: string | null;
};

export const dspJson = (value: unknown, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      Vary: "Authorization, Cookie",
    },
  });
export const invalidLink = () =>
  dspJson({ error: "この共有URLはご利用いただけません。管理者に最新のURLをご確認ください。" }, 403);
export const conflict = () =>
  dspJson(
    { error: "案件または送信設定が更新されました。最新の情報を読み込み、内容を確認してください。" },
    409,
  );

export async function dspMaster() {
  const admin = await getCurrentAdmin(await createClient());
  if (!isActiveAdmin(admin) || !isMaster(admin)) return null;
  return { admin, db: createAdminClient() };
}
export async function getDspSettings(db: ServiceDb) {
  const r = await db.from("dsp_settings").select("*").eq("singleton", true).single();
  if (r.error || !r.data) throw Error("DSP settings unavailable");
  return r.data as DspSettings;
}
export function settingsTemplates(s: DspSettings): DspTemplates {
  return {
    delivery: {
      subject: s.delivery_subject ?? DEFAULT_TEMPLATES.delivery.subject,
      body: s.delivery_body ?? DEFAULT_TEMPLATES.delivery.body,
      auto: s.delivery_auto,
    },
    pickup: {
      subject: s.pickup_subject ?? DEFAULT_TEMPLATES.pickup.subject,
      body: s.pickup_body ?? DEFAULT_TEMPLATES.pickup.body,
      auto: s.pickup_auto,
    },
  };
}
export async function dspAccess(req: Request) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer [A-Za-z0-9_-]{43}$/.test(auth)) return null;
  const db = createAdminClient(),
    settings = await getDspSettings(db);
  if (!dspAllowed(auth, process.env.SUPABASE_SERVICE_ROLE_KEY!, settings)) return null;
  return { db, settings };
}
export function projectCase(row: DspSource, settings: DspSettings) {
  return dspCase(row, dspEtag(process.env.SUPABASE_SERVICE_ROLE_KEY!, settings, row));
}

export async function listDspCases(db: ServiceDb, settings: DspSettings): Promise<DspList> {
  const { rows, conflicts } = await mapDspSources(db, (source) => projectCase(source, settings));
  return {
    rows,
    conflicts,
    auto: { delivery: settings.delivery_auto, pickup: settings.pickup_auto },
    updated: new Date().toISOString(),
  };
}

// Both master and external screens must agree on active, unambiguous shipments.
// Only the dedicated projection for each screen leaves the server.
export async function mapDspSources<T extends Pick<DspCase, "id">>(
  db: ServiceDb,
  project: (row: DspSource) => T | null,
) {
  const rows: T[] = [];
  const seen = new Set<string>(),
    conflicts = new Set<string>();
  const size = 500;
  // Stable keyset pagination avoids the Data API row cap and offset duplicates.
  let cursor = "";
  for (;;) {
    const result = await db
      .from("dsp_shipments")
      .select("*")
      .gt("case_key", cursor)
      .order("case_key")
      .limit(size);
    if (result.error || !result.data) throw Error("Delivery list unavailable");
    for (const source of result.data as DspSource[]) {
      const id = source.business + "." + source.management_no;
      if (seen.has(id)) conflicts.add(id);
      seen.add(id);
      const row = project(source);
      if (row) rows.push(row);
    }
    if (result.data.length < size) break;
    cursor = result.data.at(-1)!.case_key;
  }
  return {
    rows: conflicts.size ? rows.filter((r) => !conflicts.has(r.id)) : rows,
    conflicts: conflicts.size,
  };
}
export async function dspBody(req: Request, limit = 4096) {
  if (
    !req.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
    Number(req.headers.get("content-length") ?? 0) > limit
  )
    return null;
  const text = await req.text();
  if (text.length > limit) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}
