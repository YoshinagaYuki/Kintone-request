import { createAdminClient } from "@/lib/supabase/admin";
import { inventoryAccess } from "@/lib/inventory/access";
import { dspBody, dspJson } from "@/lib/dsp/server";
import { messageTarget } from "@/lib/dsp/admin-target";

export const dynamic = "force-dynamic";
const denied = () => dspJson({ error: "この案件を担当する管理者が、共有事項を編集できます。" }, 403);
const stale = () =>
  dspJson({ error: "共有事項が更新されました。入力をコピーしてから最新の内容を読み込んでください。" }, 409);
export async function GET(req: Request) {
  try {
    const access = await inventoryAccess();
    if ("error" in access) return denied();
    const db = createAdminClient();
    const target = await messageTarget(db, access.admin, new URL(req.url).searchParams.get("key"));
    if (!target) return denied();
    const result = target.requestId
      ? await db.from("dsp_request_messages").select("message").eq("request_id", target.requestId).single()
      : await db.from("dsp_messages").select("message").eq("booking_key", target.key).maybeSingle();
    if (result.error) throw Error();
    return dspJson({ message: result.data?.message ?? "", issued: target.issued });
  } catch {
    return dspJson({ error: "共有事項を読み込めませんでした。" }, 503);
  }
}

export async function POST(req: Request) {
  try {
    const access = await inventoryAccess();
    if ("error" in access) return denied();
    const body = await dspBody(req, 24000);
    if (
      !body ||
      typeof body.message !== "string" ||
      body.message.length > 2000 ||
      typeof body.before !== "string" ||
      body.before.length > 10000 ||
      body.message.includes("\0")
    )
      return dspJson({ error: "共有事項は2,000文字以内で入力してください。" }, 400);
    const db = createAdminClient();
    const target = await messageTarget(db, access.admin, body.key);
    if (!target) return denied();
    const message = body.message.trim();
    const result = await db.rpc("dsp_set_message", {
      p_key: target.key,
      p_expected: body.before,
      p_message: message,
      p_actor: access.admin.auth_user_id,
    });
    if (result.error?.message.includes("dsp_stale")) return stale();
    if (result.error) throw Error();
    return dspJson({ message, issued: target.issued });
  } catch {
    return dspJson({ error: "共有事項を保存できませんでした。再度お試しください。" }, 503);
  }
}
