"use client";
import { adminRange } from "@/lib/inventory/admin-reservation";
import type { LocalBooking } from "@/lib/inventory/custom-category";
import { LocalConfirmationForm } from "./local-confirmation-form";
import { LocalShippingRetry } from "./local-shipping-retry";
import { LocalBillingSummary } from "./local-billing-summary";
import { InventoryCaseCancel } from "./inventory-case-cancel";
import { InventoryShipmentTracking } from "./inventory-shipment-tracking";
import { InventoryUnitPuzzle } from "./inventory-unit-puzzle";
import { MonthlyBillingManager } from "./monthly-billing-manager";
import { StaffNameField } from "./staff-name-field";
import { useFormDraft, DraftNotice } from "@/components/drafts/form-draft";
import { InventoryExtensionFlag } from "./inventory-extension-flag";
import { InventoryShippingPlan } from "./inventory-shipping-plan";
import type { TransportInput } from "@/lib/inventory/shipping-policy";
import { InventoryConfirmationForm } from "./inventory-confirmation-form";
import { postInventorySave } from "@/lib/inventory/save-client";
import { bookingEditBaseline } from "@/lib/inventory/booking-bundles";
import { InventoryEquipmentLines, type EquipmentLine } from "./inventory-equipment-lines";
import { supportsScreen } from "@/lib/inventory/shared-screen";
import type { InventoryUnitChoice } from "./inventory-unit-select";
import { holdPhases, isHoldPhase, type HoldPhase } from "@/lib/inventory/hold-workflow";
import { InventoryHoldWorkflow } from "./inventory-hold-workflow";
import { InventoryMemo } from "./inventory-memo";
import { InventoryCopyForm } from "./inventory-copy-form";
import {
  initialInventoryDates,
  autoEditInventoryDate,
  editInventoryShipping,
} from "@/lib/inventory/date-defaults";
import type { InventoryRecord } from "@/lib/inventory/model";
import { DspHandover, useDspHandover } from "./dsp-handover";
import { BookingOverview } from "./booking-overview";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { BoardBooking } from "@/lib/inventory/board";
import type { CapacityItem } from "@/lib/inventory/availability";
import { InventoryUnitSelect } from "./inventory-unit-select";
export function InventoryBookingEditor({
  booking,
  itemId,
  items,
  staff,
  version,
  onClose,
  onUnitSaved,
  requests,
  onCopyStart,
  onCopyEnd,
  local,
}: {
  booking: BoardBooking;
  itemId: string;
  items: CapacityItem[];
  staff: { id: string; name: string }[];
  version: number;
  onClose: () => void;
  onUnitSaved?: (requested: number, saved: number) => void;
  local?: { case: LocalBooking; category: string };
  onCopyStart?: () => void;
  onCopyEnd?: () => void;
  requests: InventoryRecord[];
}) {
  const editHeading = useRef<HTMLHeadingElement>(null);
  const datesHeading = useRef<HTMLHeadingElement>(null);
  const jump = (target: HTMLHeadingElement | null) => {
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  };
  const registeredLocal = local?.case.booking_status === "registered";
  const hasRequest = booking.kind === "request" || registeredLocal;
  const detailId = local ? "local-" + local.case.id : booking.id;
  const trackingKey = local ? `local:${local.case.id}` : booking.key;
  const [localWarning, setLocalWarning] = useState("");
  const [puzzleOpen, setPuzzleOpen] = useState(false);
  const [monthlyOpen, setMonthlyOpen] = useState(false),
    [monthlyPlanned, setMonthlyPlanned] = useState(false);
  items = items.filter((i) => i.is_active !== false || i.id === itemId);
  const [transport, setTransport] = useState<TransportInput>(booking.transport ?? { address: "" });
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [extending, setExtending] = useState(false);
  const [additions, setAdditions] = useState<EquipmentLine[]>([]);
  const [operationId, setOperationId] = useState(() => crypto.randomUUID());
  const [savedJob, setSavedJob] = useState("");
  const [screen, setScreen] = useState(booking.screenQuantity ?? 0);
  const [holdPhase, setHoldPhase] = useState<HoldPhase>(booking.holdPhase ?? "hold");
  const [status, setStatus] = useState(
      booking.status === "registered" || booking.holdPhase === "shipping_entered" ? "registered" : "hold",
    ),
    [managementNo, setManagementNo] = useState(booking.managementNo);
  const [requestKey, setRequestKey] = useState("");
  const [form, setForm] = useState({
    item_id: itemId,
    staff: booking.staff,
    staffExternal: booking.staffExternal ?? false,
    store: booking.store,
    ...initialInventoryDates(
      booking.start,
      booking.end,
      booking.delivery,
      booking.pickup,
      booking.shippingBase?.from ?? booking.from,
      booking.shippingBase?.to ?? booking.to,
      booking.deliveryRequired !== false,
      booking.pickupRequired !== false,
    ),
  });
  const [number, setNumber] = useState<InventoryUnitChoice>(booking.unitNumber ?? "auto");
  const [numberSelected, setNumberSelected] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [deleting, setDeleting] = useState(false);
  const related = requests.filter(
    (r) => r.booking.bundleKey === booking.bundleKey && !!booking.bundleKey && !r.deleted,
  );
  const [baseline, setBaseline] = useState(() => bookingEditBaseline(related));
  const [conflict, setConflict] = useState<{
    latestBaseline: string;
    latest: {
      item: string;
      number: number | null;
      store: string;
      staff: string;
      start: string;
      end: string;
      managementNo: string;
    }[];
  } | null>(null);
  const [manualDates, setManualDates] = useState<string[]>([]);
  const set = (key: keyof typeof form, value: string) => {
    const manual = ["delivery", "pickup", "from", "to"].includes(key)
      ? Array.from(new Set([...manualDates, key]))
      : manualDates;
    setManualDates(manual);
    setTransport((p) => ({ ...p, confirmed: false }));
    setForm((prev) => ({
      ...prev,
      ...(["start", "end", "delivery", "pickup", "from", "to"].includes(key)
        ? autoEditInventoryDate(
            prev,
            key as keyof import("@/lib/inventory/date-defaults").InventoryDates,
            value,
            manual,
          )
        : { [key]: value }),
    }));
  };
  const dsp = useDspHandover(
    booking.awaitingRequestId ||
      booking.status === "blocked" ||
      (booking.kind === "request" && !booking.managementNo)
      ? undefined
      : booking.key,
  );
  const [initialConfirmationDraft] = useState(() =>
    JSON.stringify({ form, transport, screen, number, additions }),
  );
  const draft = useFormDraft(
    `booking:${booking.key}`,
    {
      form,
      transport,
      screen,
      number,
      numberSelected,
      additions,
      holdPhase,
      status,
      managementNo,
      requestKey,
      confirming,
      extending,
      manualDates,
      operationId,
    },
    {
      form: setForm,
      transport: setTransport,
      screen: setScreen,
      number: setNumber,
      numberSelected: setNumberSelected,
      additions: setAdditions,
      holdPhase: setHoldPhase,
      status: setStatus,
      managementNo: setManagementNo,
      requestKey: setRequestKey,
      confirming: setConfirming,
      extending: setExtending,
      manualDates: setManualDates,
      operationId: setOperationId,
    },
    true,
    bookingEditBaseline(related),
  );
  async function save(action: "edit" | "delete" | "link", beginConfirmation = false) {
    if (action !== "delete" && !(await dsp.persist())) return;
    if (
      beginConfirmation &&
      JSON.stringify({ form, transport, screen, number, additions }) === initialConfirmationDraft
    ) {
      setError("");
      setConfirming(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (local) {
        const operation =
          action === "delete"
            ? {
                url: "/api/admin/inventory/local-controls",
                body: { key: booking.key, action: "hide", version, revision: local.case.revision },
              }
            : {
                url: "/api/admin/inventory/local-bookings",
                body: {
                  id: local.case.id,
                  revision: local.case.revision,
                  calendar: {
                    ...form,
                    ...adminRange(form),
                    key: booking.key,
                    unit_number: number,
                    transport,
                    additions,
                    holdPhase,
                  },
                },
              };
        const { response, data } = await postInventorySave(operation.url, operation.body);
        if (!response.ok) throw Error(data.error || "予定を保存できませんでした。");
        draft.clear();
        if (data.syncWarning) {
          setLocalWarning(data.syncWarning);
          return;
        }
        if (beginConfirmation) {
          setConfirming(true);
          return;
        }
        router.refresh();
        onClose();
        return;
      }
      if (
        action === "edit" &&
        !beginConfirmation &&
        status === "hold" &&
        booking.status === "hold" &&
        holdPhase !== (booking.holdPhase ?? "hold") &&
        JSON.stringify({ form, transport, screen, number, additions }) === initialConfirmationDraft
      ) {
        const { response, data } = await postInventorySave("/api/admin/inventory/hold-workflow", {
          key: booking.key,
          version,
          phase: holdPhase,
          cancel: false,
        });
        if (!response.ok) throw Error(data.error);
        draft.clear();
        router.refresh();
        onClose();
        return;
      }
      const { response: res, data } = await postInventorySave(
        action === "edit" ? "/api/admin/inventory/bundles" : "/api/admin/inventory/operations",
        {
          action,
          operation_id: operationId,
          additions,
          key: booking.key,
          version,
          baseline,
          patch: {
            ...form,
            ...adminRange(form),
            transport,
            screenQuantity: screen,
            ...(status === "hold" && booking.status !== "blocked" ? { holdPhase } : {}),
            ...(booking.kind !== "request" && booking.status !== "blocked"
              ? {
                  status: beginConfirmation ? "hold" : status,
                  managementNo: beginConfirmation ? "" : managementNo,
                }
              : {}),
          },
          unit_number: number,
          ...(numberSelected ? { unit_selected: true } : {}),
          request_key: requestKey,
        },
      );
      if (!res.ok) {
        if (data.code === "target_changed") setConflict(data);
        throw Error(data.error);
      }
      router.refresh();
      if (data.sync && data.sync.status !== "succeeded") {
        setSavedJob(data.job_id);
        setError(data.sync.error || "申請・在庫は保存済みです。kintoneへの反映を再試行してください。");
        return;
      }
      if (beginConfirmation) {
        setOperationId(crypto.randomUUID());
        setConfirming(true);
        return;
      }
      draft.clear();
      if (
        action === "edit" &&
        typeof number === "number" &&
        Number.isInteger(data.unitNumber) &&
        (number !== booking.unitNumber || data.unitNumber !== number)
      ) {
        onUnitSaved?.(number, data.unitNumber);
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存できませんでした");
    } finally {
      setBusy(false);
    }
  }
  async function retry() {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/inventory/changes/${savedJob}/retry`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      router.refresh();
      if (data.status === "succeeded") onClose();
      else setError(data.error || "連携処理中です。少し待って再試行してください。");
    } catch (e) {
      setError(e instanceof Error ? e.message : "再試行できませんでした");
    } finally {
      setBusy(false);
    }
  }

  const overview = (
    <BookingOverview booking={booking} item={items.find((i) => i.id === itemId)?.name ?? "商品未設定"} />
  );
  if (booking.awaitingRequestId)
    return (
      <>
        {overview}
        <section className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <h3 className="font-semibold text-indigo-950">紐付け先の申請は本登録待ちです</h3>
          <p className="text-sm leading-6 text-indigo-900">
            この在庫確保は、本登録が完了するまでカレンダーに残ります。内容の変更や本登録は、紐付け先の申請から行ってください。
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/admin/requests/${booking.awaitingRequestId}/edit`}
              className="min-h-11 rounded-lg border bg-white px-3 py-3 text-sm font-semibold text-indigo-700"
            >
              申請内容を修正
            </Link>
            <Link
              href={`/admin/requests/${booking.awaitingRequestId}#request-approval`}
              className="min-h-11 rounded-lg bg-indigo-600 px-3 py-3 text-sm font-semibold text-white"
            >
              申請を確認・本登録へ進む
            </Link>
          </div>
        </section>
        <InventoryCaseCancel
          bookingKey={booking.key!}
          number={booking.managementNo}
          store={booking.store}
          version={version}
          onSaved={onClose}
        />
        <InventoryHoldWorkflow
          booking={booking}
          records={requests}
          version={version}
          allowCancel={booking.kind !== "request" && !booking.awaitingRequestId && !booking.managementNo}
          onSaved={onClose}
        />
        <InventoryMemo booking={booking} staffName={form.staff} version={version} onSaved={onClose} />
      </>
    );
  if (puzzleOpen)
    return (
      <InventoryUnitPuzzle
        bookingKey={booking.key!}
        onBack={() => setPuzzleOpen(false)}
        onSaved={() => {
          draft.clear();
          onClose();
        }}
      />
    );
  if (local && confirming)
    return (
      <LocalConfirmationForm
        bookingKey={`local:${local.case.id}`}
        onBack={() => {
          setConfirming(false);
          setStatus("hold");
          router.refresh();
        }}
        onCompleteNavigate={onClose}
      />
    );
  if (confirming)
    return (
      <InventoryConfirmationForm
        onCompleteNavigate={onClose}
        bookingKey={booking.key!}
        onBack={() => {
          setConfirming(false);
          setStatus("hold");
        }}
      />
    );
  if (extending)
    return (
      <InventoryCopyForm
        booking={booking}
        staff={staff}
        onClose={onClose}
        onBack={() => {
          setExtending(false);
          onCopyEnd?.();
        }}
      />
    );
  return (
    <div className="booking-panel">
      {overview}
      <div className="bo-actions">
        <button type="button" onClick={() => jump(editHeading.current)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m4 15 12-12 5 5-12 12-6 1zM13 6l5 5" />
          </svg>
          予定を編集
        </button>
        <button type="button" onClick={() => jump(datesHeading.current)}>
          日程・配送を編集
        </button>
        {hasRequest && (booking.managementNo || registeredLocal) && (
          <Link
            onClick={(e) => {
              if (dsp.dirty || dsp.busy) {
                e.preventDefault();
                const fold = dsp.panel.current?.closest("details");
                if (fold) fold.open = true;
                dsp.panel.current?.scrollIntoView({ block: "nearest" });
                setError("DSPへの共有事項を保存してから進んでください。");
              }
            }}
            href={`/admin/requests/${detailId}/edit`}
            className="mb-3 flex min-h-11 items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-900"
          >
            <span>申請内容を修正</span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        <button
          type="button"
          onClick={() => {
            if (
              dsp.dirty ||
              dsp.busy ||
              JSON.stringify({ form, transport, screen, number, additions }) !== initialConfirmationDraft
            ) {
              setError("未保存の変更があります。先に「変更を保存」してから番号を移動してください。");
              return;
            }
            setPuzzleOpen(true);
          }}
          aria-label="機器番号を移動・入れ替え"
        >
          <span>番号移動・入替</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
      {error && <p className="mb-3 rounded-lg bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
      <DraftNotice draft={draft} />
      {dsp.key && (
        <details className="bo-fold" open={!!dsp.error || dsp.dirty || undefined}>
          <summary>
            DSPへの共有事項
            <small>
              {dsp.error
                ? "要確認"
                : dsp.dirty
                  ? "未保存"
                  : dsp.current?.message
                    ? "伝言あり"
                    : "配送会社に公開"}
            </small>
          </summary>
          <DspHandover editor={dsp} />
        </details>
      )}

      {local && (localWarning || (registeredLocal && !booking.managementNo)) && (
        <div role="alert" className="my-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p>{localWarning || "申請は保存済みです。配送管理への連携状況を確認してください。"}</p>
          <LocalShippingRetry id={local.case.id} />
        </div>
      )}
      {booking.kind === "request" && !booking.managementNo && (
        <section className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <h3 className="text-sm font-semibold text-indigo-950">この予定は本登録待ちです</h3>
          <p className="mt-2 text-xs leading-6 text-indigo-900">
            申請は作成済みです。同じ申請を承認すると、新しい管理番号を発行して本登録します。機器番号は引き継ぎます。
          </p>
          <Link
            href={`/admin/requests/${booking.id}#request-approval`}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            本登録へ進む（管理番号を発行）
          </Link>
          <p className="mt-2 text-xs text-slate-600">
            この画面で変更した内容は「変更を保存」してから進んでください。集荷先などの不足情報は、本登録画面でも入力できます。
          </p>
        </section>
      )}
      {related.length > 1 && (
        <details className="mb-2 rounded-lg border border-indigo-100 bg-indigo-50/50 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-semibold text-indigo-950">
            同じ案件の商品（{related.length}台）
            <span className="ml-2 font-normal text-indigo-700">
              {related
                .map((r) => (r.booking.unitNumber ? String(r.booking.unitNumber) + "号" : "未割当"))
                .join("・")}
            </span>
          </summary>
          <ul className="mt-2 space-y-1">
            {related.map((r) => (
              <li key={r.booking.key}>
                {items.find((i) => i.id === r.itemId)?.name}
                {r.booking.key === booking.key ? "（編集中）" : ""} ·{" "}
                {r.booking.unitNumber ? String(r.booking.unitNumber) + "号" : "未割当"}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-slate-500">
            日程・担当者・店舗は全商品で共通。商品と番号は編集中の機器だけに反映します。
          </p>
        </details>
      )}
      {booking.key && booking.managementNo && (
        <details className="bo-fold">
          <summary>配送・集荷の追跡番号を確認</summary>
          <InventoryShipmentTracking key={trackingKey} bookingKey={trackingKey!} />
        </details>
      )}
      <form
        className="bo-edit space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save("edit", status === "registered" && !booking.managementNo && !hasRequest);
        }}
      >
        <h3 className="bo-heading" tabIndex={-1} ref={editHeading}>
          予定の編集　商品・機器番号・担当者
        </h3>
        <fieldset disabled={busy || !!savedJob || monthlyPlanned} className="space-y-3">
          <p className="text-xs text-slate-500">
            {hasRequest
              ? booking.managementNo
                ? "日程・担当者・店舗は同じ案件の全商品に反映します。商品と機器番号は選択中の機器だけを変更します。"
                : "変更は保存済みの申請に反映します。本登録は上の「本登録へ進む」から行います。"
              : "在庫表の機器・日程を編集し、同じ案件の商品を追加できます。"}
          </p>
          {booking.kind === "imported" && (
            <section className="rounded-lg border border-indigo-200 bg-indigo-50 p-3">
              <label className="text-xs font-medium">
                申請と紐付け
                <select
                  aria-label="紐付ける申請"
                  value={requestKey}
                  onChange={(e) => setRequestKey(e.target.value)}
                  className="mt-1 block w-full rounded-lg border bg-white p-2 text-sm"
                >
                  <option value="">同じ商品の申請を選択</option>
                  {requests
                    .filter((r) => r.booking.kind === "request" && r.itemId === itemId)
                    .map((r) => (
                      <option key={r.booking.key} value={r.booking.key}>
                        {r.booking.managementNo || "番号未発行"}：{r.booking.store}（機材
                        {Number(r.booking.key?.split(":").at(-1) ?? 0) + 1}） · {r.booking.start}〜
                        {r.booking.end}
                        {r.deleted ? "（在庫表で非表示）" : ""}
                      </option>
                    ))}
                </select>
              </label>
              <p className="my-2 text-[11px] text-slate-600">
                現在の機器番号を引き継ぎ、申請の管理番号・配送日・集荷日を反映します。非表示の申請は在庫表へ戻ります。
              </p>
              <button
                type="button"
                disabled={!requestKey || busy}
                onClick={() => void save("link")}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs text-white disabled:opacity-40"
              >
                選択した申請へ紐付ける
              </button>
            </section>
          )}
          {((!hasRequest && booking.status !== "blocked") || booking.status === "hold") && (
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs">
                登録区分
                <select
                  aria-label="登録区分"
                  value={status === "registered" ? "registered" : holdPhase}
                  onChange={(e) => {
                    if (isHoldPhase(e.target.value)) {
                      setStatus("hold");
                      setHoldPhase(e.target.value);
                    } else setStatus("registered");
                  }}
                  className="mt-1 block w-full rounded-lg border p-2 text-sm"
                >
                  {Object.entries(holdPhases)
                    .filter(([value]) => value !== "shipping_entered")
                    .map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  {booking.kind !== "request" && <option value="registered">本登録</option>}
                </select>
              </label>
              {status === "registered" && !!booking.managementNo && (
                <label className="text-xs">
                  管理番号
                  <input
                    aria-label="管理番号"
                    required
                    inputMode="numeric"
                    pattern="[0-9０-９]{1,20}"
                    maxLength={20}
                    value={managementNo}
                    onChange={(e) => setManagementNo(e.target.value)}
                    className="mt-1 block w-full rounded-lg border p-2 text-sm"
                  />
                </label>
              )}
            </div>
          )}
          {status === "registered" && !booking.managementNo && !hasRequest && (
            <section className="rounded-lg border border-indigo-200 bg-indigo-50 p-3">
              <p className="text-xs text-indigo-900">
                同じ案件の商品をまとめて申請し、本登録で管理番号を自動発行します。
              </p>
              <button
                type="button"
                onClick={() => void save("edit", true)}
                className="mt-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white"
              >
                申請情報を入力する
              </button>
            </section>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium">
              貸出する商品
              <select
                value={form.item_id}
                onChange={(e) => {
                  set("item_id", e.target.value);
                  setNumber("auto");
                  setNumberSelected(false);
                  if (!supportsScreen(items.find((i) => i.id === e.target.value)?.name ?? "")) setScreen(0);
                }}
                className="mt-1 block w-full rounded-lg border p-2 text-sm"
              >
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            <InventoryUnitSelect
              label="機器番号"
              version={version}
              itemId={form.item_id}
              {...adminRange(form)}
              group={booking.group}
              value={number}
              onChange={(next) => {
                setNumber(next);
                setNumberSelected(typeof next === "number");
              }}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <StaffNameField
              value={form.staff}
              external={form.staffExternal}
              options={staff.map((s) => s.name)}
              onExternalChange={(external) => setForm((p) => ({ ...p, staffExternal: external }))}
              onChange={(name) => set("staff", name)}
            />
            <label className="text-xs">
              店舗名
              <input
                required
                maxLength={200}
                className="mt-1 block w-full rounded-lg border p-2 text-sm"
                value={form.store}
                onChange={(e) => set("store", e.target.value)}
              />
            </label>
          </div>
          {supportsScreen(items.find((i) => i.id === form.item_id)?.name ?? "") && (
            <label className="flex items-center gap-2 rounded-lg bg-indigo-50 p-3 text-xs text-indigo-900">
              <input
                type="checkbox"
                checked={screen === 1}
                onChange={(e) => setScreen(e.target.checked ? 1 : 0)}
              />
              背景スクリーンを1枚貸出する（大小共通在庫）
            </label>
          )}
          <h3 className="bo-heading" tabIndex={-1} ref={datesHeading}>
            配送・集荷と利用日
          </h3>
          {booking.slotDelivery && (
            <p className="text-[11px] text-slate-400">
              この商品の配送要否はレンタル管理内の指定です。kintoneには連携されません。
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            {(["delivery", "pickup"] as const).map((kind) => {
              const required = form[kind === "delivery" ? "deliveryRequired" : "pickupRequired"] !== false,
                mode = transport[`${kind}Arrangement`] ?? "normal";
              return (
                <div key={kind}>
                  <label className="block text-xs">
                    {kind === "delivery" ? "配送" : "集荷"}の手配
                    <select
                      aria-label={kind === "delivery" ? "配送の手配" : "集荷の手配"}
                      value={required ? mode : "none"}
                      onChange={(e) => {
                        const mode = e.target.value,
                          enabled = mode !== "none",
                          charter = mode === "charter";
                        setTransport((p) => ({
                          ...p,
                          [`${kind}Arrangement`]: charter ? "charter" : "normal",
                          [`${kind}Time`]: charter ? (p[`${kind}Time`] ?? "") : "",
                          confirmed: false,
                        }));
                        setForm((p) => ({ ...p, ...editInventoryShipping(p, kind, enabled, charter) }));
                      }}
                      className="mt-1 block w-full rounded-lg border bg-white p-2 text-sm"
                    >
                      <option value="normal">通常配送</option>
                      <option value="charter">チャーター便</option>
                      <option value="none">{kind === "delivery" ? "配送なし" : "集荷なし"}</option>
                    </select>
                  </label>
                  {required && mode === "charter" && (
                    <label className="mt-2 block text-xs">
                      {kind === "delivery" ? "納品" : "集荷"}時刻
                      <input
                        aria-label={kind === "delivery" ? "納品時刻" : "集荷時刻"}
                        type="time"
                        required={booking.status === "registered"}
                        value={transport[`${kind}Time`] ?? ""}
                        onInput={(e) => {
                          const time = e.currentTarget.value;
                          setTransport((p) => ({ ...p, [`${kind}Time`]: time }));
                        }}
                        onChange={(e) => {
                          const time = e.currentTarget.value;
                          setTransport((p) => ({ ...p, [`${kind}Time`]: time }));
                        }}
                        className="mt-1 block w-full rounded-lg border bg-white p-2 text-sm"
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
          <InventoryShippingPlan
            value={transport}
            onChange={setTransport}
            dates={form}
            names={[form.item_id, ...additions.map((l) => l.item_id)].map(
              (id) => items.find((i) => i.id === id)?.name ?? "",
            )}
          />
          <p className="text-[11px] text-slate-500">
            納品日は利用開始の前日、集荷日は利用終了の翌日に自動設定します。各日付は手動で変更でき、変更した日付は保持します。出荷・移動・返却・点検の余裕日数は空き判定に含めません。
          </p>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["start", "利用開始"],
                ["end", "利用終了"],
                ["delivery", "納品日"],
                ["pickup", "集荷日"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="text-xs">
                {label}
                <input
                  type="date"
                  required={key !== "delivery" && key !== "pickup"}
                  min={"2000-01-01"}
                  max="2100-12-31"
                  disabled={
                    (key === "delivery" && form.deliveryRequired === false) ||
                    (key === "pickup" && form.pickupRequired === false)
                  }
                  value={form[key]}
                  onInput={(e) => set(key, e.currentTarget.value)}
                  onChange={(e) => set(key, e.currentTarget.value)}
                  className="mt-1 block w-full rounded-lg border p-2 text-sm"
                />
              </label>
            ))}
          </div>
          <section className="space-y-2 border-t pt-3">
            <p className="text-xs font-medium">
              商品の追加{hasRequest || local ? "（申請全体で5台まで）" : ""}
            </p>
            <InventoryEquipmentLines
              lines={additions}
              onChange={setAdditions}
              items={items}
              version={version}
              {...adminRange(form)}
            />
            {additions.length < 20 && (
              <button
                type="button"
                onClick={() =>
                  setAdditions((p) => [
                    ...p,
                    { item_id: form.item_id, quantity: 1, screen_quantity: 0, numbers: ["auto"] },
                  ])
                }
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-700"
              >
                ＋ 商品を追加（同じ商品も選べます）
              </button>
            )}
          </section>
        </fieldset>
        {savedJob && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void retry()}
            className="rounded-lg bg-amber-600 px-3 py-2 text-sm text-white"
          >
            kintone反映を再試行
          </button>
        )}
        {conflict && (
          <section className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
            <p className="font-semibold">最新の登録内容（入力中の内容は保持しています）</p>
            <ul className="my-2 space-y-1">
              {conflict.latest.map((r, i) => (
                <li key={i}>
                  {r.item} · {r.number ? `${r.number}号` : "未割当"} · {r.managementNo || "（仮）"}：{r.store}{" "}
                  · {r.staff} · {r.start}〜{r.end}
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="rounded border bg-white px-3 py-2"
              onClick={() => {
                setBaseline(conflict.latestBaseline);
                setConflict(null);
                setError("");
              }}
            >
              最新内容を確認・入力を保持して続ける
            </button>
          </section>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-800">
            {error}
          </p>
        )}
        <p className="text-[11px] text-slate-500">
          「予定だけ削除」はこの機器を在庫表で非表示にします。案件全体の取り消しは下の「案件をキャンセル」を使用してください。
        </p>
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <button
            disabled={busy || !!savedJob}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy
              ? "保存中…"
              : status === "registered" && !booking.managementNo && !hasRequest
                ? "申請情報を入力して本登録へ"
                : "変更を保存"}
          </button>
          {hasRequest && (
            <Link href={booking.href} className="px-2 text-xs text-indigo-700 underline">
              {booking.status === "hold" ? "新規申請を開いて本確定" : "元の申請"}
            </Link>
          )}
          {booking.source && <span className="text-[10px] text-slate-500">元記載：{booking.source}</span>}
          <button
            disabled={busy || !!savedJob}
            type="button"
            className="ml-auto rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-600"
            onClick={() => setDeleting(true)}
          >
            予定だけ削除
          </button>
        </div>
        {deleting && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm">
            <p>
              この機器の予定だけを在庫表から非表示にします。案件のキャンセルではありません。元の申請・売上・kintoneの申請と配送レコードは残ります。
            </p>
            <div className="mt-2 flex gap-3">
              <button
                disabled={busy || !!savedJob}
                type="button"
                className="rounded bg-rose-700 px-3 py-2 text-white"
                onClick={() => void save("delete")}
              >
                この予定だけ非表示にする
              </button>
              <button type="button" onClick={() => setDeleting(false)}>
                戻る
              </button>
            </div>
          </div>
        )}
      </form>
      <InventoryExtensionFlag booking={booking} />
      {hasRequest && (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => setMonthlyOpen((v) => !v)}
            className="min-h-11 text-sm font-semibold text-indigo-700 underline"
          >
            月別の請求・売上
          </button>
          {monthlyOpen &&
            (local ? (
              <LocalBillingSummary booking={local.case} />
            ) : (
              <MonthlyBillingManager requestId={booking.id} onPlanSaved={() => setMonthlyPlanned(true)} />
            ))}
        </div>
      )}
      {monthlyPlanned && (
        <p className="mb-3 rounded-lg bg-indigo-50 p-3 text-xs text-indigo-900">
          月別に分割しました。追加の修正は、上の一覧から各月の申請を開いて行えます。
        </p>
      )}
      {booking.managementNo && (
        <details className="bo-fold">
          <summary>延長・追加貸出の申請を作成</summary>
          <fieldset disabled={busy || !!savedJob || monthlyPlanned}>
            <div className="rounded-xl border border-violet-200 bg-violet-50 p-3">
              <button
                type="button"
                onClick={() => {
                  if (
                    dsp.dirty ||
                    dsp.busy ||
                    JSON.stringify({ form, transport, screen, number, additions }) !==
                      initialConfirmationDraft
                  ) {
                    setError(
                      "未保存の変更があります。先に「変更を保存」してから延長・追加貸出を開いてください。",
                    );
                    return;
                  }
                  setExtending(true);
                  onCopyStart?.();
                }}
                className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white"
              >
                延長・追加貸出（新しい申請）
              </button>
              <p className="mt-2 text-xs text-violet-900">
                内容をコピーし、別の請求月・別の管理番号の申請を作成します。元の予定は変更しません。
              </p>
            </div>
          </fieldset>
        </details>
      )}
      {booking.status !== "blocked" &&
        (hasRequest || !!booking.managementNo || !!booking.awaitingRequestId) && (
          <InventoryCaseCancel
            bookingKey={booking.key!}
            number={booking.managementNo}
            revision={local?.case.revision}
            store={booking.store}
            version={version}
            disabled={busy || !!savedJob}
            onSaved={() => {
              draft.clear();
              onClose();
            }}
          />
        )}
      <InventoryHoldWorkflow
        booking={booking}
        records={requests}
        category={local?.category}
        version={version}
        allowCancel={booking.kind !== "request" && !booking.awaitingRequestId && !booking.managementNo}
        onSaved={onClose}
      />
      <details className="bo-fold">
        <summary>
          社内メモ<small>{booking.memo ? "メモあり" : "社内のみ"}</small>
        </summary>
        <InventoryMemo booking={booking} staffName={form.staff} version={version} onSaved={onClose} />
      </details>
    </div>
  );
}
