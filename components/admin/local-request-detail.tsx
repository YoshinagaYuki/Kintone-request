import { RequestOverview, sectionTone } from "./request-overview";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentAdmin, isActiveAdmin } from "@/lib/admin-users";
import { createClient } from "@/lib/supabase/server";
import { localRequestKey } from "@/lib/rental-requests";
import { canManageCategory } from "@/lib/inventory/local-access";
import { bookingLines } from "@/lib/inventory/local-equipment";
import type { LocalBooking } from "@/lib/inventory/custom-category";
import { RegistrationCard, RequestHeading, RequestEditHeading } from "./request-heading";
import { bookingLink } from "@/lib/inventory/booking-destination";
import { LocalDspHandover } from "./dsp-handover";
import { LocalApplicationActions } from "./local-application-actions";
import { LocalShippingRetry } from "./local-shipping-retry";
import { InventoryShipmentTracking } from "./inventory-shipment-tracking";
import { LocalRequestReview } from "./local-request-review";
import { RestoreButton } from "./restore-button";
import type { RequestStatus } from "@/types/request";

function Section({ title, rows }: { title: string; rows: [string, string | null | undefined][] }) {
  return (
    <section data-tone={sectionTone(title)} className="request-detail-section mt-6 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
      <h2 className="border-b bg-slate-50 px-4 py-3 text-sm font-semibold">{title}</h2>
      <dl className="divide-y divide-slate-100 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-[6.5rem_1fr] gap-3 px-4 py-3 sm:grid-cols-[10rem_1fr]">
            <dt className="text-slate-600">{label}</dt>
            <dd className="min-w-0 whitespace-pre-wrap break-words">{value || "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
export async function LocalRequestDetail({
  requestKey,
  mode = "detail",
}: {
  requestKey: string;
  mode?: "detail" | "edit" | "approve";
}) {
  const key = localRequestKey(requestKey);
  if (!key) notFound();
  const db = await createClient();
  const [admin, index, application, booking, job] = await Promise.all([
    getCurrentAdmin(db),
    db
      .from("rental_request_index")
      .select("id,form_type_name,status,management_no,staff_name,category,deleted_at")
      .eq("id", requestKey)
      .maybeSingle(),
    key.application
      ? db
          .from("inventory_local_applications")
          .select("id,payload,review_revision,status,category")
          .eq("id", key.id)
          .maybeSingle()
      : null,
    key.application
      ? null
      : db
          .from("inventory_local_bookings")
          .select("*")
          .eq("id", key.id)
          .is("cancelled_at", null)
          .maybeSingle(),
    key.application
      ? null
      : db.from("inventory_local_shipping_jobs").select("status").eq("booking_id", key.id).maybeSingle(),
  ]);
  if (!isActiveAdmin(admin)) notFound();
  if (index.error || application?.error || booking?.error || job?.error)
    return (
      <main role="alert" className="p-8">
        申請詳細を読み込めませんでした。
      </main>
    );
  if (application?.data?.status === "approved") redirect(`/admin/requests/local-${key.id}`);
  const row = index.data;
  if (!row || !row.category || !(booking?.data || application?.data)) notFound();
  const b: LocalBooking = application?.data
    ? {
        ...application.data.payload,
        id: key.id,
        source_application_id: key.id,
        revision: 0,
        review_revision: application.data.review_revision,
      }
    : booking?.data;
  const status = row.status as RequestStatus;
  const [canManage, catalog, staff] = await Promise.all([
    canManageCategory(admin, row.category),
    db.from("item_name_master").select("id,name,is_active").eq("category", row.category).order("sort_order"),
    mode === "detail"
      ? null
      : db.from("staff_members").select("id,name").eq("is_active", true).order("sort_order"),
  ]);
  if (catalog.error || staff?.error)
    return (
      <main className="p-8" role="alert">
        商品・担当者情報を取得できませんでした。
      </main>
    );
  const items = catalog.data.filter((i) => i.is_active || bookingLines(b).some((l) => l.item_id === i.id));
  const canEdit = canManage && !row.deleted_at && (status === "pending" || status === "registered");
  const detail = `/admin/requests/${requestKey}`;
  if (mode !== "detail") {
    if (!canEdit || (mode === "approve" && status !== "pending")) redirect(detail);
    return (
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-10">
        <RequestEditHeading
          brand={row.form_type_name}
          registered={status === "registered"}
          approving={mode === "approve"}
        />
        <LocalRequestReview
          key={requestKey}
          requestKey={requestKey}
          edit={mode === "edit"}
          data={{ booking: b, brand:row.form_type_name, category: row.category, items, staff: staff?.data ?? [] }}
        />
      </main>
    );
  }
  const schedule = bookingLink(row.category, b.id, b.delivery_date ?? b.start_date);
  const d = b.details;
  const price = (v: number | null | undefined) => (v == null ? "未設定" : v.toLocaleString("ja-JP") + "円");
  return (
    <main id="case-top" className="request-detail mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
      <RequestHeading
        brand={row.form_type_name}
        status={status}
        editHref={canEdit ? detail + "/edit" : undefined}
      />
      <RequestOverview store={b.store_name} staff={row.staff_name} number={row.management_no}
        products={bookingLines(b).map(l=>(items.find(i=>i.id===l.item_id)?.name??"商品名を確認")+" × "+l.quantity)}
        start={b.start_date} end={b.end_date} delivery={b.delivery_date||"手配なし"} pickup={b.pickup_date||"手配なし"}
        month={b.billing_month} shipping action={canEdit&&status==="pending"?"本登録へ":undefined}/>
      {row.deleted_at ? (
        <div className="mt-4 flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          この申請はゴミ箱にあります。{canManage && <RestoreButton requestId={requestKey} />}
        </div>
      ) : status === "registered" ? (
        <RegistrationCard
          number={row.management_no}
          schedule={schedule}
          synced={job?.data?.status === "succeeded"}
        >
          {job?.data?.status === "failed" && canManage && <LocalShippingRetry id={b.id} />}
        </RegistrationCard>
      ) : null}
      <div id="case-info" />
      {!!b.note && <Section title="お客様からの要望" rows={[["内容", b.note]]} />}
      <Section
        title="申請内容"
        rows={[
          ["取次店名", d?.company],
          ["店舗・会場", b.store_name],
          ["利用期間", b.start_date + " 〜 " + b.end_date],
          [
            "貸出商品",
            bookingLines(b)
              .map(
                (l) => (items.find((i) => i.id === l.item_id)?.name ?? "商品名を確認") + " × " + l.quantity,
              )
              .join("\n"),
          ],
          ["請求対象月", b.billing_month],
          ["機器代（税抜）", price(b.rental_amount)],
          ["配送費（税抜）", price(b.delivery_fee)],
        ]}
      />
      <div id="case-shipping" className="case-pair">
      {(["delivery", "pickup"] as const).map((kind) => {
        const date = b[`${kind}_date`],
          ship = kind === "delivery";
        const charter = (b.transport?.[`${kind}Arrangement`] ?? d?.[`${kind}_arrangement`]) === "charter";
        return (
          <Section
            key={kind}
            title={ship ? "配送" : "集荷"}
            rows={[
              [ship ? "納品日" : "集荷日", date || "手配なし"],
              [
                "手配",
                !date
                  ? null
                  : charter
                    ? "チャーター便 " + (b.transport?.[`${kind}Time`] || d?.[`${kind}_time`] || "")
                    : "通常配送",
              ],
              ["住所", [d?.[`${kind}_postal`], d?.[`${kind}_address`]].filter(Boolean).join(" ")],
              ["お名前", d?.[`${kind}_recipient`]],
              ["電話番号", d?.[`${kind}_phone`]],
            ]}
          />
        );
      })}
      </div>
      <div id="case-person" />
      <Section
        title="入力者情報"
        rows={[
          ["入力者", d?.applicant_name],
          ["電話番号", d?.applicant_phone],
          ["メールアドレス（To）", d?.applicant_email],
          ["メールアドレス（CC）", d?.applicant_cc],
          ["担当者", row.staff_name],
        ]}
      />
      <Section
        title="連絡先"
        rows={[
          ["伝票番号連絡先", d?.slip_to],
          ["CC", d?.slip_cc],
          ["緊急連絡先", [d?.emergency_name, d?.emergency_phone].filter(Boolean).join(" ")],
        ]}
      />
      {!row.deleted_at && status === "registered" && (
        <div className="mt-5 space-y-4">
          {canManage && <LocalDspHandover id={b.id} />}
          {canManage && row.management_no && <InventoryShipmentTracking bookingKey={`local:${b.id}`} />}
        </div>
      )}
      {canEdit && status === "pending" && (
        <div id="request-approval" className="mt-6 flex flex-wrap items-center gap-4">
          <Link
            href={detail + "/edit?approve=1"}
            className="rounded-lg bg-indigo-600 px-4 py-3 font-semibold text-white"
          >
            内容を確認して本登録
          </Link>
          <LocalApplicationActions id={b.id} revision={b.review_revision!} />
        </div>
      )}
    </main>
  );
}
