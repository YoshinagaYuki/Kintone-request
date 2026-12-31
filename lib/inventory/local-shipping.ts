import type { KintoneRecord } from "../kintone/mapper";
import type { LocalBooking } from "./custom-category";
import { localDetailsInput } from "./local-business";
export const LOCAL_EQUIPMENT_FIELDS = [
  "配送機器",
  "配送機器_0",
  "配送機器_1",
  "配送機器_2",
  "配送機器_3",
  "配送機器_4",
  "配送機器_5",
  "配送機器_6",
  "配送機器_7",
  "配送機器_8",
];
export function localShippingRecord(
  b: LocalBooking,
  managementNo: string,
  itemName: string,
  businessName: string,
  staffName: string,
  slotNames?: string[],
): KintoneRecord {
  if (!/^\d{1,20}$/.test(managementNo)) throw Error("管理番号を確認してください");
  const d = localDetailsInput(b.details),
    cancelled = !!b.cancelled_at || b.booking_status !== "registered";
  const record: KintoneRecord = {};
  const set = (k: string, v: unknown) => {
    record[k] = { value: String(v ?? "") };
  };
  set("管理番号", managementNo);
  set("イベント実施場所", b.store_name);
  set("文字列__1行__0", staffName);
  set("to_addr", d.slip_to);
  set("cc_addr", d.slip_cc);
  set("緊急連絡先", d.emergency_name);
  set("緊急連絡先_0", d.emergency_phone);
  for (const [i, code] of LOCAL_EQUIPMENT_FIELDS.entries())
    set(code, slotNames ? (slotNames[i] ?? "") : i < Math.min(b.quantity, 10) ? itemName : "");
  const tally = new Map<string, number>();
  if (slotNames?.length) for (const name of slotNames) tally.set(name, (tally.get(name) ?? 0) + 1);
  else tally.set(itemName, b.quantity);
  const equipment = [...tally].map(([name, n]) => `${name} × ${n}台`).join("、");
  set(
    "補足欄",
    `[rental-local:${b.id}]\n事業：${businessName}\n会社：${d.company}\n商品：${equipment}\n利用期間：${b.start_date}〜${b.end_date}${cancelled ? "\n【取消・手配不要】" : ""}`.replace(
      /\n/g,
      " / ",
    ),
  );
  for (const kind of ["delivery", "pickup"] as const) {
    const prefix = kind === "delivery" ? "納品" : "集荷",
      date = b[`${kind}_date`],
      required = !!date && !cancelled;
    set(`${prefix}_日付`, required ? date : "");
    set(
      kind === "delivery" ? "手配種別" : "集荷_手配種別",
      !required ? "手配不要" : d[`${kind}_arrangement`] === "charter" ? "チャーター便" : "通常配送",
    );
    set(
      kind === "delivery" ? "納品_時間" : "集荷_時刻",
      required && d[`${kind}_arrangement`] === "charter" ? d[`${kind}_time`] : "",
    );
    set(`${prefix}_住所`, date ? d[`${kind}_address`] : "");
    set(`${prefix}_担当者`, date ? d[`${kind}_recipient`] : "");
    set(`${prefix}_電話番号`, date ? d[`${kind}_phone`] : "");
    set(kind === "delivery" ? "郵便番号" : "郵便番号_0", date ? d[`${kind}_postal`] : "");
  }
  return record;
}
export function assertLocalShippingSaved(expected: KintoneRecord, saved: Record<string, { value: unknown }>) {
  for (const [key, field] of Object.entries(expected))
    if (String(saved[key]?.value ?? "") !== String(field.value ?? ""))
      throw Error(`配送管理の転記結果が一致しません（${key}）`);
}
