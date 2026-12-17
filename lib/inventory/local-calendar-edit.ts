import { adminRange } from '@/lib/inventory/admin-reservation';
import type { LocalBooking } from "./custom-category";
import { bookingLines, equipmentLinesInput } from "./local-equipment";
import { bookingPatch } from "./operations";
import { emptyLocalDetails } from "./local-business";
import { localSlots, localHandoffs } from "./local-slots";
import { localSlotKey } from "./local-controls";

type Choice = number | null | "auto";

// The saved booking supplies money, applicant details, billing and identity.
// A calendar operation can only change this slot, the common dates and staff,
// and the extra equipment explicitly requested by the operator.
export function localCalendarEdit(
  b: LocalBooking,
  edit: Record<string, unknown>,
  staff: { id: string; name: string }[],
  existing: LocalBooking[] = [],
) {
  const { slot, id } = localSlotKey(edit.key);
  if (id !== b.id || slot >= b.quantity || b.hidden_slots?.includes(slot))
    throw Error("編集する予定が見つかりません。");
  const registered = b.booking_status === "registered";
  const patch = bookingPatch({...edit,...adminRange(edit)}, { deferTime: !registered });
  const external = edit.staffExternal === true;
  const matches = staff.filter((s) => s.name.trim() === patch.staff);
  const staffId =
    matches.find((s) => s.id === b.staff_id)?.id ?? (matches.length === 1 ? matches[0].id : null);
  if (!staffId && !external) throw Error("担当者を選択してください。");
  if (!registered && edit.holdPhase !== "hold" && edit.holdPhase !== "waiting_shipping")
    throw Error("登録区分を選択してください。");
  if (!Array.isArray(edit.additions)) throw Error("追加する商品を確認してください。");
  const additions = equipmentLinesInput(edit.additions);
  const slots = bookingLines(b).flatMap((l) =>
    Array.from({ length: l.quantity }, (_, n) => ({
      item_id: l.item_id,
      number: (l.numbers[n] ?? null) as Choice,
    })),
  );
  const choice = edit.unit_number;
  if (
    !(
      choice === null ||
      choice === "auto" ||
      (typeof choice === "number" && Number.isInteger(choice) && choice > 0 && choice <= 250)
    )
  )
    throw Error("機器番号を確認してください。");
  slots[slot] = { item_id: patch.item_id, number: choice };
  if (
    choice !== null &&
    choice !== "auto" &&
    slots.some((other, i) => i !== slot && other.item_id === patch.item_id && other.number === choice)
  )
    slots[slot].number = "auto";
  for (const [i, l] of additions.entries()) {
    const raw = edit.additions[i];
    if (raw.screen_quantity) throw Error("この商品は背景スクリーンの対象外です。");
    for (let j = 0; j < l.quantity; j++) {
      const number = l.numbers[j];
      const auto =
        raw.numbers[j] === "auto" ||
        raw.numbers[j] === undefined ||
        (number != null && slots.some((s) => s.item_id === l.item_id && s.number === number));
      slots.push({ item_id: l.item_id, number: auto ? "auto" : (number ?? null) });
    }
  }
  if (slots.length > Math.max(5, b.quantity))
    throw Error("申請1件につき5台までです。追加分は別の申請に分けてください。");
  const lines: { item_id: string; quantity: number; numbers: Choice[] }[] = [];
  for (const unit of slots) {
    const prev = lines.at(-1);
    if (prev?.item_id === unit.item_id) {
      prev.quantity++;
      prev.numbers.push(unit.number);
    } else lines.push({ item_id: unit.item_id, quantity: 1, numbers: [unit.number] });
  }
  const t = patch.transport;
  const links = localHandoffs(existing);
  const continued = links.get(b.id)?.has(slot);
  const previous = localSlots(b);
  const copy = b.transport?._copy;
  const transport = { ...b.transport, ...t };
  if (copy) {
    transport._copy = {
      ...copy,
      slots: slots.map((v, i) => {
        const same = previous[i]?.item === v.item_id;
        return {
          item: v.item_id,
          source: same ? previous[i].source : null,
          delivery: i === slot || !same ? !!patch.delivery : previous[i].delivery,
        };
      }),
    };
  }
  // Selecting a machine staying on site must not remove a shipment for
  // another machine or permanently clear the return suppressed by a handoff.
  const siblingDelivery = !!copy && transport._copy?.slots.some((meta, i) => i !== slot && meta.delivery);
  const delivery = patch.delivery || (siblingDelivery ? b.delivery_date : null);
  const pickup = continued ? b.pickup_date : patch.pickup || null;
  const occupiedFrom =
    !patch.delivery && siblingDelivery ? (b.occupied_from ?? delivery ?? patch.from) : patch.from;
  const occupiedTo = continued ? (b.occupied_to ?? pickup ?? patch.to) : patch.to;
  return {
    ...b,
    equipment_lines: lines,
    unit_numbers: [],
    quantity: slots.length,
    staff_id: external ? null : staffId,
    external_staff_name: external ? patch.staff : null,
    booking_status: registered ? "registered" : edit.holdPhase,
    store_name: patch.store,
    start_date: patch.start,
    end_date: patch.end,
    delivery_date: delivery,
    pickup_date: pickup,
    occupied_from: occupiedFrom,
    occupied_to: occupiedTo,
    transport,
    details: {
      ...emptyLocalDetails,
      ...b.details,
      delivery_arrangement: t?.deliveryArrangement ?? b.details?.delivery_arrangement ?? "normal",
      pickup_arrangement: t?.pickupArrangement ?? b.details?.pickup_arrangement ?? "normal",
      delivery_time: t?.deliveryTime ?? b.details?.delivery_time ?? "",
      pickup_time: t?.pickupTime ?? b.details?.pickup_time ?? "",
    },
  };
}
