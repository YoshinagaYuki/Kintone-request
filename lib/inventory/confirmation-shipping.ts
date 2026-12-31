import { applyOmittedShipping } from "../kintone/omitted-shipping";
import { applyInventoryArrangements } from "./charter";
import { ALLMIGHT_FMT_LABELS as L } from "../allmight-fmt";
import type { FieldMapping, KintoneRecord } from "../kintone/mapper";
export const SHIPPING_DETAIL_LABELS = [
  L.deliveryPostal,
  L.deliveryAddress,
  L.deliveryReceiver,
  L.deliveryContact,
  L.pickupPostal,
  L.pickupAddress,
  L.pickupHandover,
  L.pickupContact,
];
export function hasShippingChoice(parsed: Record<string, unknown>) {
  return (
    Array.isArray(parsed._inventory_confirmation_keys) ||
    parsed._inventory_copy === true ||
    !!parsed._monthly_root ||
    parsed._inventory_shipping_choice === true
  );
}
export function confirmationShippingLabels(parsed: Record<string, unknown>) {
  if (!hasShippingChoice(parsed)) return [];
  return [
    ...(parsed._inventory_delivery_required === false
      ? [L.deliveryDate, L.deliveryPostal, L.deliveryAddress, L.deliveryReceiver, L.deliveryContact]
      : []),
    ...(parsed._inventory_pickup_required === false
      ? [L.pickupDate, L.pickupPostal, L.pickupAddress, L.pickupHandover, L.pickupContact]
      : []),
  ];
}
export function confirmationMapping(mapping: FieldMapping, parsed: Record<string, unknown>): FieldMapping {
  const optional =
    parsed._inventory_copy === true || parsed._inventory_optional_shipping_details === true
      ? SHIPPING_DETAIL_LABELS
      : [];
  const omitted = [...confirmationShippingLabels(parsed), ...optional];
  return {
    ...mapping,
    mappings: mapping.mappings.map((m) =>
      omitted.includes(m.fmt_label as any) ? { ...m, required: false } : m,
    ),
  };
}
export function applyRentalUsageDates(record: KintoneRecord, parsed: Record<string, unknown>) {
  if (
    parsed._inventory_shipping_choice === true ||
    (Array.isArray(parsed._inventory_kit_names) && parsed._inventory_kit_names.length)
  ) {
    if (parsed._inventory_usage_start) record["日付_0"] = { value: String(parsed._inventory_usage_start) };
    if (parsed._inventory_usage_end) record["日付_1"] = { value: String(parsed._inventory_usage_end) };
  }
}
export function applyConfirmationShipping(
  record: KintoneRecord,
  parsed: Record<string, unknown>,
  mapping: FieldMapping,
) {
  applyRentalUsageDates(record, parsed);
  applyInventoryArrangements(record, parsed);
  if (!hasShippingChoice(parsed)) return;
  const omitted = confirmationShippingLabels(parsed);
  for (const m of mapping.mappings)
    if (omitted.includes(m.fmt_label as any) && !["日付_0", "日付_1"].includes(m.kintone_code))
      record[m.kintone_code] = { value: "" };

  applyOmittedShipping(record, parsed);
}
/** Optional address entry is independent of disabling a shipment. Never erase supplied optional details. */
export function omitDisabledConfirmationShipping<T extends Record<string, unknown>>(
  data: T,
  deliveryRequired: boolean,
  pickupRequired: boolean,
): T {
  const result = { ...data };
  for (const key of confirmationShippingLabels({
    ...data,
    _inventory_confirmation_keys: [],
    _inventory_delivery_required: deliveryRequired,
    _inventory_pickup_required: pickupRequired,
  }))
    delete result[key];
  return result;
}

/** Set only after an authorized administrator made an explicit choice. */
export function shippingChoiceData(requirements: import("./shipment-requirements").ShippingRequirements) {
  return {
    _inventory_shipping_choice: true,
    _inventory_delivery_required: requirements.deliveryRequired,
    _inventory_pickup_required: requirements.pickupRequired,
  };
}
