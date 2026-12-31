import { ALLMIGHT_FMT_LABELS as L } from "../allmight-fmt";
import { ganttEntry, validDate, type InventoryRequest } from "./gantt";
import { readShippingRequirements, type ShippingRequirements } from "./shipment-requirements";
import { omitDisabledConfirmationShipping, shippingChoiceData } from "./confirmation-shipping";

/** Preserve the requested period even for legacy kits whose dates are inferred from shipping. */
export function approvalShippingDates(
  data: Record<string, unknown>,
  value: unknown,
  app: number,
  pickupCancelled = false,
  parentRequestId?: string | null,
) {
  if (value === undefined) return data;
  if (![10, 49].includes(app) || !value || typeof value !== "object" || Array.isArray(value))
    throw Error("配送・集荷日を確認してください");
  const input = value as Record<string, unknown>;
  const entry = ganttEntry(
    {
      id: "approval",
      parsed_data: data,
      pickup_cancelled: pickupCancelled,
      inventory_parent_request_id: parentRequestId,
    } as InventoryRequest,
    app === 49 ? "tezukuru" : "allmight",
  );
  if (!entry) throw Error("申請の利用期間を確認してください");
  const choice = readShippingRequirements(input.requirements, entry);
  const next = { ...data };
  for (const kind of ["delivery", "pickup"] as const) {
    const key = `${kind}Required` as const;
    if (!choice[key]) continue;
    if (entry[key] === false) throw Error("手配対象外の日程は追加できません。申請内容を再確認してください");
    const date = input[kind];
    if (!validDate(date) || date < "2000-01-01" || date > "2100-12-31")
      throw Error(`${kind === "delivery" ? "配送日" : "集荷日"}を正しく入力してください`);
    if (kind === "delivery" && date > entry.start) throw Error("配送日は利用開始日以前にしてください");
    if (kind === "pickup" && date < entry.end) throw Error("集荷日は利用最終日以降にしてください");
    next[kind === "delivery" ? L.deliveryDate : L.pickupDate] = date;
  }
  if (app === 49) {
    next._inventory_usage_start = entry.start;
    next._inventory_usage_end = entry.end;
  }
  if (input.requirements === undefined) return next;
  Object.assign(next, shippingChoiceData(choice));
  return omitDisabledConfirmationShipping(next, choice.deliveryRequired, choice.pickupRequired);
}

/** The preview and server must use the same wording for the correction email. */
export function shipmentCorrectionLabels(
  original: Partial<ShippingRequirements>,
  choice: ShippingRequirements,
) {
  return {
    ...(original.deliveryRequired !== false && !choice.deliveryRequired
      ? { [L.deliveryDate]: "配送不要" }
      : {}),
    ...(original.pickupRequired !== false && !choice.pickupRequired ? { [L.pickupDate]: "集荷不要" } : {}),
  };
}
