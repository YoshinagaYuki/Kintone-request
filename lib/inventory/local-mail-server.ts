import "server-only";
import { notifyNewRequest } from "../notify/notify";
import { createAdminClient } from "../supabase/admin";
import { sendMail } from "../mail/mailer";

export async function sendLocalApplicationMail(id: string, kind: "application" | "approval") {
  const db = createAdminClient(),
    application = await db
      .from("inventory_local_applications")
      .select("payload,category")
      .eq("id", id)
      .single();
  if (!application.data) return;
  const p = application.data.payload;
  let staffId = p.staff_id;
  let number = "";
  if (kind === "approval") {
    const booking = await db
      .from("inventory_local_bookings")
      .select(
        "id,staff_id,external_staff_name,details,start_date,end_date,store_name,cancelled_at,booking_status",
      )
      .eq("source_application_id", id)
      .single();
    if (!booking.data || booking.data.cancelled_at || booking.data.booking_status !== "registered") return;
    const job = await db
      .from("inventory_local_shipping_jobs")
      .select("status,management_no")
      .eq("booking_id", booking.data.id)
      .single();
    if (job.data?.status !== "succeeded") return;
    number = job.data.management_no;
    staffId = booking.data.external_staff_name ? null : booking.data.staff_id;
    p.store_name = booking.data.store_name;
    p.details = booking.data.details;
    p.start_date = booking.data.start_date;
    p.end_date = booking.data.end_date;
  }
  if (!p.details?.applicant_email) return;
  const [brand, staff] = await Promise.all([
    db.from("item_categories").select("name").eq("code", application.data.category).single(),
    staffId
      ? db.from("staff_members").select("email").eq("id", staffId).eq("is_active", true).maybeSingle()
      : null,
  ]);
  const inserted = await db.from("inventory_local_mail").insert({ application_id: id, kind });
  if (inserted.error && inserted.error.code !== "23505") return;
  const claimed = await db
    .from("inventory_local_mail")
    .update({ status: "sending", updated_at: new Date().toISOString() })
    .eq("application_id", id)
    .eq("kind", kind)
    .eq("status", "queued")
    .select("application_id");
  if (!claimed.data?.length) return;
  const approved = kind === "approval",
    result = await sendMail({
      to: p.details.applicant_email,
      rental: { applicantCc: p.details.applicant_cc, staffEmail: staff?.data?.email || undefined },
      subject: `【${brand.data?.name ?? "レンタル管理"}】${approved ? "貸出内容が確定しました" : "申請を受け付けました"}`,
      text: `${p.details.applicant_name} 様\n\n${approved ? "貸出内容が確定しました。" : "申請を受け付けました。担当者が確認後、ご案内します。この時点では在庫確保・貸出確定ではありません。"}\n\n${number ? "管理番号：" + number + "\n" : ""}店舗・イベント：${p.store_name}\n利用期間：${p.start_date}〜${p.end_date}\n\n内容についてのご相談は弊社担当者へご連絡ください。`,
    });
  await db
    .from("inventory_local_mail")
    .update({ status: result.sent ? "sent" : "failed", updated_at: new Date().toISOString() })
    .eq("application_id", id)
    .eq("kind", kind)
    .eq("status", "sending");
}

export async function notifyLocalApplication(id: string) {
  const db = createAdminClient();
  const app = await db
    .from("inventory_local_applications")
    .select("category,payload,created_at")
    .eq("id", id)
    .single();
  if (!app.data) return;
  const [brand, setting, staff] = await Promise.all([
    db.from("item_categories").select("name").eq("code", app.data.category).single(),
    db.from("inventory_business_settings").select("public_slug").eq("category", app.data.category).single(),
    db.from("staff_members").select("name").eq("id", app.data.payload.staff_id).maybeSingle(),
  ]);
  const p = app.data.payload;
  await notifyNewRequest({
    formTypeId: app.data.category,
    formTypeName: brand.data?.name ?? "レンタル管理",
    applicantName: p.details?.applicant_name ?? "",
    agencyName: p.details?.company ?? "",
    boothName: p.store_name ?? "",
    deliveryDate: p.delivery_date ?? "",
    pickupDate: p.pickup_date ?? "",
    submittedAt: app.data.created_at,
    adminUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? "https://kintone-request.vercel.app"}/admin/businesses/${setting.data?.public_slug ?? ""}`,
    staffNameInput: staff.data?.name ?? "",
    skipStaffNotification: true,
  });
}
