import {
  type ShipmentTracking,
  type StoredShipment,
  carrierTrackingLink,
} from "../inventory/shipment-tracking";
import { DSP_KINDS, DSP_CARRIERS, readCarrier } from "./shared";

export function trackingNumber(value: string) {
  const number = value
    .normalize("NFKC")
    .trim()
    .replace(/[ー−‐‑–―]/g, "-")
    .replace(/[ \u3000]/g, "");
  return !number || (/^[a-zA-Z0-9][a-zA-Z0-9-]{0,47}$/.test(number) && /\d/.test(number)) ? number : null;
}

/** Initial migration only. Do not treat free-form warehouse remarks as numbers,
 * mutate either system's saved values, or create a mail event for old data. */
export function missingWarehouseNumbers(snapshot: StoredShipment | undefined, warehouse: ShipmentTracking) {
  if (
    !warehouse.found ||
    warehouse.ambiguous ||
    snapshot?.source === "rental" ||
    snapshot?.tracking.ambiguous
  )
    return null;
  const prior = snapshot?.tracking;
  const empty = () => ({ carrier: "", number: "", url: "" });
  const next: ShipmentTracking = {
    found: true,
    delivery: prior?.delivery ?? empty(),
    pickup: prior?.pickup ?? empty(),
  };
  let changed = false;
  for (const kind of DSP_KINDS) {
    const current = next[kind],
      record = warehouse[kind];
    if (current.number) continue;
    const carrier = readCarrier(record.carrier),
      number = trackingNumber(record.number);
    if (!carrier || !number || (current.carrier && readCarrier(current.carrier) !== carrier)) continue;
    next[kind] = { carrier: DSP_CARRIERS[carrier], number, url: carrierTrackingLink(carrier, number) };
    changed = true;
  }
  return changed ? next : null;
}
