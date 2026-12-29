import { trackingNumber } from "./legacy";
import { addDays, validDate } from "../inventory/gantt";
import { slotDelivery } from "../inventory/copy-delivery";
import { tezukuruKitNames } from "../inventory/business";
import { transportFromRequest } from "../inventory/shipping-record";
import { equipmentLabel } from "../allmight-fmt";
import {
  type ShipmentDirection,
  type ShipmentTracking,
  carrierTrackingLink,
} from "../inventory/shipment-tracking";
import {
  type DspBusiness,
  type DspCase,
  type DspKind,
  type DspLeg,
  type DspTracking,
  DSP_KINDS,
  DSP_CARRIERS,
  readCarrier,
} from "./shared";

/** Private server input. Never serialize a source row, an email or a template to DSP. */
export type DspSource = {
  case_key: string;
  source_stamp: string;
  business: DspBusiness;
  management_no: string;
  message: string;
  data: Record<string, unknown>;
  arrangement: Parameters<typeof transportFromRequest>[0];
  no_delivery: boolean;
  no_pickup: boolean;
  cached: ShipmentTracking | null;
  revision: number;
  delivery: ShipmentDirection | null;
  pickup: ShipmentDirection | null;
  tracked_at?: string | null;
};

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
type Product = {
  name: string;
  count: number;
  date: string;
  returnDate: string;
  delivery: boolean;
  pickup: boolean;
};
type ShippingSlot = {
  removed?: boolean;
  delivery?: boolean;
  pickup?: boolean;
  deliveryDate?: string;
  pickupDate?: string;
};
type DispatchPlan = Pick<DspSource, "data" | "business" | "no_delivery" | "no_pickup">;
function products(row: DispatchPlan) {
  const d = row.data;
  const local = row.business === "ryogames";
  const baseDate = str(d[local ? "delivery_date" : "配送日付"]);
  const returnDate = str(d[local ? "pickup_date" : "集荷日付"]);
  const canDeliver =
    !row.no_delivery && d._inventory_delivery_required !== false && !(Number(d._monthly_index) > 0);
  const canCollect = !row.no_pickup && d._inventory_pickup_required !== false;
  const slots = (d._dsp_slots ?? {}) as Record<string, ShippingSlot>;
  const handoffs = new Set<number>();
  const end =
    str(d._inventory_usage_end) ||
    str(d["利用最終日"]) ||
    (row.business === "tezukuru" && validDate(returnDate) ? addDays(returnDate, -1) : "");
  if (validDate(end) && Array.isArray(d._dsp_handoffs)) {
    const next = addDays(end, 1);
    for (const transfer of d._dsp_handoffs) {
      const start =
        str(transfer?.start) ||
        (row.business === "tezukuru" && validDate(transfer?.delivery) ? addDays(transfer.delivery, 1) : "");
      if (start === next && Number.isSafeInteger(transfer.slot)) handoffs.add(transfer.slot);
    }
  }
  const items: Product[] = [];
  let physical = 0,
    removed = 0;
  const add = (name: unknown, count: unknown, material = false) => {
    const qty = Number(count);
    if (!str(name) || !Number.isSafeInteger(qty) || qty < 1) return;
    const index = material ? -1 : physical++;
    const edit = slots[index];
    if (!material && edit?.removed) {
      removed++;
      return;
    }
    const slot = local || material ? undefined : slotDelivery(d, index);
    items.push({
      name: str(name),
      count: qty,
      delivery: !row.no_delivery && (slot?.required ?? (canDeliver && edit?.delivery !== false)),
      date: slot?.date || str(edit?.deliveryDate) || baseDate,
      pickup: !material && canCollect && edit?.pickup !== false && !handoffs.has(index),
      returnDate: str(edit?.pickupDate) || returnDate,
    });
  };
  if (local) {
    if (Array.isArray(d.items)) for (const item of d.items) add(item?.name, item?.quantity);
  } else if (row.business === "allmight") {
    for (let i = 1; i <= 5; i++) add(d[equipmentLabel(i)], 1);
  } else {
    const kits = d._inventory_rental_items;
    if (Array.isArray(kits) && kits.length) {
      for (const item of kits)
        for (let i = 0; i < Math.min(Number(item?.quantity) || 0, 5); i++) add(item?.name, 1);
    } else for (const name of tezukuruKitNames(d)) add(name, 1);
    for (let i = 1; i <= 10; i++) add(d[`コンテンツ${i}`], d[`数量${i}`] ?? 1, true);
  }
  return { items, baseDate, canDeliver, canCollect, hidden: physical > 0 && physical === removed };
}

