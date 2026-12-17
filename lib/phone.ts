import parsePhoneNumber from "libphonenumber-js/core";
import metadata from "libphonenumber-js/metadata.min.json";

/** Format one complete domestic number locally. Never drop digits, extensions or notes. */
export function formatPhoneNumber(phone: string | null | undefined, _address?: string | null): string {
  const original = phone ?? "";
  const text = original.normalize("NFKC").trim();
  if (!/^[0-9() \t‐‑‒–—―−ー-]+$/.test(text)) return original;
  const digits = text.replace(/\D/g, "");
  if (!/^0[1-9]\d{8,9}$/.test(digits)) return original;
  // The first ten digits of a mobile or IP number are still an incomplete input.
  if (/^0[5-9]0/.test(digits) && digits.length !== 11) return original;
  const number = parsePhoneNumber(digits, "JP", metadata);
  if (!number?.isValid()) return original;
  const formatted = number.formatNational();
  return formatted.includes("-") && formatted.replace(/-/g, "") === digits ? formatted : original;
}
