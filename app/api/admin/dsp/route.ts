import { randomUUID } from "node:crypto";
import {
  dspMaster,
  dspJson,
  dspBody,
  getDspSettings,
  settingsTemplates,
  type DspSettings,
} from "@/lib/dsp/server";
import { dspToken } from "@/lib/dsp/auth";
import { validateTemplates } from "@/lib/dsp/notifications";

export const dynamic = "force-dynamic";
const denied = () => dspJson({ error: "共有URLと通知の設定はマスター管理者のみ操作できます。" }, 403);
const stale = () =>
  dspJson({ error: "他の管理者が設定を更新しました。再読み込みしてから操作してください。" }, 409);
const publicSettings = (s: DspSettings) => ({
  enabled: s.enabled,
  version: s.version,
  templates: settingsTemplates(s),
});
export async function GET() {
  try {
    const access = await dspMaster();
    if (!access) return denied();
    const [settings, history] = await Promise.all([
      getDspSettings(access.db),
      access.db
        .from("dsp_mail_log")
        .select("id,management_no,kind,state,created_at")
        .order("created_at", { ascending: false })
        .limit(30),
    ]);
    if (history.error) throw Error();
    return dspJson({ ...publicSettings(settings), history: history.data });
  } catch {
    return dspJson({ error: "配送設定を読み込めませんでした。" }, 503);
  }
}
export async function POST(req: Request) {
  try {
    const access = await dspMaster();
    if (!access) return denied();
    const { db, admin } = access,
      body = await dspBody(req, 48000);
    if (!body || !Number.isSafeInteger(body.version))
      return dspJson({ error: "入力内容を確認してください。" }, 400);
    const current = await getDspSettings(db);
    if (body.version !== current.version) return stale();
    const patch: Record<string, unknown> = {
      version: current.version + 1,
      updated_at: new Date().toISOString(),
      updated_by: admin.auth_user_id,
    };
    switch (body.action) {
      case "link":
        if (!current.enabled) return stale();
        return dspJson({ token: dspToken(process.env.SUPABASE_SERVICE_ROLE_KEY!, current.access_id) });
      case "reissue":
      case "disable":
        if (body.confirm !== true) return dspJson({ error: "共有URLの変更を確認してください。" }, 400);
        patch.enabled = body.action === "reissue";
        patch.access_id = randomUUID();
        break;
      case "templates": {
        let t;
        try {
          t = validateTemplates(body.templates);
        } catch (e) {
          return dspJson({ error: (e as Error).message }, 400);
        }
        if (
          ((!current.delivery_auto && t.delivery.auto) || (!current.pickup_auto && t.pickup.auto)) &&
          body.confirm !== true
        )
          return dspJson({ error: "自動メールの送信開始を確認してください。" }, 400);
        Object.assign(patch, {
          delivery_auto: t.delivery.auto,
          delivery_subject: t.delivery.subject,
          delivery_body: t.delivery.body,
          pickup_auto: t.pickup.auto,
          pickup_subject: t.pickup.subject,
          pickup_body: t.pickup.body,
        });
        break;
      }
      default:
        return dspJson({ error: "操作を確認してください。" }, 400);
    }
    const result = await db
      .from("dsp_settings")
      .update(patch)
      .eq("singleton", true)
      .eq("version", body.version)
      .select("*")
      .maybeSingle();
    if (result.error) throw Error();
    if (!result.data) return stale();
    return dspJson(publicSettings(result.data));
  } catch {
    return dspJson({ error: "設定を保存できませんでした。再読み込みしてください。" }, 503);
  }
}
