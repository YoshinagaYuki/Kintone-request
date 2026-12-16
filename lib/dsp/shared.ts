export const DSP_BRANDS = {
  allmight: "オールマイト",
  tezukuru: "てずくーる",
  ryogames: "ЯyoGame'S",
} as const;
export const DSP_CARRIERS = { seino: "西濃運輸", sagawa: "佐川急便", jitbox: "JIT BOX" } as const;
export const DSP_KINDS = ["delivery", "pickup"] as const;
export const DSP_LABELS = { delivery: "配送", pickup: "集荷" } as const;
export type DspKind = (typeof DSP_KINDS)[number];
export type DspBusiness = keyof typeof DSP_BRANDS;
export type DspCarrier = keyof typeof DSP_CARRIERS | "";
export type DspTracking = { carrier: DspCarrier; number: string };
export type DspLeg = DspTracking & {
  dates: string[];
  items: string;
  byDate: { date: string; items: string }[];
  postal: string;
  address: string;
  person: string;
  phone: string;
  charter: boolean;
  time: string;
};
export type DspCase = {
  id: string;
  number: string;
  business: DspBusiness;
  store: string;
  delivery: DspLeg | null;
  pickup: DspLeg | null;
  message: string;
  etag: string;
};
export type DspList = {
  rows: DspCase[];
  conflicts?: number;
  auto: Record<DspKind, boolean>;
  updated: string;
};
export type DspSort = "number" | DspKind;
export type DspFilter = "all" | "untracked" | "delivery" | "pickup" | "messages";
export type DspSortState = { key: DspSort; ascending: boolean };
export function readCarrier(raw: string): DspCarrier {
  const label = raw.normalize("NFKC").replace(/\s/g, "").toLowerCase();
  if (label.includes("佐川") || label === "sagawa") return "sagawa";
  if (label.includes("西濃") || label === "seino") return "seino";
  return label.includes("jitbox") ? "jitbox" : "";
}
export const dspToday = (date = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(date);
export const dspDate = (iso: string, year = false) => {
  if (!iso) return "未定";
  const d = new Date(iso + "T00:00:00Z");
  return `${year ? iso.slice(0, 4) + "/" : ""}${d.getUTCMonth() + 1}/${d.getUTCDate()}（${"日月火水木金土"[d.getUTCDay()]}）`;
};
export const normalized = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\-ー−‐‑–―]/g, "");
export const needsNumber = (r: DspCase) => DSP_KINDS.some((k) => r[k] && !r[k].number);
export const itemsText = (r: DspCase) => r.delivery?.items || r.pickup?.items || "";
const numeric = new Intl.Collator("ja", { numeric: true });
export function compareDsp(a: DspCase, b: DspCase, sort: DspSortState): number {
  const direction = sort.ascending ? 1 : -1;
  const byNumber = numeric.compare(a.number, b.number) || a.id.localeCompare(b.id);
  if (sort.key === "number") return byNumber * direction;
  const left = a[sort.key]?.dates[0],
    right = b[sort.key]?.dates[0];
  if (!left || !right) return Number(!left) - Number(!right) || byNumber;
  return left.localeCompare(right) * direction || byNumber;
}
export function searchDsp(row: DspCase) {
  return [
    row.number,
    DSP_BRANDS[row.business],
    row.store,
    row.message,
    ...DSP_KINDS.flatMap((k) => {
      const l = row[k];
      return l
        ? [
            ...l.dates,
            l.postal,
            l.address,
            l.person,
            l.phone,
            l.items,
            l.number,
            l.carrier && DSP_CARRIERS[l.carrier],
          ]
        : [];
    }),
  ]
    .map(normalized)
    .join(" ");
}
export type DspEvent = { kind: DspKind; row: DspCase };
export function eventsByDate(rows: DspCase[]) {
  const events = new Map<string, DspEvent[]>();
  for (const row of rows)
    for (const kind of DSP_KINDS)
      for (const date of row[kind]?.dates ?? []) {
        const list = events.get(date) ?? [];
        list.push({ row, kind });
        events.set(date, list);
      }
  return events;
}
export function visibleRow(row: DspCase, filter: DspFilter, date: string) {
  const matches = (k: DspKind) => !!row[k] && (!date || !!row[k]?.dates.includes(date));
  if (date && !DSP_KINDS.some(matches)) return false;
  switch (filter) {
    case "messages":
      return !!row.message;
    case "untracked":
      return DSP_KINDS.some((k) => matches(k) && !row[k]?.number);
    case "all":
      return true;
    default:
      return matches(filter);
  }
}
export function monthGrid(month: string) {
  const first = new Date(month + "-01T00:00:00Z");
  const offset = (first.getUTCDay() + 6) % 7;
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((last + offset) / 7) * 7 }, (_, i) =>
    new Date(+first + (i - offset) * 86400000).toISOString().slice(0, 10),
  );
}
export function moveMonth(month: string, diff: number) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + diff);
  return date.toISOString().slice(0, 7);
}
