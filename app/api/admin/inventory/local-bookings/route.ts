import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { readInventoryRows } from "@/lib/inventory/read-pages";
import {internalLocalHold, inventoryApplicant} from "@/lib/inventory/applicant-mode";
import { adminLocalBooking } from '@/lib/inventory/admin-reservation';
import { NextResponse } from "next/server";
import { canManageCategory } from "@/lib/inventory/local-access";
import { inventoryAccess } from "@/lib/inventory/access";
import { isCustomCategory, localBookingInput, type LocalBooking } from "@/lib/inventory/custom-category";
import { adaptLocalSharedForm } from "@/lib/inventory/local-shared-form";
import { bookingLines } from "@/lib/inventory/local-equipment";
import { localHandoffs } from "@/lib/inventory/local-slots";
import { localCalendarEdit } from "@/lib/inventory/local-calendar-edit";
import { allocateLocalLines, localAllocationChoices, localEnd } from "@/lib/inventory/local-allocation";
import { loadLocalBookings } from "@/lib/inventory/local-data-server";
import { sameLocalPayload } from "@/lib/inventory/local-business";
import { syncLocalShipping } from "@/lib/inventory/local-shipping-server";
import { sendLocalApplicationMail } from "@/lib/inventory/local-mail-server";
export async function POST(req: Request) {
  const a = await inventoryAccess();
  if ("error" in a) return NextResponse.json({ error: a.error }, { status: a.status });
  try {
    const body = await req.json(),
      clock = await a.db.from("inventory_change_clock").select("version").eq("id", 1).single();
    if (clock.error) throw Error("在庫を確認できません");
    let base: LocalBooking | undefined;
    const before = await a.db.from("inventory_local_bookings").select("*").eq("id", body.id).maybeSingle();
    if (before.error) throw Error("予定を確認できません");
    base = before.data ?? undefined;
    if (!base && body.shared_payload && body.source_application_id) {
      const app = await a.db
        .from("inventory_local_applications")
        .select("id,payload,review_revision")
        .eq("id", body.source_application_id)
        .eq("status", "pending")
        .single();
      if (!app.data || app.data.id !== body.id) throw Error("未承認の申請を取得できません");
      if (app.data.review_revision !== body.review_revision)
        return NextResponse.json(
          { error: "申請が更新されています。最新の内容を開き直してください。" },
          { status: 409 },
        );
      base = { ...app.data.payload, id: body.id, revision: 0, source_application_id: app.data.id };
    }
    let adapted = body;
    if (!body.calendar && !body.shared_payload) throw Error("最新の予定編集画面から保存してください。");
    const rootId = base?.item_id ?? body.item_id;
    const root = await a.db.from("item_name_master").select("category,is_active").eq("id", rootId).single();
    if (!root.data || !isCustomCategory(root.data.category) || (!root.data.is_active && !base?.revision))
      throw Error("有効な事業の商品を選択してください");
    const category = root.data.category;
    const review = !!base?.source_application_id && !base.revision;
    if (body.source_application_id && base?.source_application_id !== body.source_application_id)
      throw Error("申請の参照先を確認してください。");
    if (!base && !body.shared_payload) throw Error("在庫確保から新規の予定を作成してください。");
    if (body.booking_status === "registered" && !base?.revision && !review)
      throw Error("申請を確認してください。");
    if (
      (review || body.booking_status === "registered" || base?.booking_status === "registered") &&
      !(await canManageCategory(a.admin, category))
    )
      return NextResponse.json(
        { error: "この事業を担当する管理者のみ登録・編集できます。" },
        { status: 403 },
      );
    if (
      base?.revision &&
      base.booking_status === "registered" &&
      body.booking_status &&
      body.booking_status !== "registered"
    )
      throw Error("本登録済みの申請を仮押さえには戻せません。");
    const [catalog, context, existing] = await Promise.all([
      readInventoryRows(() => a.db.from("item_name_master").select("id,name,is_active,unit_number_start").eq("category", category).order("id")),
      readCalendarContext(a.db, ["repairs", "stocks", "plans", "staff"]),
      loadLocalBookings(a.db, category),
    ]);
    if (catalog.error || context.error) throw Error("在庫情報を取得できません");
    const { staff, stocks, plans } = context.data;
    if (body.calendar) {
      if (!base?.revision || body.shared_payload || body.revision !== base.revision)
        throw Error("予定が変更されています。最新の在庫を確認してください。");
      adapted = localCalendarEdit(base, body.calendar, staff, existing);
    }
    if (body.shared_payload) {
      if (!base) throw Error("保存済みの申請を取得できません");
      const payload = body.booking_status === "registered" && internalLocalHold(base)
        ? { ...body.shared_payload, applicant_name: inventoryApplicant(a.admin).operatorName }
        : body.shared_payload;
      adapted = {
        ...adaptLocalSharedForm(payload, catalog.data ?? [], staff, base),
        id: body.id,
        revision: body.revision,
        booking_status: body.booking_status ?? base.booking_status,
      };
    }
    const b = localBookingInput(adapted),
      lines = bookingLines(b);
    if (
      lines.some(
        (l) =>
          !catalog.data?.some(
            (i) =>
              i.id === l.item_id &&
              (i.is_active ||
                (bookingLines(base ?? b).some((old) => old.item_id === i.id) && !!base?.revision)),
          ),
      )
    )
      throw Error("有効な貸出商品を選択してください");
    if (base?.revision && body.revision !== base.revision)
      throw Error("別の画面で変更されています。画面を更新してください");
    // A note or monetary edit must not change physical assignments. All allocations use the same clock-guarded transaction.
    const physicalChanged =
      !base ||
      !base.revision ||
      !sameLocalPayload(bookingLines(base), lines) ||
      ["start_date", "end_date", "delivery_date", "pickup_date", "occupied_from", "occupied_to"].some(
        (k) => !sameLocalPayload((base as any)[k], (b as any)[k]),
      );
    if (base && (base.hidden_slots?.length || base.transport?._copy) && body.shared_payload) {
      const ids = (v: LocalBooking) => bookingLines(v).flatMap((l) => Array(l.quantity).fill(l.item_id));
      if (!sameLocalPayload(ids(base), ids(b)))
        throw Error("非表示の予定や延長分の商品構成は、在庫表で該当する機器を選んで変更してください。");
    }
    const choices = localAllocationChoices(
      lines,
      body.shared_payload ? undefined : adapted.equipment_lines,
      !!body.shared_payload,
    );
    if (b.quantity > 5 && b.quantity > (base?.quantity ?? 0))
      throw Error("申請1件につき5台までです。5台ごとに分けて登録してください。");
    if (physicalChanged || (!body.shared_payload && choices.some((l) => l.numbers.includes("auto")))) {
      const items = (catalog.data ?? []).map((i) => ({
        ...i,
        ...stocks.find((s) => s.item_id === i.id),
        repairs: context.data.repairs.filter((r) => r.item_id === i.id),
      schedule: plans.filter((s) => s.item_id === i.id),
      }));
      b.equipment_lines = allocateLocalLines(
        lines,
        choices,
        items,
        existing.filter((row) => row.id !== b.id).map(row => body.calendar ? adminLocalBooking(row) : row),
        b.occupied_from ?? b.delivery_date ?? b.start_date,
        localEnd({ ...b, extension_possible: base?.extension_possible }),
        base?.hidden_slots,
        { ...b, extension_possible: base?.extension_possible, hidden_slots: base?.hidden_slots },
      );
    }
    if (b.equipment_lines.length)
      b.unit_numbers = b.equipment_lines.length === 1 ? b.equipment_lines[0].numbers : [];
    if (base?.revision && physicalChanged) {
      const before = localHandoffs(existing);
      const after = localHandoffs(existing.map((r) => (r.id === b.id ? { ...r, ...b } : r)));
      for (const [source, slots] of before)
        for (const [index, child] of slots) {
          if ((source === b.id || child.id === b.id) && after.get(source)?.get(index)?.id !== child.id)
            throw Error(
              "店頭で継続利用する機器があります。番号の変更は「機器番号の入れ替え」からまとめて行ってください。",
            );
        }
    }
    const { revision, ...fields } = b;
    const saved = review
      ? await a.db.rpc("register_local_review", {
          p_data: fields,
          p_expected: clock.data.version,
          p_review_revision: body.review_revision,
        })
      : await a.db.rpc("save_local_shared_booking", {
          p_data: fields,
          p_revision: revision,
          p_expected: clock.data.version,
        });
    if (saved.error) {
      if (revision === 0) {
        const prior = await a.db.from("inventory_local_bookings").select("*").eq("id", b.id).single();
        if (
          prior.data &&
          !prior.data.cancelled_at &&
          prior.data.created_by === a.admin.auth_user_id &&
          Object.entries(fields).every(([k, v]) => sameLocalPayload(prior.data[k], v))
        )
          return finish(b.id, review ? b.source_application_id : null);
      }
      return NextResponse.json(
        { error: "在庫・予定が更新されています。画面を更新して再度確認してください" },
        { status: 409 },
      );
    }
    return finish(b.id, review ? b.source_application_id : null);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "保存できませんでした" },
      { status: 400 },
    );
  }
}
export function DELETE() {
  // Old tabs must never turn "予定だけ削除" into a whole-booking cancellation.
  return NextResponse.json(
    { error: "削除方法が更新されました。在庫表を開き直して、対象の機器を選び直してください。" },
    { status: 409 },
  );
}
async function finish(id: string, approvedApplication?: string | null) {
  try {
    await syncLocalShipping(id);
    // A later correction, unit switch or cancellation is never an approval.
    if (approvedApplication) await sendLocalApplicationMail(approvedApplication, "approval");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({
      ok: true,
      syncWarning: e instanceof Error ? e.message : "配送連携に失敗しました",
    });
  }
}
