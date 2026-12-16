import { dspMaster, dspJson, mapDspSources } from "@/lib/dsp/server";
import { reviewContacts } from "@/lib/dsp/contact-review";
import { dspToday } from "@/lib/dsp/shared";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const auth = await dspMaster();
    if (!auth) return dspJson({ error: "宛先の確認はマスター管理者のみ利用できます。" }, 403);
    const [result, memberships] = await Promise.all([
      mapDspSources(auth.db, reviewContacts),
      auth.db
        .from("admin_user_businesses")
        .select("form_types(kintone_app_id)")
        .eq("admin_user_id", auth.admin.id),
    ]);
    if (memberships.error) throw Error("Assignments unavailable");
    // Master access to sharing settings does not grant editing rights to App 10/49.
    // The request routes also re-check membership when opened and on save.
    const apps = new Set(
      memberships.data.flatMap((m) => [m.form_types].flat().map((f) => f?.kintone_app_id)),
    );
    const editable = ["ryogames"];
    if (apps.has(10)) editable.push("allmight");
    if (apps.has(49)) editable.push("tezukuru");
    return dspJson({ ...result, today: dspToday(), editable });
  } catch {
    return dspJson({ error: "連絡先の状態を読み込めませんでした。" }, 503);
  }
}
