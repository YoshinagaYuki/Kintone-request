"use client";
import { DspHandover, useDspHandover } from "./dsp-handover";
import { ConfirmationArrangements } from "./confirmation-arrangements";
import { parseTransport, type TransportInput } from "@/lib/inventory/shipping-policy";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AllmightApplyForm } from "../apply/allmight-apply-form";
import { LocalShippingRetry } from "./local-shipping-retry";
import { ApprovalFeeFields } from "./approval-fee-fields";
import { InventoryRegistrationComplete } from "./inventory-completion";
import { localSharedInitial } from "@/lib/inventory/local-shared-form";
import { bookingLines } from "@/lib/inventory/local-equipment";
import type { LocalBooking } from "@/lib/inventory/custom-category";
type Data = {
  operatorName?: string;
  booking: LocalBooking;
  items: { id: string; name: string }[];
  staff: { id: string; name: string }[];
  category: string;
};
export function LocalConfirmationForm({
  bookingKey,
  onBack,
  onCompleteNavigate,
  applicationData,
  editRequest = false,
  backToRequest = false,
}: {
  bookingKey: string;
  onBack: () => void;
  onCompleteNavigate?: () => void;
  applicationData?: Data;
  editRequest?: boolean;
  backToRequest?: boolean;
}) {
  const [transport, setTransport] = useState<TransportInput>(
    applicationData?.booking.transport ?? { address: "" },
  );
  const router = useRouter(),
    [data, setData] = useState<Data | null>(applicationData ?? null),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [delivery, setDelivery] = useState(String(applicationData?.booking.delivery_fee ?? 0)),
    [rental, setRental] = useState(
      applicationData?.booking.rental_amount == null ? "" : String(applicationData.booking.rental_amount),
    );
  const dsp = useDspHandover(data?.booking.revision ? "local:" + data.booking.id : bookingKey);
  useEffect(() => {
    if (applicationData) return;
    const c = new AbortController();
    fetch(`/api/admin/inventory/local-confirmations?key=${encodeURIComponent(bookingKey)}`, {
      signal: c.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw Error(body.error);
        setData(body);
        setTransport(body.booking.transport ?? { address: "" });
        setDelivery(String(body.booking.delivery_fee ?? 0));
        setRental(body.booking.rental_amount == null ? "" : String(body.booking.rental_amount));
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [bookingKey, applicationData]);
  if (saved && data)
    return (
      <InventoryRegistrationComplete
        requestId={data.booking.id}
        detailHref={`/admin/requests/local-${data.booking.id}`}
        inventoryHref={`/admin/inventory/${data.category}`}
        onNavigate={onCompleteNavigate}
      />
    );
  if (!data)
    return (
      <p role={error ? "alert" : "status"} className="text-sm">
        {error || "仮押さえを確認しています…"}
      </p>
    );
  const iv = localSharedInitial(data.booking, data.items, data.staff),
    equipments = bookingLines(data.booking).flatMap((l) =>
      Array.from({ length: l.quantity }, () => data.items.find((i) => i.id === l.item_id)?.name ?? ""),
    );
  return (
    <div className="space-y-3">
      {!editRequest && (
        <section className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm">
          <h3 className="font-semibold text-indigo-950">
            {applicationData ? "申請内容の確認・本登録" : "仮押さえから本登録"}
          </h3>
          <p className="mt-2 text-xs text-indigo-900">
            申請情報を入力して本登録すると、管理番号を発行して配送管理へ連携します。機器番号は引き継ぎます。
          </p>
          <ul className="mt-2 text-xs">
            {equipments.map((name, i) => (
              <li key={i}>
                {i + 1}. {name}
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      {error && data.booking.revision > 0 && <LocalShippingRetry id={data.booking.id} />}
      <DspHandover editor={dsp} />
      <ConfirmationArrangements value={transport} onChange={setTransport} />
      <ApprovalFeeFields
        localOnly
        delivery={delivery}
        rental={rental}
        onDelivery={setDelivery}
        onRental={setRental}
      />
      <AllmightApplyForm
        key={bookingKey}
        mode={editRequest ? "edit" : "create"}
        draftKey={`local-application:${bookingKey}:${editRequest ? "edit" : "approve"}`}
        draftBaseline={String(data.booking.revision || data.booking.review_revision || 0)}
        formTypeId={data.category}
        productOptions={data.items.map((i) => i.name)}
        initialValues={{
          ...iv,
          operatorName: !applicationData && !editRequest && !data.booking.source_application_id &&
            iv.skipApplicantContact ? data.operatorName : undefined,
        }}
        inventory={{
          equipments,
          editRequest,
          backToRequest,
          staff: data.staff,
          deliveryRequired: !!data.booking.delivery_date,
          pickupRequired: !!data.booking.pickup_date,
          onBack,
          onSubmit: async (payload) => {
            parseTransport(transport, { deferTime: editRequest && !data.booking.revision });
            if (!(await dsp.persist())) throw Error("DSPへの共有事項を確認してください。");
            const pendingEdit = editRequest && !data.booking.revision;
            const r = await fetch(
              pendingEdit ? "/api/admin/business-applications" : "/api/admin/inventory/local-bookings",
              {
                method: pendingEdit ? "PATCH" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  id: data.booking.id,
                  revision: data.booking.revision,
                  action: pendingEdit ? "edit" : undefined,
                  review_revision: data.booking.review_revision,
                  source_application_id: data.booking.source_application_id,
                  booking_status: "registered",
                  shared_payload: { ...payload, transport, delivery_fee: delivery, rental_fee: rental },
                }),
              },
            );
            const body = await r.json();
            if (!r.ok) throw Error(body.error);
            if (body.syncWarning) {
              setError(body.syncWarning);
              const fresh = await fetch(
                `/api/admin/inventory/local-confirmations?key=local:${data.booking.id}`,
                { cache: "no-store" },
              ).then((r) => r.json());
              if (fresh.booking) setData(fresh);
              return;
            }
            if (editRequest) {
              onCompleteNavigate?.();
              return;
            }
            setSaved(true);
            if (applicationData) router.refresh();
          },
        }}
      />
    </div>
  );
}
