import { salesLabel, salesMonth } from "../sales-month";
import { readShippingRequirements, activeTransport, parseActiveTransport } from "./shipment-requirements";
import {omitDisabledConfirmationShipping} from "./confirmation-shipping";
import { parseFmt } from "../parser/fmt-parser";
import { ALLMIGHT_FMT_LABELS as L, equipmentLabel } from "../allmight-fmt";
import { bookingLines, type LocalEquipmentLine } from "./local-equipment";
import { emptyLocalDetails } from "./local-business";
import type { LocalBooking } from "./custom-category";
import type { AllmightInitialValues } from "../../components/apply/allmight-apply-form";
export function localSharedInitial(
  b: LocalBooking,
  items: { id: string; name: string }[],
  staff: { id: string; name: string }[],
): AllmightInitialValues {
  const d = { ...emptyLocalDetails, ...b.details };
  return {
    applicantName: d.applicant_name,
    applicantPhone: d.applicant_phone,
    applicantEmail: d.applicant_email,
    applicantCc: d.applicant_cc ?? "",
    companyStaffName: b.external_staff_name ?? staff.find((s) => s.id === b.staff_id)?.name ?? "",
    externalStaff: !!b.external_staff_name,
    skipApplicantContact: !d.applicant_email && !d.applicant_phone,
    agencyName: d.company,
    eventBooth: b.store_name,
    billingMonth: b.billing_month ? salesLabel(b.billing_month) : "",
    billingParts: b.billing_parts,
    equipments: bookingLines(b).flatMap((l) =>
      Array.from({ length: l.quantity }, () => items.find((i) => i.id === l.item_id)?.name ?? ""),
    ),
    usageStart: b.start_date,
    usageEnd: b.end_date,
    deliveryDate: b.delivery_date ?? "",
    pickupDate: b.pickup_date ?? "",
    deliveryPostal: d.delivery_postal,
    deliveryAddress: d.delivery_address,
    deliveryReceiver: d.delivery_recipient,
    deliveryContact: d.delivery_phone,
    pickupPostal: d.pickup_postal,
    pickupAddress: d.pickup_address,
    pickupReceiver: d.pickup_recipient,
    pickupContact: d.pickup_phone,
    emergencyName: d.emergency_name,
    emergencyPhone: d.emergency_phone,
    slipTo: d.slip_to,
    slipCc: d.slip_cc,
    customerRequests:
      b.booking_status === "registered" || b.source_application_id || b.transport?._copy ? b.note : "",
    approvedDeliveryFee: String(b.delivery_fee ?? 0),
    approvedRentalFee: b.rental_amount == null ? "" : String(b.rental_amount),
  };
}
export function adaptLocalSharedForm(
  payload: Record<string, unknown>,
  items: { id: string; name: string }[],
  staff: { id: string; name: string }[],
  existing?: LocalBooking,
) {
  if (typeof payload.raw_text !== "string") throw Error("申請内容を確認してください");
  const result = parseFmt(payload.raw_text);
  if (!result.ok) throw Error(result.errors.join(" / "));
  const requirements = readShippingRequirements(payload.shipping_requirements, {
    deliveryRequired: existing?.delivery_date !== null, pickupRequired: existing?.pickup_date !== null,
  });
  const p = omitDisabledConfirmationShipping(result.data, requirements.deliveryRequired, requirements.pickupRequired);
  if (payload.shipping_requirements !== undefined) {
    if (requirements.deliveryRequired && !p[L.deliveryDate]) throw Error("納品日を入力してください");
    if (requirements.pickupRequired && !p[L.pickupDate]) throw Error("集荷日を入力してください");
  }
  const names = Array.from({ length: 5 }, (_, i) => p[equipmentLabel(i + 1)]).filter(Boolean);
  if (!names.length) throw Error("機器商品を選択してください");
  const previous = existing ? bookingLines(existing) : [],
    used = new Map<string, number>(),
    equipment_lines: LocalEquipmentLine[] = [];
  for (const name of names) {
    const found = items.filter((i) => i.name === name);
    if (found.length !== 1) throw Error("商品マスタの正式名称を確認してください");
    const item_id = found[0].id,
      index = used.get(item_id) ?? 0;
    used.set(item_id, index + 1);
    const numbers = previous
      .filter((l) => l.item_id === item_id)
      .flatMap((l) => Array.from({ length: l.quantity }, (_, i) => l.numbers[i] ?? null));
    const prior = equipment_lines.at(-1);
    if (prior?.item_id === item_id) {
      prior.quantity++;
      prior.numbers.push(numbers[index] ?? null);
    } else equipment_lines.push({ item_id, quantity: 1, numbers: [numbers[index] ?? null] });
  }
  const staffName = String(payload.company_staff_name ?? "").trim(),
    external = payload.staff_mode === "external",
    matches = staff.filter(
      (s) =>
        s.name === staffName ||
        s.name.replace(/\s/g, "") === staffName.replace(/\s/g, "") ||
        s.name.startsWith(staffName),
    );
  if (!staffName || (!external && matches.length !== 1))
    throw Error("弊社担当者氏名を担当者マスタから1名に特定できません");
  const start = p[L.usageStart],
    end = p[L.usageEnd];
  const ym = salesMonth(p[L.billingMonth],start);
  if (!ym) throw Error("請求対象年月を選択してください");
  const transport = activeTransport({
    address: "",
    ...existing?.transport,
    ...parseActiveTransport(payload.transport ?? existing?.transport, requirements),
  }, requirements);
  if (
    existing &&
    existing.booking_status !== "registered" &&
    !existing.source_application_id &&
    !existing.transport?._copy &&
    existing.note &&
    !transport._hold_note
  )
    transport._hold_note = existing.note;
  const details = {
    ...emptyLocalDetails,
    ...existing?.details,
    ...(transport
      ? {
          delivery_arrangement: transport.deliveryArrangement ?? "normal",
          pickup_arrangement: transport.pickupArrangement ?? "normal",
          delivery_time: transport.deliveryTime ?? "",
          pickup_time: transport.pickupTime ?? "",
        }
      : {}),
    company: p[L.agencyName] ?? "",
    applicant_name: String(payload.applicant_name ?? ""),
    applicant_email: String(payload.applicant_email ?? ""),
    applicant_cc: String(payload.applicant_cc ?? existing?.details?.applicant_cc ?? ""),
    applicant_phone: String(payload.applicant_phone ?? ""),
    delivery_address: p[L.deliveryAddress] ?? "",
    delivery_postal: p[L.deliveryPostal] ?? "",
    delivery_recipient: p[L.deliveryReceiver] ?? "",
    delivery_phone: p[L.deliveryContact] ?? "",
    pickup_address: p[L.pickupAddress] ?? "",
    pickup_postal: p[L.pickupPostal] ?? "",
    pickup_recipient: p[L.pickupHandover] ?? "",
    pickup_phone: p[L.pickupContact] ?? "",
    emergency_name: p[L.emergencyName] ?? "",
    emergency_phone: p[L.emergencyPhone] ?? "",
    slip_to: p[L.slipTo] ?? "",
    slip_cc: p[L.slipCc] ?? "",
  };
  return {
    ...existing,
    transport,
    item_id: existing?.item_id ?? equipment_lines[0].item_id,
    quantity: names.length,
    equipment_lines,
    unit_numbers: equipment_lines.length === 1 ? equipment_lines[0].numbers : [],
    staff_id: external ? null : matches[0].id,
    external_staff_name: external ? staffName : null,
    store_name: p[L.eventBoothName] ?? p[L.eventBooth] ?? "",
    start_date: start,
    end_date: end,
    delivery_date: p[L.deliveryDate] || null,
    pickup_date: p[L.pickupDate] || null,
    occupied_from: !requirements.deliveryRequired && existing?.delivery_date ? start : existing?.occupied_from
      ? [existing.occupied_from, start, p[L.deliveryDate]].filter(Boolean).sort()[0]
      : null,
    occupied_to: !requirements.pickupRequired && existing?.pickup_date ? end : existing?.occupied_to
      ? [existing.occupied_to, end, p[L.pickupDate]].filter(Boolean).sort().at(-1)
      : null,
    billing_month: ym,
    billing_parts:
      existing?.billing_parts?.length && Array.isArray(payload.billing_parts) && !payload.billing_parts.length
        ? existing.billing_parts
        : (payload.billing_parts ?? existing?.billing_parts ?? []),
    note: String(payload.customer_requests ?? ""),
    details,
    rental_amount:
      payload.rental_fee === undefined
        ? (existing?.rental_amount ?? null)
        : payload.rental_fee === ""
          ? null
          : Number(payload.rental_fee),
    delivery_fee:
      payload.delivery_fee === undefined ? (existing?.delivery_fee ?? 0) : Number(payload.delivery_fee),
  };
}
