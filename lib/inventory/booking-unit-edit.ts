import { automaticSlideAssignments, slideConfirmationNumbers } from "./confirmation-conflicts";
import { manualBufferWarnings, manualEditConflicts } from "./manual-assignment";
import type { InventoryModel, InventoryRecord } from "./model";
import { turnaroundWarnings } from "./operations";

/** Final check for an edit after resolving the selected number and recalculating shipping. */
export function planBookingUnitEdit(
  model: InventoryModel,
  affected: InventoryRecord[],
  added: InventoryRecord[],
  existing: InventoryRecord[],
  requested: unknown,
  explicitlySelected = false,
) {
  const selected = affected[0];
  const before = model.records.find((r) => r.booking.key === selected.booking.key);
  const sameUnit = (r: InventoryRecord) =>
    r.itemId === selected.itemId && r.booking.group === selected.booking.group;
  // The editor also posts a number when only dates were changed. Keep those
  // automatic assignments strict unless a manual choice was already saved.
  const manual =
    typeof requested === "number" &&
    selected.booking.unitNumber === requested &&
    (explicitlySelected ||
      before?.booking.unitNumber !== requested ||
      before.itemId !== selected.itemId ||
      before.booking.manualUnitOverride === true);
  const candidates = [
    ...affected.map((r) =>
      sameUnit(r) ? { ...r, booking: { ...r.booking, manualUnitOverride: manual } } : r,
    ),
    // New lines are built from the selected booking. Never inherit its exception.
    ...added.map((r) => ({ ...r, booking: { ...r.booking, manualUnitOverride: false } })),
  ];
  const { records, changes } = slideConfirmationNumbers(model, candidates, existing, {
    preserveUnassigned: true,
  });
  const manualKeys = new Set(
    records
      .filter((r) => r.booking.manualUnitOverride && r.booking.unitNumber != null)
      .map((r) => r.booking.key!),
  );
  const conflictSchedule = manualEditConflicts(records, model.records, existing, model.adminReservation ? new Set<string>() : manualKeys);
  const warnings = model.adminReservation ? [] : [
    ...turnaroundWarnings(records, existing),
    ...manualBufferWarnings(records, existing, manualKeys),
  ];

  // save_inventory_operation writes the selected number via p_number. Repeating
  // a manual change in automaticUnitSlides would clear its override on reload.
  const automaticUnitSlides = automaticSlideAssignments(changes);
  for (const r of records.slice(0, affected.length)) {
    if (manualKeys.has(r.booking.key!) || r.booking.unitNumber == null) continue;
    const old = model.records.find((x) => x.booking.key === r.booking.key);
    if (
      old &&
      old.booking.unitNumber !== r.booking.unitNumber &&
      !automaticUnitSlides.some((s) => s.key === r.booking.key)
    ) {
      automaticUnitSlides.push({
        key: r.booking.key,
        group: r.booking.group,
        item: r.itemId,
        number: r.booking.unitNumber,
        clearSwitches: true,
      });
    }
  }
  const clearSwitches =
    before?.booking.unitNumber !== records[0].booking.unitNumber ||
    changes.some((c) => c.key === selected.booking.key);
  return {
    records,
    changes,
    conflictSchedule,
    warnings,
    patch: {
      automaticUnitSlides,
      manualUnitOverride: manualKeys.has(selected.booking.key!),
      ...(clearSwitches ? { unitSwitches: [] } : {}),
    },
  };
}
