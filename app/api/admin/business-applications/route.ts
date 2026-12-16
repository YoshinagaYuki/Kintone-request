import { NextResponse } from "next/server";
import { inventoryAccess } from "@/lib/inventory/access";
import { canManageCategory } from "@/lib/inventory/local-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { adaptLocalSharedForm } from "@/lib/inventory/local-shared-form";
import { localBookingInput } from "@/lib/inventory/custom-category";
import { parseTransport } from "@/lib/inventory/shipping-policy";
const stale = () =>
  NextResponse.json({ error: "申請の状態が変わっています。申請詳細を開き直してください。" }, { status: 409 });

// Edits before approval never register a booking, assign a number or send email.
export async function PATCH(req: Request) {
  const a = await inventoryAccess();
  if ("error" in a) return NextResponse.json({ error: a.error }, { status: a.status });
  const body = await req.json().catch(() => null);
  if (typeof body?.id !== "string" || !/^[a-f0-9-]{36}$/.test(body.id))
    return NextResponse.json({ error: "申請を選択してください" }, { status: 400 });
  const read = await a.db
    .from("inventory_local_applications")
    .select("id,category,payload,review_revision")
    .eq("id", body.id)
    .eq("status", "pending")
    .maybeSingle();
  if (read.error || !read.data) return stale();
  const app = read.data;
  if (!(await canManageCategory(a.admin, app.category)))
    return NextResponse.json({ error: "この事業を担当する管理者のみ変更できます。" }, { status: 403 });
  if (body.review_revision !== app.review_revision) return stale();
  if (body.action === "reject") {
    const result = await a.db
      .from("inventory_local_applications")
      .update({ status: "rejected", reviewed_at: new Date().toISOString() })
      .eq("id", app.id)
      .eq("status", "pending")
      .eq("review_revision", app.review_revision)
      .select("id")
      .single();
    return result.error || !result.data ? stale() : NextResponse.json({ ok: true });
  }
  if (body.action !== "edit" || !body.shared_payload)
    return NextResponse.json({ error: "変更内容を確認してください。" }, { status: 400 });
  const [catalog, staff] = await Promise.all([
    a.db
      .from("item_name_master")
      .select("id,name")
      .eq("category", app.category)
      .eq("is_active", true)
      .is("archived_at", null),
    a.db.from("staff_members").select("id,name").eq("is_active", true),
  ]);
  if (catalog.error || staff.error)
    return NextResponse.json({ error: "商品・担当者情報を取得できませんでした。" }, { status: 503 });
  try {
    const input = body.shared_payload;
    const adapted = adaptLocalSharedForm(
      { ...input, transport: parseTransport(input.transport, { deferTime: true }) },
      catalog.data,
      staff.data,
      app.payload,
    );
    const { id, revision, ...payload } = localBookingInput({
      ...adapted,
      id: app.id,
      item_id: adapted.equipment_lines[0].item_id,
      booking_status: "hold",
      revision: 0,
      source_application_id: null,
    });
    const update = await createAdminClient()
      .from("inventory_local_applications")
      .update({ item_id: payload.item_id, payload, review_revision: app.review_revision + 1 })
      .eq("id", id)
      .eq("status", "pending")
      .eq("review_revision", app.review_revision)
      .select("id")
      .single();
    if (update.error || !update.data) return stale();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "入力内容を確認してください。" },
      { status: 400 },
    );
  }
}
