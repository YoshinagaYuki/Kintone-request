import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAdmin, isActiveAdmin } from "@/lib/admin-users";
import { splitRequestKeys } from "@/lib/rental-requests";
import { boardArrangements } from "@/lib/request-arrangements-server";
import type { DispatchRow } from "@/lib/request-board";

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length")) > 7000
  )
    return reply({ error: "対象の申請を確認してください" }, 400);
  const body = await req.text();
  let ids: unknown;
  let refresh = false;
  try {
    if (body.length <= 7000) {
      const data = JSON.parse(body);
      ids = data.ids;
      refresh = data.refresh === true;
    }
  } catch {}
  if (!splitRequestKeys(ids)) return reply({ error: "対象の申請を確認してください" }, 400);
  const db = await createClient();
  const admin = await getCurrentAdmin(db);
  if (!isActiveAdmin(admin)) return reply({ error: "ログインしてください" }, 403);
  try {
    const result = await db
      .from("rental_request_index")
      .select("id,brand,category,status,management_no")
      .in("id", ids as string[])
      .is("deleted_at", null)
      .eq("status", "registered");
    if (result.error) throw Error();
    return reply(await boardArrangements(admin, result.data as DispatchRow[], refresh));
  } catch {
    return reply({ error: "手配状況を取得できませんでした" }, 503);
  }
}
