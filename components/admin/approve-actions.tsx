"use client";
import {InventoryRegistrationComplete} from "./inventory-completion";
import {StaffNameField} from "./staff-name-field";
import{ApprovalCorrectionPicker}from'./approval-correction-picker';
import{approvalCorrections,correctionsSignature,type CorrectionHistory}from'@/lib/mail/approval-corrections';
import {approvalQuote} from '@/lib/allmight/approval-quote';
import {ApprovalFeeFields} from "./approval-fee-fields";
import {ShippingChoices} from "../apply/shipping-choices";
import {activeTransport,activeShippingDates,readShippingRequirements} from "@/lib/inventory/shipment-requirements";
import {approvalShippingDates,shipmentCorrectionLabels} from '@/lib/inventory/approval-shipping-dates';
import type{requestShipping}from'@/lib/inventory/request-shipping';

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { RequestStatus, RentalStatus } from "@/types/request";

export type ApprovePlanOption = { id: string; name: string };

/** 承認画面で確定するコンテンツ1件 */
export type ApproveContentSlot = {
  /** FMTラベル(例: コンテンツ1)。数量ラベルとの対応はこのキーで保たれる */
  label: string;
  /** 申請時の入力原文 */
  original: string;
  /** 自動選択された正式名称(低類似度なら空 = 選択してください) */
  suggested: string;
  /** 対応する数量(表示用) */
  quantity: string;
};

