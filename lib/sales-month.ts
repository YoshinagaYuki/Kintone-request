// The sales month is independent of both the rental period and the following payment month.
export function salesMonth(value: unknown, reference = ""): string {
  const raw = String(value ?? "")
    .normalize("NFKC")
    .trim();
  if (/^20\d{2}-(0[1-9]|1[0-2])$/.test(raw)) return raw;
  const match = raw.match(/^(?:(20\d{2})年)?(0?[1-9]|1[0-2])(?:月(?:分)?)?$/);
  if (!match) return "";
  const m = Number(match[2]);
  let year = Number(match[1]);
  if (!year) {
    // Compatibility for pre-update drafts. Saved requests use the persisted sales_month.
    if (!/^20\d{2}-(0[1-9]|1[0-2])/.test(reference)) return "";
    const diff = m - Number(reference.slice(5, 7));
    year = Number(reference.slice(0, 4)) + (diff < -6 ? 1 : diff > 6 ? -1 : 0);
  }
  return year >= 2000 && year <= 2099 ? year + "-" + String(m).padStart(2, "0") : "";
}
export function salesLabel(value: string, reference = "") {
  const ym = salesMonth(value, reference);
  return ym ? ym.slice(0, 4) + "年" + Number(ym.slice(5)) + "月分" : "";
}
export function paymentMonth(value: string) {
  const ym = salesMonth(value);
  if (!ym) return "";
  const month = Number(ym.slice(5));
  return Number(ym.slice(0, 4)) + Number(month === 12) + "年" + ((month % 12) + 1) + "月";
}
