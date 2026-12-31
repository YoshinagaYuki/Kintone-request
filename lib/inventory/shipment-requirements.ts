import { parseTransport, type TransportInput } from "./shipping-policy";

export type ShippingRequirements = { deliveryRequired: boolean; pickupRequired: boolean };
export const bothRequired: ShippingRequirements = { deliveryRequired: true, pickupRequired: true };

/** Older forms omit this field. An incomplete update must never turn a leg off. */
export function readShippingRequirements(
  value: unknown,
  fallback: Partial<ShippingRequirements> = bothRequired,
): ShippingRequirements {
  if (value === undefined) {
    return {
      deliveryRequired: fallback.deliveryRequired !== false,
      pickupRequired: fallback.pickupRequired !== false,
    };
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const { deliveryRequired, pickupRequired } = value as Partial<ShippingRequirements>;
    if (typeof deliveryRequired === "boolean" && typeof pickupRequired === "boolean") {
      return { deliveryRequired, pickupRequired };
    }
  }
  throw Error("配送・集荷の要否を確認してください");
}

/** Keep typed values in the form, but never validate or persist a disabled charter/route. */
export function activeTransport<T extends TransportInput>(value: T, choice: ShippingRequirements): T {
  const clean = { ...value };
  if (!choice.deliveryRequired) {
    clean.address = "";
    delete clean.outboundDays;
    delete clean.deliveryArrangement;
    delete clean.deliveryTime;
  }
  if (!choice.pickupRequired) {
    delete clean.returnAddress;
    delete clean.returnDays;
    delete clean.pickupArrangement;
    delete clean.pickupTime;
  }
  return clean;
}

export function parseActiveTransport(
  value: unknown,
  choice: ShippingRequirements,
  options: { deferTime?: boolean } = {},
) {
  const input =
    value && typeof value === "object" && !Array.isArray(value)
      ? activeTransport(value as TransportInput, choice)
      : value;
  return parseTransport(input, options);
}

export function activeShippingDates<T extends { delivery: string; pickup: string }>(
  row: T,
  choice: ShippingRequirements,
): T {
  return {
    ...row,
    delivery: choice.deliveryRequired ? row.delivery : "",
    pickup: choice.pickupRequired ? row.pickup : "",
  };
}
