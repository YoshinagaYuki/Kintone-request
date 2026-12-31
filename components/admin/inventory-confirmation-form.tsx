"use client";
import {
  ConfirmationOverview,
  RegistrationHeading,
  RegistrationMessage,
  feesTotal,
  type RegistrationSummary,
} from "./confirmation-overview";
import {
  activeShippingDates,
  activeTransport,
  readShippingRequirements,
  bothRequired,
} from "@/lib/inventory/shipment-requirements";
import { useDspHandover } from "./dsp-handover";
import { ConfirmationArrangements } from "./confirmation-arrangements";
import { parseTransport, type TransportInput } from "@/lib/inventory/shipping-policy";
import { MonthlyBillingFields } from "./monthly-billing-fields";
import {
  followMonthlyShipping,
  canSplitRange,
  monthlyBills,
  validateMonthlyBills,
  type MonthlyBill,
} from "@/lib/inventory/monthly-billing";
import { InventoryRegistrationComplete } from "./inventory-completion";
import { useFormDraft } from "@/components/drafts/form-draft";
import type { ConfirmationConflict } from "@/lib/inventory/confirmation-conflicts";
import { ApprovalFeeFields } from "./approval-fee-fields";
import { parseFee } from "@/lib/approval-fees";
import { useEffect, useRef, useState } from "react";
import {
  ApplyForm,
  type ApplyFormType,
  type TezukuruInitialValues,
  type ProductItem,
} from "../apply/apply-form";
import type { RentalPlan } from "@/types/request";
import { useRouter } from "next/navigation";
import { AllmightApplyForm, type AllmightInitialValues } from "../apply/allmight-apply-form";
import { postInventorySave } from "@/lib/inventory/save-client";
type Defaults = {
  transport?: TransportInput;
  range?: { start: string; end: string; delivery: string; pickup: string };
  business?: string;
  formTypes?: ApplyFormType[];
  rentalPlans?: RentalPlan[];
  productItems?: ProductItem[];
  minimumOrderQuantity?: number;
  formTypeId: string;
  version: number;
  baseline: string;
  initialValues: AllmightInitialValues & TezukuruInitialValues;
  deliveryRequired: boolean;
  pickupRequired: boolean;
  staff: { id: string; name: string }[];
  lines: { name: string; number: number | null }[];
};
export function InventoryConfirmationForm({
  bookingKey,
  onBack,
  onCompleteNavigate,
}: {
  bookingKey: string;
  onBack: () => void;
  onCompleteNavigate?: () => void;
}) {
  const [requirements, setRequirements] = useState(bothRequired);
  const [summary, setSummary] = useState<RegistrationSummary>();
  const previousRange = useRef<Defaults["range"]>(undefined);
  const [transport, setTransport] = useState<TransportInput>({ address: "" });
  const [monthlyEnabled, setMonthlyEnabled] = useState(false),
    [monthlyRows, setMonthlyRows] = useState<MonthlyBill[]>([]),
    [monthlyOperation] = useState(() => crypto.randomUUID());
  const [monthlyBilling, setMonthlyBilling] = useState(false);
  const dsp = useDspHandover(bookingKey);
  const [registered, setRegistered] = useState(false),
    [allocationWarning, setAllocationWarning] = useState(false);
  const router = useRouter(),
    [loadAttempt, setLoadAttempt] = useState(0),
    [billing, setBilling] = useState(""),
    [data, setData] = useState<Defaults | null>(null),
    [error, setError] = useState(""),
    [id] = useState(() => crypto.randomUUID()),
    [saved, setSaved] = useState(""),
    [conflict, setConflict] = useState<{
      latestBaseline: string;
      latest: { name: string; number: number | null; store: string; start: string; end: string }[];
      deliveryRequired: boolean;
      pickupRequired: boolean;
    } | null>(null);
  useEffect(() => {
    let stopped = false;
    fetch(`/api/admin/inventory/confirmations?key=${encodeURIComponent(bookingKey)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        if (stopped) return;
        if (d.existingRequestId) setSaved(d.existingRequestId);
        else {
          previousRange.current = d.range;
          if (d.range && canSplitRange(d.range))
            setMonthlyRows((previous) =>
              previous.length
                ? previous
                : monthlyBills(d.range.start, d.range.end, d.range.delivery, d.range.pickup),
            );
          setData(d);
          setRequirements(readShippingRequirements(undefined, d));
          setTransport(d.transport ?? { address: "" });
          setDeliveryFee(d.initialValues?.shippingFee ?? "");
        }
      })
      .catch((e) => {
        if (!stopped)
          setError(
            e.name === "TimeoutError"
              ? "情報の取得に時間がかかっています。下のボタンから再取得してください。"
              : e.message,
          );
      });
    return () => {
      stopped = true;
    };
  }, [bookingKey, loadAttempt]);
  const [inventoryConflicts, setInventoryConflicts] = useState<ConfirmationConflict[]>([]);
  const [deliveryFee, setDeliveryFee] = useState(""),
    [rentalFee, setRentalFee] = useState("");
  const draft = useFormDraft(
    `confirmation-fees:${bookingKey}`,
    { requirements, transport, deliveryFee, rentalFee, billing, monthlyEnabled, monthlyRows },
    {
      requirements: setRequirements,
      transport: setTransport,
      deliveryFee: setDeliveryFee,
      rentalFee: setRentalFee,
      billing: setBilling,
      monthlyEnabled: setMonthlyEnabled,
      monthlyRows: setMonthlyRows,
    },
    !!data,
    data?.baseline ?? "",
  );
  useEffect(() => {
    const previous = previousRange.current;
    if (!summary || !previous) return;
    const next = {
      start: summary.start,
      end: summary.end,
      delivery: requirements.deliveryRequired ? summary.delivery : previous.delivery,
      pickup: requirements.pickupRequired ? summary.pickup : previous.pickup,
    };
    if (!canSplitRange(next)) return;
    previousRange.current = next;
    setMonthlyRows((rows) => followMonthlyShipping(rows, previous, next));
  }, [summary, requirements]);
  async function submit(payload: Record<string, unknown>) {
    setInventoryConflicts([]);
    const selectedTransport = activeTransport(transport, requirements);
    parseTransport(selectedTransport);
    const selectedRows = monthlyRows.map((row) => activeShippingDates(row, requirements));
    if (monthlyEnabled) validateMonthlyBills(selectedRows);
    parseFee(deliveryFee, "配送費");
    parseFee(rentalFee, "レンタル費用");
    if (data?.business === "tezukuru" && !billing) throw Error("料金区分を選択してください");
    payload = {
      ...payload,
      transport: selectedTransport,
      shipping_requirements: requirements,
      ...(data?.business === "tezukuru" ? { billing_type: billing } : {}),
    };
    if (!(await dsp.persist())) throw Error("DSPへの共有事項を確認してください。");
    const { response, data: result } = await postInventorySave("/api/admin/inventory/confirmations", {
      id,
      key: bookingKey,
      baseline: data!.baseline,
      payload,
    });
    if (!response.ok) {
      if (result.code === "inventory_conflict") setInventoryConflicts(result.conflicts ?? []);
      if (result.code === "target_changed") setConflict(result);
      throw Error(result.error);
    }
    setSaved(result.requestId);
    draft.clear();
    try {
      if (monthlyEnabled) {
        const settings = await fetch(`/api/admin/requests/${result.requestId}/monthly-billing`, {
            cache: "no-store",
          }),
          current = await settings.json();
        if (!settings.ok) throw Error(current.error);
        const response = await fetch(`/api/admin/requests/${result.requestId}/monthly-billing`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "plan",
              rows: selectedRows,
              operation_id: monthlyOperation,
              expected_updated_at: current.source?.updated_at,
            }),
          }),
          plan = await response.json();
        if (!response.ok) throw Error(plan.error);
      }
      if (result.staffReviewPending) {
        router.refresh();
        return;
      }
      if (result.status !== "registered") {
        if (!["pending", "register_failed"].includes(result.status))
          throw Error("申請は保存済みです。処理状況を下のリンクから確認してください");
        const approval = await fetch(
          `/api/admin/requests/${result.requestId}/${result.status === "pending" ? "approve" : "retry"}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              delivery_fee: deliveryFee,
              rental_fee: rentalFee,
              staff_name: payload.company_staff_name,
              staff_mode: payload.staff_mode,
              billing_type: payload.billing_type,
              rental_plan_id: payload.rental_plan_id,
            }),
          },
        );
        const a = await approval.json();
        if (!approval.ok)
          throw Error(
            `${a.error || "kintone連携を完了できませんでした"}。申請・入力は保存済みです。下の「保存済み申請」を開き、同じ申請から再試行してください。`,
          );
        setMonthlyBilling(!!a.monthlyBilling);
        setAllocationWarning(!!a.inventoryWarning);
        setRegistered(true);
      } else setRegistered(true);
      router.refresh();
    } catch (failure) {
      // The embedded form unmounts once the request exists. Keep retry guidance visible here.
      setError(
        failure instanceof Error
          ? failure.message
          : "申請は保存済みです。保存済み申請から連携状況を確認してください。",
      );
    }
  }
  if (registered && saved)
    return (
      <InventoryRegistrationComplete
        monthlyBilling={monthlyBilling || monthlyEnabled}
        requestId={saved}
        inventoryHref={`/admin/inventory/${data?.business === "tezukuru" ? "tezukuru" : "allmight"}`}
        warning={allocationWarning}
        onNavigate={onCompleteNavigate}
      />
    );
  const current = summary ?? {
    store: data?.initialValues.eventBooth || data?.initialValues.boothName || "",
    staff: data?.initialValues.companyStaffName ?? "",
    start: data?.range?.start ?? "",
    end: data?.range?.end ?? "",
    delivery: data?.range?.delivery ?? "",
    pickup: data?.range?.pickup ?? "",
  };
  return (
    <div className="registration-sheet">
      {data && !saved && (
        <ConfirmationOverview
          brand={data.business === "tezukuru" ? "てずくーる" : "オールマイト"}
          heading="仮押さえから本登録"
          lines={data.lines}
          summary={current}
          requirements={requirements}
        />
      )}
      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
          <p>{error}</p>
          {!data && !saved && (
            <button
              type="button"
              className="mt-2 rounded-lg border bg-white px-3 py-2"
              onClick={() => {
                setError("");
                setLoadAttempt((v) => v + 1);
              }}
            >
              本登録の情報を再取得する
            </button>
          )}
        </div>
      )}
      {inventoryConflicts.length > 0 && (
        <section role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <h3 className="font-bold text-amber-950">今回の条件で空き機器を確保できませんでした</h3>
          <p className="mt-2 text-xs leading-6 text-amber-900">
            利用日だけでなく、出荷・返却に必要な期間も含めて空きを確認しています。表示中の機器番号で重なっている予定は以下のとおりです。
          </p>
          <div className="mt-3 space-y-3">
            {inventoryConflicts.map((c, i) => (
              <div key={i} className="rounded-lg border border-amber-200 bg-white p-3">
                <h4 className="font-semibold">
                  {c.item} · {c.number}号
                </h4>
                <dl className="mt-2 grid gap-2 text-xs leading-6">
                  <div>
                    <dt className="font-medium text-slate-500">今回必要な確保期間</dt>
                    <dd>
                      {c.from} 〜 {c.to}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">重なっている予定</dt>
                    <dd>
                      {c.managementNo ? `管理番号 ${c.managementNo} · ` : ""}
                      {c.store}
                      <br />
                      {c.otherFrom} 〜 {c.otherTo}
                    </dd>
                  </div>
                  <div className="rounded bg-rose-50 px-2 text-rose-800">
                    <dt className="font-semibold">重複する日</dt>
                    <dd>
                      {c.overlapFrom} 〜 {c.overlapTo}
                    </dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-6 text-amber-950">
            輸送条件を満たす別の機器番号も見つかりませんでした。配送条件を調整する場合は、実際に発送・返却できる日程を確認してください。入力を修正して再度登録すると、改めて空きを確認します。
          </p>
        </section>
      )}
      {conflict && (
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
          <p className="font-semibold">仮押さえの最新内容</p>
          <ul className="my-2 space-y-1">
            {conflict.latest.map((r, i) => (
              <li key={i}>
                {r.name} · {r.number ? `${r.number}号` : "未割当"} · {r.store} · {r.start}〜{r.end}
              </li>
            ))}
          </ul>
          <p>入力中の申請情報は残しています。最新の商品・機器番号・配送条件を引き継いで続けます。</p>
          <button
            type="button"
            className="mt-2 rounded border bg-white p-2"
            onClick={() => {
              setData((d) =>
                d
                  ? {
                      ...d,
                      baseline: conflict.latestBaseline,
                      lines: conflict.latest,
                      deliveryRequired: conflict.deliveryRequired,
                      pickupRequired: conflict.pickupRequired,
                    }
                  : d,
              );
              setRequirements(readShippingRequirements(undefined, conflict));
              setConflict(null);
            }}
          >
            最新内容を確認して続ける
          </button>
        </section>
      )}
      {saved && (
        <section className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm">
          <p className="text-xs leading-6 text-indigo-950">
            申請・入力内容は保存済みです。修正後は同じ申請から承認できます。
          </p>
          <a
            className="block min-h-11 rounded-lg border bg-white p-3 text-indigo-700 underline"
            href={`/admin/requests/${saved}/edit`}
          >
            住所・申請内容を修正する
          </a>
          <a className="block min-h-11 p-2 text-indigo-700 underline" href={`/admin/requests/${saved}`}>
            保存済み申請を開いて承認する（重複作成しません）
          </a>
        </section>
      )}
      {!data && !saved && !error && <p>仮押さえを確認しています…</p>}
      {data && !saved && (
        <>
          <section className="registration-logistics">
            <RegistrationHeading />
            <ConfirmationArrangements
              value={transport}
              onChange={setTransport}
              requirements={requirements}
              onRequirements={setRequirements}
              dates={current}
            />
            <RegistrationMessage editor={dsp} />
          </section>
          <section className="registration-billing">
            <RegistrationHeading fees total={feesTotal(deliveryFee, rentalFee)} />
            <ApprovalFeeFields
              embedded
              material={data.business === "tezukuru"}
              delivery={deliveryFee}
              rental={rentalFee}
              onDelivery={setDeliveryFee}
              onRental={setRentalFee}
            />
            <MonthlyBillingFields
              requirements={requirements}
              enabled={monthlyEnabled}
              onEnabled={setMonthlyEnabled}
              rows={monthlyRows}
              onChange={setMonthlyRows}
            />
          </section>
          {data?.business === "tezukuru" ? (
            <>
              <label className="block text-sm font-medium">
                料金区分
                <select
                  aria-label="料金区分"
                  className="mt-1 block w-full rounded-lg border p-3"
                  value={billing}
                  onChange={(e) => setBilling(e.target.value)}
                >
                  <option value="">選択してください</option>
                  <option value="paid">有償イベント</option>
                  <option value="free">無償イベント</option>
                </select>
              </label>
              <p className="rounded-lg bg-slate-50 p-3 text-xs leading-6">
                貸出セットの台数と教材の個数は別管理です。教材・数量・請求情報を入力してください。利用期間は仮押さえの日程を引き継ぎます。
              </p>
              <ApplyForm
                draftKey={`confirmation:${bookingKey}`}
                draftBaseline={data.baseline}
                onDraftDiscard={draft.reset}
                formTypes={data.formTypes!}
                rentalPlans={data.rentalPlans!}
                productItems={data.productItems!}
                minimumOrderQuantity={data.minimumOrderQuantity!}
                initialValues={{
                  ...data.initialValues,
                  usageStart: data.range?.start,
                  usageEnd: data.range?.end,
                }}
                inventory={{
                  staff: data.staff,
                  ...requirements,
                  onSummaryChange: setSummary,
                  onBack,
                  onSubmit: submit,
                }}
              />
            </>
          ) : (
            data && (
              <AllmightApplyForm
                draftKey={`confirmation:${bookingKey}`}
                draftBaseline={data.baseline}
                onDraftDiscard={draft.reset}
                formTypeId={data.formTypeId}
                productOptions={data.lines.map((l) => l.name)}
                initialValues={data.initialValues}
                inventory={{
                  ...requirements,
                  onSummaryChange: setSummary,
                  staff: data.staff,
                  equipments: data.lines.map((l) => l.name),
                  onBack,
                  onSubmit: submit,
                }}
              />
            )
          )}
        </>
      )}
    </div>
  );
}
