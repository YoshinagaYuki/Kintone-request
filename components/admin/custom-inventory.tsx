"use client";
import { canCloseDspEditor } from "./dsp-handover";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { withHoldDeadlines, type HoldDeadline } from "@/lib/inventory/hold-deadlines";
import { localBoardRecords } from "@/lib/inventory/local-board";
import { inventoryRange } from "@/lib/inventory/view-range";
import type { LocalBooking } from "@/lib/inventory/custom-category";
import type { StockSchedule } from "@/lib/inventory/availability";
import type { StockRow } from "./inventory-controls";
import { InventoryWorkspace } from "./inventory-workspace";
import { InventoryHoldForm } from "./inventory-hold-form";
import { InventoryUnitOptionsProvider } from "./inventory-unit-options-context";
import { LocalBookingEditor } from "./local-booking-editor";
import { LocalConfirmationForm } from "./local-confirmation-form";

type Item = { id: string; name: string; is_active?: boolean; unit_number_start?: number };
type Props = {
  category: string;
  businessName: string;
  version: number;
  items: Item[];
  stocks: StockRow[];
  plans: StockSchedule[];
  bookings: LocalBooking[];
  staff: Item[];
  initial: {
    product?: string;
    start?: string;
    reserve?: string;
    period?: string;
    end?: string;
    booking?: string;
    application?: string;
  };
  memos: Record<string, string>;
  shippingJobs: { booking_id: string; management_no: string | null; status: string; error: string | null }[];
  application?: Partial<LocalBooking> | null;
  deadlines: HoldDeadline[];
};

// The data adapter is business-specific. The toolbar, tabs, availability, search,
// calendar and in-grid editing dialog are the same as the other rental brands.
export function CustomInventory({
  category,
  businessName,
  version,
  items,
  stocks,
  plans,
  bookings,
  staff,
  initial,
  shippingJobs,
  memos,
  application,
  deadlines,
}: Props) {
  const router = useRouter(),
    dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState<"edit" | "application" | "reserve" | null>(null);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const range = useMemo(() => inventoryRange(initial, today), [initial, today]);
  const byId = useMemo(() => new Map(bookings.map((b) => [b.id, b])), [bookings]);
  const numbers = useMemo(
    () => new Map(shippingJobs.map((j) => [j.booking_id, j.management_no])),
    [shippingJobs],
  );
  const model = useMemo(() => {
    const stock = new Map(stocks.map((s) => [s.item_id, s]));
    const capacityItems = items.map((i) => ({
      ...i,
      category,
      ...stock.get(i.id),
      schedule: plans.filter((p) => p.item_id === i.id),
    }));
    const records = withHoldDeadlines(localBoardRecords(bookings, staff, shippingJobs, memos), deadlines);
    return { items: capacityItems, staff, records, allRecords: records, version };
  }, [items, category, stocks, plans, bookings, staff, shippingJobs, memos, deadlines, version]);

  const edit = useCallback((key: string) => {
    setSelected(key);
    setMode("edit");
    dialog.current?.showModal();
  }, []);
  const localEditor = useCallback(
    (key: string, onClose: () => void) => {
      const [, id, slot] = key.split(":"),
        booking = byId.get(id),
        managementNo = numbers.get(id) ?? "";
      if (!booking) return <p role="alert">予定が見つかりません。最新の在庫表をご確認ください。</p>;
      return (
        <LocalBookingEditor
          key={`${key}:${booking.revision}`}
          version={model.version}
          booking={booking}
          number={Number(slot) || 0}
          managementNo={managementNo}
          hasNumber={!!managementNo}
          items={model.items}
          staff={staff}
          records={model.records}
          category={category}
          onClose={onClose}
        />
      );
    },
    [byId, numbers, model, staff, category],
  );
  function close() {
    dialog.current?.close();
    setSelected("");
    setMode(null);
    const url = new URL(window.location.href);
    for (const key of ["application", "reserve", "booking"]) url.searchParams.delete(key);
    window.history.replaceState(null, "", url);
  }
  useEffect(() => {
    if (initial.application) {
      setMode("application");
      dialog.current?.showModal();
    } else if (initial.booking) edit(`local:${initial.booking}:0`);
    else if (initial.reserve === "1") {
      setMode("reserve");
      dialog.current?.showModal();
    }
  }, [initial.application, initial.reserve, initial.booking, edit]);

  if (!range)
    return (
      <p role="alert">
        表示期間は開始日以降、最大366日で指定してください。{" "}
        <Link href={`/admin/inventory/${category}`}>期間をリセット</Link>
      </p>
    );
  const title =
    mode === "edit" ? "予定の編集・番号指定" : mode === "application" ? "申請内容の確認" : "在庫確保";
  return (
    <>
      <InventoryWorkspace
        model={model}
        today={today}
        business={category}
        businessName={businessName}
        product={initial.product}
        {...range}
        localEditor={localEditor}
      />
      <dialog
        ref={dialog}
        className="inventory-list-dialog max-w-lg"
        aria-label={title}
        onCancel={(e) => {
          if (!canCloseDspEditor(dialog.current)) {
            e.preventDefault();
            return;
          }
          close();
        }}
      >
        <div className="inventory-list-header flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button
            type="button"
            className="inventory-close"
            onClick={() => {
              if (canCloseDspEditor(dialog.current)) close();
            }}
          >
            閉じる
          </button>
        </div>
        <div className="inventory-list-body inventory-editor-body bg-white">
          {mode && (
            <InventoryUnitOptionsProvider model={model}>
              {mode === "edit" ? (
                localEditor(selected, close)
              ) : mode === "application" ? (
                application ? (
                  <LocalConfirmationForm
                    bookingKey={`application:${application.source_application_id}`}
                    applicationData={{ booking: application as LocalBooking, items, staff, category }}
                    onBack={close}
                    onCompleteNavigate={() => {
                      close();
                      router.refresh();
                    }}
                  />
                ) : (
                  <p role="alert">
                    この申請は処理済み、または確認できません。申請一覧で状態を確認してください。
                  </p>
                )
              ) : (
                <InventoryHoldForm
                  items={model.items}
                  staff={staff}
                  version={version}
                  initialItemId={items.find((i) => i.id === initial.product)?.id ?? items[0].id}
                  initialDate={today}
                  localBusiness={category}
                  onSaved={() => {
                    close();
                    router.refresh();
                  }}
                />
              )}
            </InventoryUnitOptionsProvider>
          )}
        </div>
      </dialog>
    </>
  );
}
