import type { KintoneRecord } from "./mapper";

// App 10, 49 and 11 use the same codes but have separate inbound and return dropdowns.
const legs = [
  {
    mode: "手配種別",
    label: "配送",
    day: "納品_日付",
    time: "納品_時間",
    required: "_inventory_delivery_required",
  },
  {
    mode: "集荷_手配種別",
    label: "集荷",
    day: "集荷_日付",
    time: "集荷_時刻",
    required: "_inventory_pickup_required",
  },
] as const;
type SavedRecord = Record<string, { value: unknown }>;

export function applyOmittedShipping(record: KintoneRecord, data: Record<string, unknown>) {
  for (const leg of legs) {
    if (data[leg.required] !== false) continue;
    record[leg.mode] = { value: "手配不要" };
    record[leg.day] = { value: "" };
    record[leg.time] = { value: "" };
  }
}

export function omittedShippingFromSource(source: SavedRecord) {
  return legs.filter((leg) => source[leg.mode]?.value === "手配不要");
}

export function assertOmittedShipping(expected: SavedRecord, saved: SavedRecord, appId: number) {
  for (const leg of omittedShippingFromSource(expected)) {
    if (saved[leg.mode]?.value !== "手配不要" || saved[leg.day]?.value || saved[leg.time]?.value) {
      throw Error(
        `kintone（App${appId}）に${leg.label}不要が反映されていません。手配種別・日付・時刻を確認してください。`,
      );
    }
  }
}
