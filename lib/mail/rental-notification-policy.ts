import { parseEmailRecipients } from "../email-recipients";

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

// Applicant addresses have already passed the 20-address limit. The verified
// staff member is an independent recipient, not part of that allowance.
export function rentalRecipients(addresses: string[], staffEmail?: string) {
  const to = addresses.filter((a) => a.toLowerCase() !== RENTAL_REQUIRED_CC);
  if (staffEmail) {
    const staff = staffAddress(staffEmail);
    if (
      staff.toLowerCase() !== RENTAL_REQUIRED_CC &&
      !to.some((e) => e.toLowerCase() === staff.toLowerCase())
    )
      to.push(staff);
  }
  return to.length ? { to, cc: [RENTAL_REQUIRED_CC] } : { to: [RENTAL_REQUIRED_CC], cc: [] };
}