export function ApproveActions({
  requestId,
  correctionData={},correctionHistories=[],
  defaultCompanyName,
  shipping,
  tariffs,
  defaultDeliveryFee="",defaultRentalFee="",
  optionalShippingAddress=false,
  status,
  previewOk,
  confirmWarnings = [],
  usesRentalPlan = false,
  planSelectionRequired = false,
  rentalStatus = null,
  requestedPlanName = null,
  defaultPlanId = "",
  plans = [],
  contentSlots = [],
  itemOptions = [],
  staffInput = "",
  staffSuggested = "",
  staffScore = 0,
  staffAmbiguous = false,
  staffAmbiguousCandidates = [],
  staffOptions = [],
  requireBillingType = false,
  billingTypeDefault = "",
  dspHandoverNoteDefault = "",
  dspHandoverUnavailable = false,
}: {
  correctionData?:Record<string,unknown>;correctionHistories?:CorrectionHistory[];
  optionalShippingAddress?:boolean;
  tariffs?:Record<string,unknown>;
  defaultDeliveryFee?:string;defaultRentalFee?:string;
  shipping?:ReturnType<typeof requestShipping>;
  defaultCompanyName?:string;
  requestId: string;
  status: RequestStatus;
  previewOk: boolean;
  /** 未入力の「確認が必要な項目」。承認時の確認ダイアログにも表示する */
  confirmWarnings?: string[];
  /** レンタルプランを使う種別(てずくーる)か */
  usesRentalPlan?: boolean;
  /** プラン選択を必須にするか(旧申請で既にプラン確定済みなら false) */
  planSelectionRequired?: boolean;
  rentalStatus?: RentalStatus | null;
  /** 申請者が選択したプラン名(new_rental時) */
  requestedPlanName?: string | null;
  /** 選択初期値(承認済みプラン or 申請プラン) */
  defaultPlanId?: string;
  /** 有効なプラン一覧 */
  plans?: ApprovePlanOption[];
  /** 承認時に確定するコンテンツ欄(申請に入力があったものだけ) */
  contentSlots?: ApproveContentSlot[];
  /** 商品マスタの正式名称(有効なもののみ) */
  itemOptions?: string[];
  /** 弊社担当者氏名: 申請入力原文 */
  staffInput?: string;
  /** 自動選択された正式名称(低一致率/曖昧なら空) */
  staffSuggested?: string;
  /** 自動選択された候補の一致率(0〜1)。参考表示用 */
  staffScore?: number;
  /** 同一名字・僅差など曖昧で手動選択が必要か */
  staffAmbiguous?: boolean;
  /** 曖昧時の候補名(警告表示用) */
  staffAmbiguousCandidates?: string[];
  /** 担当者マスターの正式名称(有効なもののみ) */
  staffOptions?: string[];
  /** 料金区分(有償/無償)の選択を必須にするか(てずくーるのみ true) */
  requireBillingType?: boolean;
  /** 料金区分の初期値(承認済みなら 'paid'|'free'、未確定は '') */
  billingTypeDefault?: "" | "paid" | "free";
  /** DSP様共有事項の初期値(保存済みがあれば再利用表示。通常は空) */
  dspHandoverNoteDefault?: string;
  dspHandoverUnavailable?: boolean;
}) {
  const[shippingDates,setShippingDates]=useState({delivery:shipping?.dates.delivery??'',pickup:shipping?.dates.pickup??''});
  const originalRequirements=readShippingRequirements(undefined,shipping?.dates);
  const [requirements,setRequirements]=useState(originalRequirements);
  const choiceChanged=requirements.deliveryRequired!==originalRequirements.deliveryRequired || requirements.pickupRequired!==originalRequirements.pickupRequired;
  const selectedDates={...activeShippingDates(shippingDates,requirements),...(choiceChanged?{requirements}:{})};
  const[company,setCompany]=useState(defaultCompanyName??'');
  const [manualDelivery,setDeliveryFee]=useState<string|undefined>(defaultDeliveryFee||undefined);
  const [manualRental,setRentalFee]=useState<string|undefined>(defaultRentalFee||undefined);
  const[transport,setTransport]=useState(shipping?.transport??{address:''});
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planId, setPlanId] = useState(defaultPlanId);
  /** 成功後にボタンを「登録完了」で固定し、再送信を防ぐ(router.refresh 反映前の二重押下対策) */
  const [done, setDone] = useState(false);
  const [monthlyBilling,setMonthlyBilling]=useState(false);
  /** コンテンツ確定値(ラベル → 正式名称) */
  const [contents, setContents] = useState<Record<string, string>>(() =>
    Object.fromEntries(contentSlots.map((s) => [s.label, s.suggested]))
  );

  const quote=tariffs&&shipping&&status==='pending'
    ?approvalQuote(contentSlots.length?contentSlots.map(s=>contents[s.label]??''):shipping.names,{...shipping.dates,...requirements},activeTransport(transport,requirements),tariffs)
    :undefined;
  const deliveryFee=manualDelivery??String(quote?.delivery??'');
  const rentalFee=manualRental??String(quote?.rental??'');

  /** 未選択のコンテンツがある間は登録できない */
  const unselectedContents = contentSlots.filter((s) => !contents[s.label]);

  /** 弊社担当者(確定値)。担当者項目がある(=staffInputあり)場合は選択必須 */
  const [staffName, setStaffName] = useState(staffSuggested||staffInput);
  const [externalStaff,setExternalStaff]=useState(false);
  const staffRequired = staffInput.trim().length > 0;
  const staffUnselected = staffRequired && (!staffName.trim()||!externalStaff&&!staffOptions.includes(staffName));

  /** 料金区分(てずくーるのみ・初期未選択)。未選択では承認不可 */
  const [billingType, setBillingType] = useState<"" | "paid" | "free">(billingTypeDefault);
  const billingUnselected = requireBillingType && !billingType;

  /** DSP様共有事項(倉庫への引き継ぎ)。任意。改行保持。両事業共通 */
  const [dspNote, setDspNote] = useState(dspHandoverNoteDefault);
  const [excludedCorrections,setExcludedCorrections]=useState<string[]>([]);
  const dateOverrides=shipping?{...(shipping.dates.deliveryRequired!==false?{'配送日付':shippingDates.delivery}:{}),...(shipping.dates.pickupRequired!==false?{'集荷日付':shippingDates.pickup}:{}),...shipmentCorrectionLabels(originalRequirements,requirements)}:{};
  const correctionRows=approvalCorrections(correctionData,correctionHistories,{...dateOverrides,...contents,'配送費':deliveryFee,...(defaultCompanyName!==undefined?{'企業名':company}:{}),...(staffName?{'担当者':staffName}:{})});
  const correctionKeys=correctionRows.filter(r=>!excludedCorrections.includes(r.key)).map(r=>r.key);
  /** textarea の高さを内容に合わせて自動拡張(2行分から拡張) */
  function autoGrow(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }

  async function post(
    action: "approve" | "retry",
    payload?: Record<string, unknown>
  ) {
    setSubmitting(true);
    setError(null);
    let succeeded = false;
    try {
      const res = await fetch(`/api/admin/requests/${requestId}/${action}`, {
        method: "POST",
        headers: payload ? { "Content-Type": "application/json" } : undefined,
        body: payload ? JSON.stringify({...payload,...(action==='approve'?{correction_keys:correctionKeys,corrections_signature:correctionsSignature(correctionRows),delivery_fee:deliveryFee,rental_fee:rentalFee,...(defaultCompanyName!==undefined?{company_name:company}:{})}:{}),...(shipping?{transport:action==='approve'?activeTransport(transport,requirements):transport,...(action==='approve'?{shipping_dates:selectedDates}: {})}: {})}) : undefined,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? "処理に失敗しました");
      } else {
        setMonthlyBilling(!!body?.monthlyBilling);setDone(true);
        succeeded = true;
        router.refresh(); // 成功: ボタンを「登録完了」に固定(二重登録防止)
      }
    } catch {
      setError("通信エラーが発生しました");
    } finally {
      setSubmitting(false);
      if (!succeeded) router.refresh();
    }
  }

  /** 未入力の要確認項目を確認ダイアログ先頭に添える */
  const warningBlock =
    confirmWarnings.length > 0
      ? `【確認が必要な項目】\n${confirmWarnings.map((l) => `⚠ ${l}が未入力です。`).join("\n")}\n\n`
      : "";

  function handleApprove() {
    if (submitting || done) return; // 二重登録防止
    if(shipping){try{approvalShippingDates(correctionData,selectedDates,usesRentalPlan?49:10,shipping.dates.pickupRequired===false,shipping.dates.deliveryRequired===false?'parent':null);}catch(e){setError(e instanceof Error?e.message:'配送・集荷日を確認してください');return;}}

    // コンテンツは正式名称が確定するまで登録させない
    if (unselectedContents.length > 0) {
      setError(
        `コンテンツの正式名称を選択してください(未選択: ${unselectedContents
          .map((s) => s.label)
          .join("、")})`
      );
      return;
    }

    // 弊社担当者が未確定なら登録させない
    if (staffUnselected) {
      setError("弊社担当者の正式名称を選択してください。");
      return;
    }

    // 料金区分(てずくーる)が未選択なら登録させない
    if (billingUnselected) {
      setError("料金区分を選択してください。");
      return;
    }

    // レンタルプランを使う種別: プラン確定 + 確認アラート
    if (usesRentalPlan) {
      if (planSelectionRequired && !planId) {
        setError("レンタルプランを選択してください。");
        return;
      }
      const planName = planId
        ? plans.find((p) => p.id === planId)?.name ?? "(不明)"
        : requestedPlanName ?? "(申請時のプラン)";
      const confirmMessage =
        rentalStatus === "new_rental"
          ? `申請者が選択したレンタルプランは『${requestedPlanName ?? planName}』です。\n承認するプラン: 『${planName}』\nこの内容で承認しますか？`
          : `レンタルプラン『${planName}』で登録し承認します。よろしいですか？`;
      if (!window.confirm(warningBlock + confirmMessage)) return;
      void post("approve", {
        ...(planId ? { rental_plan_id: planId } : {}),
        contents,
        staff_name: staffName,
        staff_mode:externalStaff?"external":"master",
        ...(requireBillingType ? { billing_type: billingType } : {}),
        ...(!dspHandoverUnavailable && { dsp_handover_note: dspNote, dsp_handover_before: dspHandoverNoteDefault }),
      });
      return;
    }

    const yen=(fee:string)=>fee?Number(fee).toLocaleString("ja-JP")+"円":"未入力";
    const feeNotice=quote?[
      "【税抜】機器代 "+yen(rentalFee)+" ／ 配送費 "+yen(deliveryFee),
      ...(!manualDelivery?[quote.route]:[]),
      ...(!deliveryFee?["配送費は未入力です。配送費を請求する場合は戻って入力してください。"]:[]),
      "",
    ].join("\n"):"";
    if (!window.confirm(warningBlock + feeNotice + "承認してkintoneへ登録します。よろしいですか?")) return;
    void post("approve", {
      contents,
      staff_name: staffName,
        staff_mode:externalStaff?"external":"master",
      ...(requireBillingType ? { billing_type: billingType } : {}),
      ...(!dspHandoverUnavailable && { dsp_handover_note: dspNote, dsp_handover_before: dspHandoverNoteDefault }),
    });
  }

  if(done)return <InventoryRegistrationComplete monthlyBilling={monthlyBilling} requestId={requestId} inventoryHref={requireBillingType?'/admin/inventory/tezukuru':'/admin/inventory/allmight'}/>;
  return (
    <div className="mt-8 scroll-mt-24">
      {optionalShippingAddress&&status==='pending'&&<p className="text-sm text-slate-600">延長コピーの住所・連絡先は任意です。空欄でも本登録できます。住所がない区間は輸送日数を自動計算せず、入力済みの確保期間で登録します。</p>}
      {status==='pending'&&defaultCompanyName!==undefined&&<section className="mb-4 rounded-xl border border-teal-100 bg-teal-50/50 p-4"><label className="text-sm font-semibold text-slate-800">企業名<input aria-label="承認する企業名" maxLength={200} value={company} onChange={e=>setCompany(e.target.value)} className="mt-2 block min-h-11 w-full rounded-lg border bg-white px-3 text-base font-normal"/></label><p className="mt-2 text-xs leading-6 text-slate-500">ここで修正した企業名で承認し、企業別のご利用一覧へ紐付けます。未入力の案件は企業ページに表示されません。</p></section>}
      {status==='pending'&&<><ApprovalCorrectionPicker rows={correctionRows} excluded={excludedCorrections} onExclude={setExcludedCorrections}/><ApprovalFeeFields quote={quote}
        resetDelivery={manualDelivery!==undefined?()=>setDeliveryFee(undefined):undefined}
        resetRental={manualRental!==undefined?()=>setRentalFee(undefined):undefined}
        material={!!usesRentalPlan} delivery={deliveryFee} rental={rentalFee} onDelivery={setDeliveryFee} onRental={setRentalFee}/></>}
      {shipping&&status==='pending'&&<section className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4"><h3 className="text-sm font-semibold">承認する配送・集荷日</h3><p className="mt-2 text-xs text-slate-600">利用期間：{shipping.dates.start} 〜 {shipping.dates.end}。手配がいらない方にチェックを入れてください。</p>
        <fieldset className="mt-3" disabled={submitting||done}>
          <ShippingChoices value={requirements} onChange={setRequirements} locked={{deliveryRequired:!originalRequirements.deliveryRequired,pickupRequired:!originalRequirements.pickupRequired}}/>
        </fieldset>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{(['delivery','pickup']as const).map(kind=>requirements[`${kind}Required`]!==false?<label key={kind} className="text-sm">{kind==='delivery'?'配送日':'集荷日'}<input aria-label={`承認する${kind==='delivery'?'配送日':'集荷日'}`} type="date" min={kind==='pickup'?shipping.dates.end:'2000-01-01'} max={kind==='delivery'?shipping.dates.start:'2100-12-31'} value={shippingDates[kind]} disabled={submitting||done} onChange={e=>setShippingDates(p=>({...p,[kind]:e.target.value}))} className="mt-2 block min-h-11 w-full rounded-lg border bg-white px-3"/></label>:<p key={kind} className="text-sm text-slate-500">{kind==='delivery'?'配送':'集荷'}は手配不要です</p>)}</div><p className="mt-2 text-xs text-slate-500">変更した日程は、承認時に申請内容・在庫表・kintoneへ反映します。</p></section>}
      {error && (
        <div className="mb-3 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* レンタルプラン確定(てずくーる・承認前) */}
      {usesRentalPlan && status === "pending" && (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-4">
          <p className="text-sm font-semibold text-blue-900">レンタルプランの確定</p>
          {rentalStatus === "already_renting" ? (
            <p className="mt-1 text-xs text-blue-800">
              申請者は「すでに借りている」を選択しています。承認するプランを選択してください。
            </p>
          ) : (
            <p className="mt-1 text-xs text-blue-800">
              申請者が選択したプラン: <b>{requestedPlanName ?? "(なし)"}</b>
              {" "}必要に応じて変更できます。
            </p>
          )}
          <select
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
            className="mt-2 w-full max-w-sm rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none"
          >
            <option value="">選択してください</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 弊社担当者の正式名称を確定(担当者マスターから選択) */}
      {staffRequired && status === "pending" && (
        <div className="mb-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-sm font-semibold text-gray-800">弊社担当者氏名の確定</p>
          {staffAmbiguous && (
            <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-semibold">⚠ 該当する担当者が複数います</p>
              <p className="mt-1">
                申請入力「{staffInput}」に該当する候補が複数あります。正しい担当者を選択してください。
              </p>
              {staffAmbiguousCandidates.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {staffAmbiguousCandidates.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="mt-2 text-xs text-gray-500">申請入力：{staffInput || "(なし)"}</p>
          {staffSuggested && staffScore > 0 && staffName === staffSuggested && (
            <p className="mt-1 text-xs text-gray-600">
              自動選択：<span className="font-medium">{staffSuggested}</span>
              <span className="ml-2 inline-flex items-center rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700">
                一致率 {Math.round(staffScore * 100)}%
              </span>
              <span className="ml-2 text-gray-400">(参考値・誤りがあれば選び直してください)</span>
            </p>
          )}
          <StaffNameField value={staffName} external={externalStaff} onExternalChange={setExternalStaff} onChange={name=>{setStaffName(name);setError(null);}} options={staffOptions} label="弊社担当者氏名"/>
        </div>
      )}

      {/* コンテンツの正式名称を確定(商品マスタから選択) */}
      {contentSlots.length > 0 && status === "pending" && (
        <div className="mb-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-sm font-semibold text-gray-800">
            コンテンツの確定(商品マスタの正式名称)
          </p>
          <p className="mt-1 text-xs text-gray-500">
            申請内容から自動選択しています。誤りがあれば選び直してください。
            未選択の項目があると登録できません。
          </p>
          <div className="mt-3 space-y-3">
            {contentSlots.map((slot) => (
              <div key={slot.label} className="sm:flex sm:items-center sm:gap-3">
                <div className="sm:w-40 sm:shrink-0">
                  <span className="text-sm font-medium text-gray-700">{slot.label}</span>
                  {slot.quantity && (
                    <span className="ml-2 text-xs text-gray-500">数量: {slot.quantity}</span>
                  )}
                </div>
                <div className="mt-1 flex-1 sm:mt-0">
                  <select
                    value={contents[slot.label] ?? ""}
                    onChange={(e) => {
                      setContents((prev) => ({ ...prev, [slot.label]: e.target.value }));
                      setError(null);
                    }}
                    className={`w-full rounded-md border p-2.5 text-sm focus:outline-none ${
                      contents[slot.label]
                        ? "border-gray-300 bg-white focus:border-blue-500"
                        : "border-red-400 bg-red-50"
                    }`}
                  >
                    <option value="">選択してください</option>
                    {itemOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-0.5 text-xs text-gray-500">
                    申請入力：{slot.original || "(なし)"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 料金区分の確定(てずくーるのみ・初期未選択) */}
      {requireBillingType && status === "pending" && (
        <div className="mb-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-sm font-semibold text-gray-800">
            料金区分 <span className="text-red-600">*</span>
          </p>
          <p className="mt-1 text-xs text-gray-500">
            この案件を有償・無償のどちらで承認するか選択してください(未選択では承認できません)。
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {([
              ["paid", "有償"],
              ["free", "無償"],
            ] as const).map(([val, label]) => (
              <label
                key={val}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${
                  billingType === val
                    ? "border-blue-600 bg-blue-50 text-blue-800"
                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                }`}
              >
                <input
                  type="radio"
                  name="billing_type"
                  value={val}
                  checked={billingType === val}
                  onChange={() => {
                    setBillingType(val);
                    setError(null);
                  }}
                  className="h-4 w-4 accent-blue-600"
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* DSP様共有事項(倉庫への引き継ぎ)。任意。承認ボタン直上。両事業共通 */}
      {status === "pending" && (
        <div className="mb-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
          <label htmlFor="dsp-handover-note" className="text-sm font-semibold text-gray-800">
            DSPへの共有事項
            <span className="ml-2 text-xs font-normal text-gray-500">(任意)</span>
          </label>
          <textarea
            id="dsp-handover-note"
            disabled={dspHandoverUnavailable || submitting}
            maxLength={2000}
            value={dspNote}
            onChange={(e) => {
              setDspNote(e.target.value);
              autoGrow(e.currentTarget);
            }}
            onInput={(e) => autoGrow(e.currentTarget)}
            rows={2}
            placeholder="例）到着前に当日の担当者へお電話ください"
            className="mt-1 w-full resize-y overflow-auto rounded-md border border-gray-300 bg-white p-2.5 text-sm leading-relaxed focus:border-blue-500 focus:outline-none"
          />
          <p className="mt-2 text-xs leading-5 text-slate-600">{dspHandoverUnavailable?"共有事項の読み込みに失敗しました。承認時は保存済みの内容を保持します。":"本登録後に配送会社の画面に表示されます。社内用の情報は入力しないでください。"}</p>
        </div>
      )}

      {status === "pending" && (
        <button
          onClick={handleApprove}
          disabled={submitting || done || !previewOk || unselectedContents.length > 0 || staffUnselected || billingUnselected}
          className="rounded-md bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {submitting ? "本登録中…" : done ? "登録完了" : "本登録して管理番号を発行"}
        </button>
      )}

      {/* 登録完了後は登録ボタンを出さない(二重登録防止) */}
      {status === "registered" && (
        <button
          disabled
          className="cursor-not-allowed rounded-md bg-green-600 px-6 py-2.5 text-sm font-semibold text-white opacity-80"
        >
          登録完了
        </button>
      )}
      {status === "pending" && !previewOk && (
        <p className="mt-2 text-sm text-red-600">
          登録予定データにエラーがあるため承認できません(上記エラーを確認してください)
        </p>
      )}

      {status === "register_failed" && (
        <button
          onClick={() => {
            if (submitting || done) return;
            if (window.confirm("kintone登録を再実行します。よろしいですか?")) {
              void post("retry");
            }
          }}
          disabled={submitting || done}
          className="rounded-md bg-orange-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:cursor-not-allowed disabled:bg-gray-300"
        >
          {submitting ? "登録中…" : done ? "登録完了" : "kintone登録を再実行"}
        </button>
      )}
    </div>
  );
}
