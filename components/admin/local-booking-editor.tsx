"use client";
import type { ComponentProps } from "react";
import type { LocalBooking } from "@/lib/inventory/custom-category";
import { InventoryBookingEditor } from "./inventory-booking-editor";

type Props = Pick<
  ComponentProps<typeof InventoryBookingEditor>,
  "version" | "items" | "staff" | "onClose"
> & {
  booking: LocalBooking;
  category: string;
  number: number;
  records: ComponentProps<typeof InventoryBookingEditor>["requests"];
};
// Map the clicked machine to the same editor used for all rental schedules.
export function LocalBookingEditor({ booking, category, number, records, ...props }: Props) {
  const row = records.find((r) => r.booking.key === `local:${booking.id}:${number}` && !r.deleted);
  if (!row)
    return (
      <p role="alert" className="p-3 text-sm">
        この機器は在庫表で非表示になっています。「非表示の予定」から元に戻せます。
      </p>
    );
  return (
    <InventoryBookingEditor
      {...props}
      requests={records}
      itemId={row.itemId}
      booking={row.booking}
      local={{ case: booking, category }}
    />
  );
}