/** Same slot removals, monthly splits and continuous handoffs as the delivery portal. */
export function dispatchRequirements(row: DispatchPlan) {
  const { items, hidden, canDeliver, canCollect } = products(row);
  return {
    delivery: !hidden && (items.length ? items.some(i => i.delivery) : canDeliver),
    pickup: !hidden && (items.length ? items.some(i => i.pickup) : canCollect),
  };
}

function describe(items: Product[]) {
  const grouped = new Map<string, number>();
  for (const item of items) grouped.set(item.name, (grouped.get(item.name) ?? 0) + item.count);
  return [...grouped].map(([name, n]) => `${name} × ${n}`).join(" ／ ");
}

export function resolvedTracking(row: DspSource, kind: DspKind): DspTracking {
  const value = row[kind] ?? (row.cached?.ambiguous ? undefined : row.cached?.[kind]);
  return { carrier: readCarrier(str(value?.carrier)), number: trackingNumber(str(value?.number)) ?? "" };
}

export function dspCase(row: DspSource, etag: string): DspCase | null {
  const d = row.data,
    local = row.business === "ryogames";
  const { items, baseDate, canDeliver, canCollect, hidden } = products(row);
  if (hidden) return null;
  const transport = local ? null : transportFromRequest({ ...row.arrangement, parsed_data: d });
  function leg(kind: DspKind): DspLeg | null {
    const delivery = kind === "delivery";
    const relevant = items.filter((i) => i[kind]);
    if (items.length ? !relevant.length : !(delivery ? canDeliver : canCollect)) return null;
    const rawDate = delivery ? baseDate : str(d[local ? "pickup_date" : "集荷日付"]);
    const dateOf = (item: Product) => (delivery ? item.date : item.returnDate);
    const dates = [...new Set((relevant.length ? relevant.map(dateOf) : [rawDate]).filter(validDate))].sort();
    const field = (key: string, ship: string, collect: string) =>
      str(d[local ? `${kind}_${key}` : delivery ? ship : collect]);
    const charter = (local ? d[`${kind}_arrangement`] : transport?.[`${kind}Arrangement`]) === "charter";
    const time = str(local ? d[`${kind}_time`] : transport?.[`${kind}Time`]).slice(0, 5);
    return {
      dates,
      items: describe(relevant),
      byDate:
        dates.length > 1
          ? dates.map((date) => ({ date, items: describe(relevant.filter((item) => dateOf(item) === date)) }))
          : [],
      address: field("address", "配送住所", "集荷住所"),
      postal: field("postal", "配送郵便番号", "集荷郵便番号"),
      person: field("recipient", "当日受領者氏名", "当日引渡者氏名"),
      phone: field("phone", "配送連絡先", "集荷連絡先"),
      charter,
      time: charter ? time : "",
      ...resolvedTracking(row, kind),
    };
  }
  const delivery = leg("delivery"),
    pickup = leg("pickup");
  if (!delivery && !pickup) return null;
  return {
    id: `${row.business}.${row.management_no}`,
    number: row.management_no,
    business: row.business,
    store: str(d.store) || str(d["イベントブース名"]) || str(d["イベントブース"]),
    delivery,
    pickup,
    message: str(row.message),
    etag,
  };
}

export class DspInputError extends Error {}

export function trackingChanges(value: unknown, shipment: DspCase) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !DSP_KINDS.includes(k as DspKind))
  )
    throw new DspInputError("保存する内容を確認してください。");
  const changes: Partial<Record<DspKind, ShipmentDirection>> = {};
  for (const kind of DSP_KINDS) {
    if (!Object.hasOwn(value, kind)) continue;
    const prior = shipment[kind];
    const item = (value as Record<string, unknown>)[kind];
    if (
      !prior ||
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      Object.keys(item).some((k) => k !== "carrier" && k !== "number")
    )
      throw new DspInputError("手配のない区分は変更できません。");
    const { carrier, number: raw } = item as Record<string, unknown>;
    if (
      typeof carrier !== "string" ||
      (carrier !== "" && !Object.hasOwn(DSP_CARRIERS, carrier)) ||
      typeof raw !== "string" ||
      raw.length > 80
    )
      throw new DspInputError("配送会社と伝票番号を確認してください。");
    const number = trackingNumber(raw);
    if (number === null) throw new DspInputError("伝票番号は数字を含む英数字とハイフンで入力してください。");
    if (number && !carrier)
      throw new DspInputError(`${kind === "delivery" ? "配送" : "集荷"}の会社を選択してください。`);
    if (prior.number === number && prior.carrier === carrier) continue;
    const key = carrier as keyof typeof DSP_CARRIERS;
    changes[kind] = {
      carrier: key ? DSP_CARRIERS[key] : "",
      number,
      url: key && number ? carrierTrackingLink(key, number) : "",
    };
  }
  return changes;
}
