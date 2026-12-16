import { copyDates } from "./copy-model";
import { copyDeliveryChoices } from "./copy-delivery";
import { localBookingInput, type LocalBooking } from "./custom-category";
import { localSlots } from "./local-slots";
import { localDetailsInput } from "./local-business";
import { bookingPatch, unitNumber } from "./operations";
import { validDate } from "./gantt";

type CatalogItem = { id: string; name: string };
type Staff = { id: string; name: string };
type Input = Record<string, unknown>;
export function localCopyDefaults(
  b: LocalBooking,
  category: string,
  managementNo: string,
  catalog: CatalogItem[],
  staff: Staff[],
  version: number,
) {
  if (b.booking_status !== "registered" || b.cancelled_at || !managementNo)
    throw Error("本登録済みの予定を選択してください。");
  const units = localSlots(b).filter((s) => !s.hidden);
  if (!units.length || units.length > 5) throw Error("延長元の商品は1〜5台で選択してください。");
  const lines = units.map((s) => {
    const found = catalog.find((i) => i.id === s.item);
    if (!found) throw Error("延長元の商品が無効です。商品マスタを確認してください。");
    return {
      item_id: found.id,
      name: found.name,
      unit_number: s.number,
      screen_quantity: 0,
      delivery_required: false,
    };
  });
  const assignee = staff.find((s) => s.id === b.staff_id);
  return {
    ...copyDates(b.end_date),
    business: category,
    baseline: b.id + "-" + b.revision,
    version,
    parent_management_no: managementNo,
    staff_mode: b.external_staff_name ? "external" : "master",
    staff_id: assignee?.id ?? "",
    staff_name: b.external_staff_name || assignee?.name || "",
    store: b.store_name,
    availableItems: catalog,
    lines,
    additions: [],
    transport: {
      address: b.details?.delivery_address || b.transport?.address || "",
      returnAddress: b.details?.pickup_address || b.transport?.returnAddress || "",
      carrier: b.transport?.carrier,
      confirmed: false,
    },
  };
}
export function localCopyInput(
  parent: LocalBooking,
  defaults: ReturnType<typeof localCopyDefaults>,
  body: Input,
  staff: Staff[],
  fingerprint: string,
) {
  if (defaults.baseline !== body.baseline || parent.id === body.id)
    throw Error("延長元の予定が更新されています。最新の内容を確認してください。");
  const source = localSlots(parent).filter((s) => !s.hidden);
  const fresh = body.additions;
  const numbers = body.numbers;
  if (!Array.isArray(numbers) || numbers.length !== source.length || !Array.isArray(fresh))
    throw Error("延長する商品を確認してください。");
  const choices = copyDeliveryChoices(body.delivery_choices, source.length, fresh.length, false);
  const staffId = body.staff_mode === "external" ? null : staff.find((s) => s.id === body.staff_id);
  const staffName = body.staff_mode === "external" ? body.staff_name : staffId?.name;
  const hold = body.status === "hold";
  if (!hold && body.status !== "registered") throw Error("登録区分を確認してください。");
  const dates = bookingPatch({ ...body, item_id: source[0].item, staff: staffName }, { deferTime: hold });
  if (dates.start <= parent.end_date) throw Error("利用開始日は延長元の利用終了日より後にしてください。");
  if (
    choices.some(Boolean) !== !!dates.delivery ||
    !!dates.delivery !== body.deliveryRequired ||
    !!dates.pickup !== body.pickupRequired
  )
    throw Error("配送・集荷が必要な場合は日付を指定してください。");
  const month = Number(body.billing_month);
  if (!validDate(dates.start) || !Number.isInteger(month) || month < 1 || month > 12)
    throw Error("請求対象月を選択してください。");
  const year = Number(dates.start.slice(0, 4)) + (month < Number(dates.start.slice(5, 7)) - 6 ? 1 : 0);
  const slots = source.map((s, i) => ({
    item: s.item,
    source: s.slot as number | null,
    delivery: choices[i],
  }));
  const selected = source.map((_, i) => unitNumber(numbers[i]));
  for (const extra of fresh) {
    if (!extra || extra.screen_quantity || !defaults.availableItems.some((i) => i.id === extra.item_id))
      throw Error("追加する商品を確認してください。");
    slots.push({ item: extra.item_id, source: null, delivery: choices[slots.length] });
    selected.push(unitNumber(extra.unit_number ?? null));
  }
  if (!hold && !/^\d+$/.test(String(body.rental_fee ?? "").trim()))
    throw Error("新しい申請の機器代を入力してください。");
  if (
    !hold &&
    body.delivery_fee !== "" &&
    body.delivery_fee != null &&
    !/^\d+$/.test(String(body.delivery_fee).trim())
  )
    throw Error("配送費を確認してください。");
  const t = dates.transport;
  const details = localDetailsInput({
    ...parent.details,
    delivery_arrangement: t?.deliveryArrangement ?? "normal",
    pickup_arrangement: t?.pickupArrangement ?? "normal",
    delivery_time: t?.deliveryTime ?? "",
    pickup_time: t?.pickupTime ?? "",
  });
  // Construct a new booking from a whitelist. Never inherit a previous invoice,
  // private note, slip number, payment, approval, cancellation or message.
  const seen = new Set<string>();
  const equipment_lines = slots.map((s, i) => {
    const key = s.item + ":" + selected[i];
    const n = seen.has(key) ? null : selected[i];
    seen.add(key);
    return { item_id: s.item, quantity: 1, numbers: [n] };
  });
  return localBookingInput({
    id: body.id,
    item_id: slots[0].item,
    quantity: slots.length,
    equipment_lines,
    staff_id: staffId?.id ?? null,
    external_staff_name: staffId ? null : staffName,
    store_name: dates.store,
    start_date: dates.start,
    end_date: dates.end,
    delivery_date: dates.delivery || null,
    pickup_date: dates.pickup || null,
    occupied_from: dates.from,
    occupied_to: dates.to,
    booking_status: body.status,
    details,
    note: "",
    revision: 0,
    billing_month: String(year) + "-" + String(month).padStart(2, "0"),
    delivery_fee: hold ? 0 : Number(body.delivery_fee || 0),
    rental_amount: hold ? null : Number(body.rental_fee),
    transport: { ...t, _copy: { parent: parent.id, fingerprint, slots } },
  });
}
