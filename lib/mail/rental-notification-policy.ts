import { parseEmailRecipients, parseApplicantRecipients } from "../email-recipients";

export const RENTAL_REQUIRED_CC = "rental-info@unity-corp.jp";
export function assignedStaffRecipient(
  name: string,
  staff: { name: string; email: string | null; is_active?: boolean; email_notify_enabled?: boolean }[],
) {
  const matches = staff.filter((s) => s.is_active !== false && s.name.trim() === name.trim());
  if (!name.trim() || matches.length !== 1) throw Error("弊社担当者氏名を担当者マスタの1名に特定できません");
  return staffAddress(matches[0].email ?? "");
}
function staffAddress(value: string) {
  const email = value.trim();
  const parsed = parseEmailRecipients(email);
  if (!parsed.ok || parsed.emails.length !== 1 || parsed.value !== email)
    throw Error("担当者マスタのメールアドレスが未登録・不正です");
  return email;
}

// Keep the applicant's primary To. If an extra To is also the assigned
// staff member, the staff CC takes precedence. Never send two copies.
export function rentalRecipients(addresses: string[], staffEmail?: string, applicantCc?: string) {
  const input = parseApplicantRecipients(addresses.join(", "), applicantCc);
  if (!input.ok) throw Error(input.error);
  const staff = staffEmail ? staffAddress(staffEmail) : "";
  const to = input.emails.filter(
    (email, index) =>
      email.toLowerCase() !== RENTAL_REQUIRED_CC &&
      (index === 0 || email.toLowerCase() !== staff.toLowerCase()),
  );
  if (!to.length) to.push(RENTAL_REQUIRED_CC);
  const seen = new Set(to.map((e) => e.toLowerCase()));
  const cc: string[] = [];
  for (const email of [RENTAL_REQUIRED_CC, staff, ...input.cc.split(", ")]) {
    const key = email.toLowerCase();
    if (email && !seen.has(key)) {
      cc.push(email);
      seen.add(key);
    }
  }
  return { to, cc };
}
