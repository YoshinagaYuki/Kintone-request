import { equipmentLabel } from "./allmight-fmt";
import { addDays, validDate } from "./inventory/gantt";
import type { ReviewState } from "./staff-review/model";
import type { RequestStatus } from "../types/request";

export type Arrangement = "arranged" | "missing" | "none" | "unknown" | "restricted";
export type Arrangements = Record<"delivery" | "pickup", Arrangement>;
export type DispatchRow = {
  id: string;
  brand: string;
  category: string | null;
  status: RequestStatus;
  management_no: string | null;
};
export type BoardRecord = DispatchRow & {
  staff_review_state: ReviewState | null;
  created_at: string;
  form_type_name: string;
  applicant_name: string | null;
  applicant_email: string | null;
  store_name: string | null;
  staff_name: string | null;
  summary: Record<string, unknown> | null;
};
export type RequestListRow = Omit<BoardRecord, "summary" | "category"> & {
  contents: string[];
  period: string[];
};

const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");
function date(value: unknown) {
  const raw = clean(value).replaceAll("/", "-");
  return validDate(raw) ? raw : "";
}

// Names and quantities are the agreed application items, independent of rates or transport slots.
export function boardSummary(brand: string, data: Record<string, unknown> | null) {
  const d = data ?? {};
  const counts = new Map<string, number>();
  function add(raw: unknown, quantity: unknown = 1) {
    const name = clean(raw);
    const n = Number(quantity);
    if (name && Number.isSafeInteger(n) && n > 0) counts.set(name, (counts.get(name) ?? 0) + n);
  }
  let start = date(d["利用開始日"]) || date(d.start);
  let end = date(d["利用最終日"]) || date(d.end);
  if (brand === "tezukuru") {
    const delivery = date(d["配送日付"]),
      pickup = date(d["集荷日付"]);
    start = date(d._inventory_usage_start) || start || (delivery ? addDays(delivery, 1) : "");
    end = date(d._inventory_usage_end) || end || (pickup ? addDays(pickup, -1) : "");
    for (let i = 1; i <= 10; i++) {
      const qty = d["数量" + i];
      add(d["コンテンツ" + i], qty == null || qty === "" ? 1 : qty);
    }
    if (Array.isArray(d._inventory_rental_items) && d._inventory_rental_items.length) {
      for (const item of d._inventory_rental_items) add(item?.name, item?.quantity);
    } else if (Array.isArray(d._inventory_kit_names)) {
      for (const name of d._inventory_kit_names) add(name);
    }
    if (!counts.size && clean(d["レンタルプラン"])) add(d["レンタルプラン"]);
  } else if (Array.isArray(d.items)) {
    for (const item of d.items) add(item?.name, item?.quantity);
  } else {
    for (let i = 1; i <= 5; i++) add(d[equipmentLabel(i)]);
  }
  return { start, end, contents: [...counts].map(([name, n]) => name + " × " + n.toLocaleString("ja-JP")) };
}

export function toListRow({ summary, category: _category, ...row }: BoardRecord): RequestListRow {
  const { contents, start, end } = boardSummary(row.brand, summary);
  // Keep all product/form parsers server-side, and each date and its weekday together.
  return { ...row, contents, period: usagePeriod(start, end).split(" 〜 ") };
}

const weekdays = "日月火水木金土";
export function usageDate(iso: string, omitYear = false) {
  if (!validDate(iso)) return "未設定";
  const value = (omitYear ? iso.slice(5) : iso).replaceAll("-", "/");
  return value + "（" + weekdays[new Date(iso + "T00:00:00Z").getUTCDay()] + "）";
}

export function usagePeriod(start: string, end: string) {
  if (!start && !end) return "利用期間未設定";
  if (start === end) return usageDate(start);
  if (start && end && start > end) return "日程要確認";
  return usageDate(start) + " 〜 " + usageDate(end, start.slice(0, 4) === end.slice(0, 4));
}
