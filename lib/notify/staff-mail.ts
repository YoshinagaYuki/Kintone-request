import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendRequestNotificationMail } from "./request-mail";
import { assignedStaffRecipient, RENTAL_REQUIRED_CC } from "@/lib/mail/rental-notification-policy";
import { newRequestSubject, newRequestBody } from "./new-request-mail-content";
import type { NewRequestNotification } from "./notify";
// For a missing / ambiguous staff member or a staff copy already included
// in the receipt, the list still receives the internal management link.
export async function sendStaffNewRequestMail(n: NewRequestNotification): Promise<void> {
  const db = createAdminClient();
  let to = RENTAL_REQUIRED_CC;
  if (!n.skipStaffNotification) {
    try {
      const result = await db.from("staff_members").select("name,email,is_active").eq("is_active", true);
      if (result.error) throw Error("担当者マスタを取得できませんでした");
      to = assignedStaffRecipient(n.staffNameInput ?? "", result.data ?? []);
    } catch (error) {
      console.error("[staff-mail] 担当者を特定できないためメーリスのみに通知します");
      if (n.requestId)
        await db
          .from("request_histories")
          .insert({
            request_id: n.requestId,
            action: "email_failed",
            actor: "system",
            detail: {
              kind: "assigned_staff_notice",
              error: error instanceof Error ? error.message : "担当者通知に失敗しました",
            },
          });
    }
  }
  const sent = await sendRequestNotificationMail(n, {
    to,
    subject: newRequestSubject(n),
    text: newRequestBody(n),
  });
  if ("error" in sent) console.error("[staff-mail] 申請通知を送信できませんでした");
}
