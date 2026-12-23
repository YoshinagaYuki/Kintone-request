/** Plain addresses only; never interpret display names or mail header syntax. */
export const MAX_RECIPIENTS = 20;
export const MAX_RECIPIENT_INPUT = 6000;
export function parseEmailRecipients(
  input: string,
): { ok: true; emails: string[]; value: string } | { ok: false; error: string } {
  if (input.length > MAX_RECIPIENT_INPUT)
    return { ok: false, error: "メールアドレスの入力が長すぎます。20件以内で入力してください。" };
  if (/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(input))
    return { ok: false, error: "メールアドレスに使用できない文字が含まれています。" };
  const parts = input
    .split(/[,，、;；\r\n]+/)
    .map((v) => v.trim())
    .filter(Boolean);
  if (!parts.length) return { ok: false, error: "入力者メールアドレスを入力してください。" };
  const emails: string[] = [],
    seen = new Set<string>();
  for (const [i, email] of parts.entries()) {
    if (
      email.length > 254 ||
      !/^[^\s@<>()\[\]:,;"\\]+@[^\s@<>()\[\]:,;"\\]+\.[^\s@<>()\[\]:,;"\\]+$/.test(email)
    )
      return { ok: false, error: `${i + 1}件目のメールアドレスの形式が正しくありません。` };
    const key = email.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      emails.push(email);
    }
  }
  if (emails.length > MAX_RECIPIENTS)
    return { ok: false, error: "メールアドレスは20件以内で入力してください。" };
  return { ok: true, emails, value: emails.join(", ") };
}

// The 20-address allowance is shared across both applicant lists. Staff and
// the internal mailing list are resolved separately, only on the server.
export function parseApplicantRecipients(input: string, ccInput: unknown) {
  const to = parseEmailRecipients(input);
  if (!to.ok) return to;
  if (ccInput != null && typeof ccInput !== "string")
    return { ok: false as const, error: "メールアドレス（CC）の形式を確認してください。" };
  const cc = ccInput?.trim() ? parseEmailRecipients(ccInput) : null;
  if (cc && !cc.ok) return { ok: false as const, error: "メールアドレス（CC） " + cc.error };
  const primary = new Set(to.emails.map((e) => e.toLowerCase()));
  const copies = (cc?.emails ?? []).filter((e) => !primary.has(e.toLowerCase()));
  if (to.emails.length + copies.length > MAX_RECIPIENTS)
    return { ok: false as const, error: "メールアドレスはTo・CC合計20件以内で入力してください。" };
  return { ...to, cc: copies.join(", ") };
}
