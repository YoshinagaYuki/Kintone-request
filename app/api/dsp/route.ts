import {
  dspAccess,
  dspBody,
  dspJson,
  conflict,
  invalidLink,
  listDspCases,
  projectCase,
  settingsTemplates,
} from "@/lib/dsp/server";
import { type DspSource, DspInputError, trackingChanges } from "@/lib/dsp/model";
import { dspListTag } from "@/lib/dsp/auth";
import { notifyClaims } from "@/lib/dsp/notifications";
import { DSP_KINDS, normalized } from "@/lib/dsp/shared";
import { sendMail } from "@/lib/mail/mailer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  try {
    const access = await dspAccess(req);
    if (!access) return invalidLink();
    const list = await listDspCases(access.db, access.settings);
    const tag = dspListTag(process.env.SUPABASE_SERVICE_ROLE_KEY!, list);
    // A matching tag is never an access credential. Validate the link before
    // comparing it, including on background refreshes and after rotation.
    const same = req.headers.get("if-none-match") === tag;
    const response = dspJson(same ? null : list);
    response.headers.set("ETag", tag);
    response.headers.set("X-Dsp-Checked-At", list.updated);
    return same ? new Response(null, { status: 304, headers: response.headers }) : response;
  } catch {
    return dspJson({ error: "配送情報を取得できませんでした。再度お試しください。" }, 503);
  }
}

export async function POST(req: Request) {
  try {
    const access = await dspAccess(req);
    if (!access) return invalidLink();
    const { db, settings } = access;
    const body = await dspBody(req);
    if (
      !body ||
      Object.keys(body).some((key) => !["id", "etag", "changes"].includes(key)) ||
      typeof body.id !== "string" ||
      !/^(allmight|tezukuru|ryogames)\.\d{1,20}$/.test(body.id) ||
      typeof body.etag !== "string"
    )
      return dspJson({ error: "案件の指定を確認してください。" }, 400);
    const [business, managementNo] = body.id.split(".");
    const current = await db
      .from("dsp_shipments")
      .select("*")
      .eq("business", business)
      .eq("management_no", managementNo)
      .limit(2);
    if (current.error) throw Error("Read failed");
    if (current.data?.length !== 1) return conflict();
    const source = current.data[0] as DspSource;
    const before = projectCase(source, settings);
    if (!before || body.etag !== before.etag) return conflict();
    const changes = trackingChanges(body.changes, before);
    if (!Object.keys(changes).length) return dspJson({ row: before, mail: {}, unchanged: true });
    const result = await db.rpc("dsp_save_tracking", {
      p_access_id: settings.access_id,
      p_settings_version: settings.version,
      p_case_key: source.case_key,
      p_source_stamp: source.source_stamp,
      p_revision: source.revision,
      p_delivery: changes.delivery ?? null,
      p_pickup: changes.pickup ?? null,
    });
    if (result.error?.message.includes("dsp_stale")) return conflict();
    if (result.error || !result.data) throw Error("Update failed");
    const row = projectCase({ ...source, ...changes, revision: result.data.revision }, settings)!;
    // The mailer only receives server-read slip contacts, never values in body.
    const mail = await notifyClaims(row, source.data, settingsTemplates(settings), result.data.claims, {
      send: sendMail,
      mark: async (id, state) => {
        const saved = await db
          .from("dsp_mail_log")
          .update({ state, updated_at: new Date().toISOString() })
          .eq("id", id)
          .eq("state", "sending")
          .select("id")
          .single();
        if (saved.error || !saved.data) throw Error("Mail status unavailable");
      },
    });
    for (const kind of DSP_KINDS) {
      const change = changes[kind];
      if (!change || mail[kind]) continue;
      if (!change.number || normalized(before[kind]?.number ?? "") === normalized(change.number))
        mail[kind] = "unchanged";
      else mail[kind] = settings[`${kind}_auto`] ? "duplicate" : "off";
    }
    return dspJson({ row, mail });
  } catch (e) {
    if (e instanceof DspInputError) return dspJson({ error: e.message }, 400);
    return dspJson({ error: "保存結果を確認できませんでした。最新情報を読み込んでください。" }, 503);
  }
}
