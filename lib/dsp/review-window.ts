import type { ContactReview } from "./contact-review";

export function reviewWindow(rows: ContactReview[], today: string, past: boolean) {
  const included = rows.flatMap((r) => {
    const legs = r.legs.flatMap((leg) => {
      const dates = past ? leg.dates : leg.dates.filter((date) => date >= today);
      return dates.length || !leg.dates.length ? [{ ...leg, dates }] : [];
    });
    if (!legs.length) return [];
    const date = legs.flatMap((l) => l.dates).sort()[0] || "";
    return [{ ...r, legs, date }];
  });
  const missing = included.filter((r) => r.mail !== "ready");
  const incomplete = included.filter((r) => r.legs.some((l) => l.missing));
  const issues = included.filter((r) => r.mail !== "ready" || r.legs.some((l) => l.missing));
  issues.sort(
    (a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number, "ja", { numeric: true }),
  );
  return { total: included.length, missing: missing.length, incomplete: incomplete.length, issues };
}
