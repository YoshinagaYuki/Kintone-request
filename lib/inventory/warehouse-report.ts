import type { DeliveryTracking } from "./delivery-tracking";
import { addDays, validDate } from "./gantt";
import { deliveryWeek, type DeliveryRow } from "./deliveries";
export function japanDate(timestamp?: string) {
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return "";
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date(timestamp));
}
const compact = (value: string) =>
  value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const label = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
export function warehouseReport(
  rows: DeliveryRow[],
  anchor: string,
  additionsOnly = false,
  filter?: { tracking: Record<string, DeliveryTracking>; today: string },
) {
  if (!validDate(anchor)) throw Error("対象週の日付を確認してください");
  const { monday } = deliveryWeek(anchor),
    sunday = addDays(monday, 6);
  const selected = [...rows]
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.managementNo.localeCompare(b.managementNo, "ja", { numeric: true }),
    )
    .filter((r) => r.date >= monday && r.date <= sunday)
    .map((row) => ({
      row,
      added: [
        ...new Set((row.createdAt ?? []).map(japanDate).filter((d) => d >= monday && d <= sunday)),
      ].sort(),
    }))
    .filter((r) => !additionsOnly || r.added.length);
  const uncertain: string[] = [];
  const included = selected.filter(({ row }) => {
    const n = row.managementNo.trim();
    const delivery = n && filter?.tracking[n];
    if (!delivery) return true;
    if (delivery.ambiguous) {
      uncertain.push(n);
      return true;
    }
    return !delivery.found || !delivery.number.trim();
  });
  const body = included
    .map(
      ({ row, added }) =>
        `${label(row.date)}（${"日月火水木金土"[new Date(`${row.date}T00:00:00Z`).getUTCDay()]}） 管理番号：${compact(row.managementNo) || "未発行"}｜納品先都道府県：${row.prefectures?.join("・") || "要確認"}${row.unconfirmed ? "【未確定】" : ""}\nコンテンツ：${row.contents.map((c) => `${compact(c.name)}×${c.quantity}`).join("、")}${added.length ? ` ※${added.map((d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`).join("・")}に追記` : ""}`,
    )
    .join("\n\n");
  const week =
    filter && filter.today >= monday && filter.today <= sunday
      ? "今週"
      : label(monday) + "〜" + label(sunday);
  const intro =
    week +
    "分の" +
    (additionsOnly ? "追記" : "") +
    "リストを送信いたします。\n※すでに配送の伝票番号が登録されている分は除いております。";
  const text = filter && body ? intro + "\n\n" + body : body;
  return {
    monday,
    sunday,
    count: included.length,
    text,
    excluded: selected.length - included.length,
    uncertain,
  };
}
