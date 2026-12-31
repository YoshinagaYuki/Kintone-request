"use client";
import { AdminShippingChoices } from "./shipping-choices";
import { bothRequired } from "@/lib/inventory/shipment-requirements";
import {salesLabel,salesMonth} from "@/lib/sales-month";
import { phoneInputValue } from "@/components/apply/phone-input";
import { applicantMode } from "@/lib/inventory/applicant-mode";
import {MonthlyBillingManager} from "../admin/monthly-billing-manager";
import {ApprovalFeeFields} from "../admin/approval-fee-fields";
import {RegisteredEditRetry} from "./registered-edit-retry";
import {StaffNameField} from "../admin/staff-name-field";
import {BillingPreferenceFields} from './billing-preference-fields';
import {crossesMonth,validateBillingPreference,type BillingPart} from '@/lib/billing-preference';
import {useFormDraft,DraftNotice} from "@/components/drafts/form-draft";
import {automaticShippingDay} from "@/lib/application-shipping";
import {RentalShippingFields,UsagePeriodFields,useRentalDateChanges,RentalFormHeader,RentalFormFooter,MAX_CUSTOMER_REQUESTS} from "./rental-fields";
import {EmailRecipientFields} from "./email-recipient-fields";

import { changedApprovalFees } from "@/lib/approval-fees";
import { RentalProducts } from "./rental-products";
import { FormErrorSummary } from "./form-error-summary";

import{parseApplicantRecipients}from'@/lib/email-recipients';

import { useState, useId, useEffect } from "react";
import type { RegistrationSummary } from "../admin/confirmation-overview";
import { useRouter, usePathname } from "next/navigation";
import {
  buildAllmightFmt,
  validEquipments,
  ALLMIGHT_MAX_EQUIPMENT,
} from "@/lib/allmight-fmt";

/**
 * オールマイト専用 申請フォーム。
 * ・機器商品は最大5枠(1枠1台・同じ商品の複数選択可)。
 * ・利用開始日/利用最終日は必須。請求月(◯月分として請求)は必須(翌月請求)。
 * ・配送/集荷に 郵便番号・受領者氏名・連絡先 を追加(必須)。伝票 to/cc・緊急時責任者は任意。
 * ・「配送情報と同じ」チェックで集荷の郵便番号/住所/受領者/連絡先を配送から反映(日付は連動しない)。
 * ・金額は申請者に表示・入力させない(利用日数・利用金額はサーバー側で計算)。
 * ・送信時に buildAllmightFmt で FMT を組み立て /api/requests へ(既存の解析・承認・App10連携を利用)。
 * ・てずくーるのフォーム・処理には影響しない(別コンポーネント・別ルート)。
 */


/** 編集モードの初期値(申請詳細から parsed_data + 申請者情報を詰めて渡す) */
export type AllmightInitialValues = {
  monthlyBilling?:boolean;approvedDeliveryFee?:string;approvedRentalFee?:string;
  operatorName?: string;
  applicantName?: string;
  skipApplicantContact?: boolean;
  applicantPhone?: string;
  applicantEmail?: string;
  applicantCc?: string;
  companyStaffName?: string;
  externalStaff?:boolean;
  agencyName?: string;
  eventBooth?: string;
  billingParts?: BillingPart[];
  billingMonth?: string;
  shippingFee?: string;
  usageStart?: string;
  usageEnd?: string;
  equipments?: string[];
  deliveryDate?: string;
  deliveryPostal?: string;
  deliveryAddress?: string;
  deliveryReceiver?: string;
  deliveryContact?: string;
  pickupDate?: string;
  pickupPostal?: string;
  pickupAddress?: string;
  pickupReceiver?: string;
  pickupContact?: string;
  slipTo?: string;
  slipCc?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  customerRequests?: string;
};

export function AllmightApplyForm({
  formTypeId,
  submission,
  productOptions,
  mode = "create",
  requestId,
  draftKey, draftBaseline, onDraftDiscard,
  initialValues,
  baseUpdatedAt,
  allowShippingChoice=false,shippingRequirements,
  inventory,
}: {
  formTypeId: string;
  submission?:{endpoint:string;business:string};
  /** 機器商品の選択肢(オールマイト商品マスターの正式名称) */
  productOptions: string[];
  /** "create"=新規申請(/apply) / "edit"=管理者編集(申請詳細) */
  mode?: "create" | "edit";
  /** 編集対象の申請ID(mode="edit" で必須) */
  requestId?: string;
  /** 編集時の初期値 */
  initialValues?: AllmightInitialValues;
  /** 編集開始時の updated_at(楽観ロック用。mode="edit" で渡す) */
  baseUpdatedAt?: string;
  draftKey?: string;
  draftBaseline?: string;
  onDraftDiscard?:()=>void;
  allowShippingChoice?:boolean;
  shippingRequirements?:{deliveryRequired:boolean;pickupRequired:boolean};
  inventory?: {editRequest?:boolean;backToRequest?:boolean;equipments:string[];deliveryRequired:boolean;pickupRequired:boolean;staff:{id:string;name:string}[];onSummaryChange?:(value:RegistrationSummary)=>void;onBack:()=>void;onSubmit:(payload:Record<string,unknown>)=>Promise<void>};
}) {
  const [requestedShipping,setRequestedShipping]=useState(bothRequired);
  const adminChoice=!!allowShippingChoice&&!inventory&&mode==="create";
  const {deliveryRequired,pickupRequired}=inventory??shippingRequirements??(adminChoice?requestedShipping:bothRequired);
  const [submissionId]=useState(()=>crypto.randomUUID());
  const router = useRouter();
  const pathname=usePathname();
  const iv = initialValues ?? {};
  const optionalShippingDetails=!!inventory || mode === "edit";
  const { operator, omitApplicantContact } = applicantMode(iv, !!inventory, mode === "edit");

  // 入力者情報
  const fieldPrefix = useId();
  const fieldId = (name: string) => `${fieldPrefix}-${name}`;
  const [applicantName, setApplicantName] = useState(iv.applicantName ?? "");
  const [applicantPhone, setApplicantPhone] = useState(iv.applicantPhone ?? "");
  const [applicantCc,setApplicantCc]=useState(iv.applicantCc??"");
  const [applicantEmail, setApplicantEmail] = useState(iv.applicantEmail ?? "");
  const [companyStaffName, setCompanyStaffName] = useState(iv.companyStaffName ?? "");
  const [externalStaff,setExternalStaff]=useState(iv.externalStaff??false);

  // 基本情報
  const [agencyName, setAgencyName] = useState(iv.agencyName ?? "");
  const [eventBooth, setEventBooth] = useState(iv.eventBooth ?? "");
  const [billingMonth, setBillingMonth] = useState(iv.billingMonth ?? "");
  const [billingSplit,setBillingSplit]=useState(!!iv.billingParts?.length);
  const [billingParts,setBillingParts]=useState<BillingPart[]>(iv.billingParts??[]);
  const [shippingFee, setShippingFee] = useState(iv.shippingFee ?? "");

  // 利用期間
  const [usageStart, setUsageStart] = useState(iv.usageStart ?? "");
  const [usageEnd, setUsageEnd] = useState(iv.usageEnd ?? "");

  // 機器商品(最初は1枠・最大5枠)
  const [equipments, setEquipments] = useState<string[]>(
    iv.equipments && iv.equipments.length > 0 ? iv.equipments : [""]
  );

  const lockedEquipment=!!inventory&&!inventory.editRequest;
  const effectiveEquipments=lockedEquipment?inventory.equipments:equipments;

  // 配送
  const [manualDeliveryDate, setDeliveryDate] = useState(() => iv.deliveryDate || (inventory && !deliveryRequired ? automaticShippingDay(iv.usageStart ?? "", -1) : ""));
  const [deliveryPostal, setDeliveryPostal] = useState(iv.deliveryPostal ?? "");
  const [deliveryAddress, setDeliveryAddress] = useState(iv.deliveryAddress ?? "");
  const [deliveryReceiver, setDeliveryReceiver] = useState(iv.deliveryReceiver ?? "");
  const [deliveryContact, setDeliveryContact] = useState(iv.deliveryContact ?? "");

  // 集荷
  const [manualPickupDate, setPickupDate] = useState(() => iv.pickupDate || (inventory && !pickupRequired ? automaticShippingDay(iv.usageEnd ?? "", 1) : ""));
  const [pickupPostal, setPickupPostal] = useState(iv.pickupPostal ?? "");
  const [pickupAddress, setPickupAddress] = useState(iv.pickupAddress ?? "");
  const [pickupReceiver, setPickupReceiver] = useState(iv.pickupReceiver ?? "");
  const [pickupContact, setPickupContact] = useState(iv.pickupContact ?? "");

  const {changeUsageDate,changeShippingDate}=useRentalDateChanges(
    [usageStart,setUsageStart],[usageEnd,setUsageEnd],[manualDeliveryDate,setDeliveryDate],[manualPickupDate,setPickupDate]);
  const lockShippingDates=!inventory&&mode!=='edit';
  const deliveryDate=deliveryRequired?(lockShippingDates?automaticShippingDay(usageStart,-1):manualDeliveryDate):"";
  const pickupDate=pickupRequired?(lockShippingDates?automaticShippingDay(usageEnd,1):manualPickupDate):"";

  // 「配送情報と同じ」(集荷の 郵便番号/住所/受領者/連絡先 を配送から反映。日付は連動しない)
  const [sameAsDelivery, setSameAsDelivery] = useState(false);

  // 伝票番号連絡先 / 緊急時責任者(任意)
  const [slipTo, setSlipTo] = useState(iv.slipTo ?? "");
  const [slipCc, setSlipCc] = useState(iv.slipCc ?? "");
  const [approvedDeliveryFee,setApprovedDeliveryFee]=useState(iv.approvedDeliveryFee??'');const [approvedRentalFee,setApprovedRentalFee]=useState(iv.approvedRentalFee??'');
  const [emergencyName, setEmergencyName] = useState(iv.emergencyName ?? "");
  const [emergencyPhone, setEmergencyPhone] = useState(iv.emergencyPhone ?? "");

  const [customerRequests, setCustomerRequests] = useState(iv.customerRequests ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const [savedEditJob,setSavedEditJob]=useState('');
  const [submitting, setSubmitting] = useState(false);

  // 集荷の実効値(「配送情報と同じ」時は配送の値を使用。チェックOFF時は個別入力値)。
  // ※ 個別入力値(pickup*)は保持したまま(チェック解除で元の入力が消えない)。
  const onSummaryChange = inventory?.onSummaryChange;
  useEffect(() => {
    onSummaryChange?.({store:eventBooth, staff:companyStaffName, start:usageStart, end:usageEnd, delivery:deliveryDate, pickup:pickupDate});
  }, [onSummaryChange, eventBooth, companyStaffName, usageStart, usageEnd, deliveryDate, pickupDate]);

  // If the delivery leg is removed, its shared pickup address becomes separately editable.
  useEffect(() => {
    if (deliveryRequired || !sameAsDelivery) return;
    setPickupPostal(deliveryPostal);
    setPickupAddress(deliveryAddress);
    setPickupReceiver(deliveryReceiver);
    setPickupContact(deliveryContact);
    setSameAsDelivery(false);
  }, [deliveryRequired, sameAsDelivery, deliveryPostal, deliveryAddress, deliveryReceiver, deliveryContact]);
  const effPickupPostal = deliveryRequired && sameAsDelivery ? deliveryPostal : pickupPostal;
  const effPickupAddress = deliveryRequired && sameAsDelivery ? deliveryAddress : pickupAddress;
  const effPickupReceiver = deliveryRequired && sameAsDelivery ? deliveryReceiver : pickupReceiver;
  const effPickupContact = deliveryRequired && sameAsDelivery ? deliveryContact : pickupContact;

  function updateEquipment(i: number, v: string) {
    setEquipments((prev) => prev.map((e, idx) => (idx === i ? v : e)));
  }
  function addEquipment() {
    setEquipments((prev) => (prev.length >= ALLMIGHT_MAX_EQUIPMENT ? prev : [...prev, ""]));
  }
  function removeEquipment(i: number) {
    setEquipments((prev) => (prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== i)));
  }

  function hasAnyInput(): boolean {
    return Boolean(
      applicantName || applicantPhone || applicantEmail || applicantCc || companyStaffName ||
      agencyName || eventBooth || billingMonth || shippingFee || usageStart || usageEnd ||
      deliveryDate || deliveryPostal || deliveryAddress || deliveryReceiver || deliveryContact ||
      pickupDate || pickupPostal || pickupAddress || pickupReceiver || pickupContact ||
      slipTo || slipCc || emergencyName || emergencyPhone || customerRequests ||
      equipments.some((e) => e)
    );
  }
  function handleBack() {
    if (submitting) return;
    if(inventory){if(!window.confirm(inventory.backToRequest?"編集内容は保存されません。申請詳細に戻りますか？":"入力内容は保存されません。予定の編集に戻りますか？"))return;inventory.onBack();return;}
    // 編集モードは申請詳細へ戻る(新規は事業選択へ)
    if (mode === "edit") {
      if (!window.confirm("編集内容は保存されません。申請詳細に戻りますか?")) return;
      router.push(`/admin/requests/${requestId}`);
      return;
    }
    if (hasAnyInput() && !window.confirm("入力内容は保存されません。事業選択に戻りますか?")) return;
    router.push("/apply");
  }

  function validate(): string[] {
    const errs: string[] = [];
    if (!(operator || applicantName).trim()) errs.push("入力者氏名を入力してください。");
    if (!omitApplicantContact && !applicantPhone.trim()) errs.push("入力者電話番号を入力してください。");
    const emailRecipients=parseApplicantRecipients(applicantEmail,applicantCc);
    if(!omitApplicantContact && !emailRecipients.ok)errs.push(emailRecipients.error);
    if (!companyStaffName.trim()) errs.push("弊社担当者氏名を入力してください。");

    if (!agencyName.trim()) errs.push("企業名を入力してください。");
    if (!eventBooth.trim()) errs.push("イベントブースを入力してください。");
    if (!(!lockedEquipment&&billingSplit&&crossesMonth(usageStart,usageEnd))&&!salesMonth(billingMonth,usageStart)) errs.push("「請求対象年月」を選択してください。");

    // 配送料(任意)。入力時のみ 0以上の数値を要求(全角/カンマ/円は許容し正規化して判定)。
    const feeRaw = shippingFee.trim();
    if (mode==='edit'&&feeRaw) {
      const feeNorm = feeRaw
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[,，、円]/g, "")
        .trim();
      if (!/^\d+(\.\d+)?$/.test(feeNorm)) {
        errs.push("配送料は0以上の数値で入力してください(マイナス・数値以外は不可)。");
      }
    }

    if (!usageStart.trim()) errs.push("利用開始日を入力してください。");
    if (!usageEnd.trim()) errs.push("利用最終日を入力してください。");
    if (usageStart && usageEnd && usageEnd < usageStart) {
      errs.push("利用最終日は利用開始日以降の日付を入力してください。");
    }

    // 機器商品（1枠1台、同じ商品も複数枠に選択可）
    const filled = validEquipments(effectiveEquipments);
    if (filled.length === 0) errs.push("機器商品を1つ以上選択してください。");


    // 配送(必須)
    if(deliveryRequired){
    if (!deliveryDate.trim()) errs.push("配送日付を入力してください。");
    if (!optionalShippingDetails && !deliveryPostal.trim()) errs.push("配送の郵便番号を入力してください。");
    if (!optionalShippingDetails && !deliveryAddress.trim()) errs.push("配送先住所を入力してください。");
    if (!optionalShippingDetails && !deliveryReceiver.trim()) errs.push("配送の受領者氏名を入力してください。");
    if (!optionalShippingDetails && !deliveryContact.trim()) errs.push("配送の連絡先を入力してください。");

    }
    if(pickupRequired){
    // 集荷(必須。実効値で判定=「配送情報と同じ」時は配送の値)
    if (!pickupDate.trim()) errs.push("集荷日付を入力してください。");
    if (!optionalShippingDetails && !effPickupPostal.trim()) errs.push("集荷の郵便番号を入力してください。");
    if (!optionalShippingDetails && !effPickupAddress.trim()) errs.push("集荷先住所を入力してください。");
    if (!optionalShippingDetails && !effPickupReceiver.trim()) errs.push("集荷の受領者氏名を入力してください。");
    if (!optionalShippingDetails && !effPickupContact.trim()) errs.push("集荷の連絡先を入力してください。");

    }
    if (customerRequests.length > MAX_CUSTOMER_REQUESTS)
      errs.push(`要望・連絡事項は${MAX_CUSTOMER_REQUESTS}文字以内で入力してください。`);
    return errs;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const errs = validate();
    if (errs.length > 0) {
      setErrors(errs);
      return;
    }
    setSubmitting(true);
    setErrors([]);

    const rawText = buildAllmightFmt({
      equipments:effectiveEquipments,
      eventBooth,
      agencyName,
      billingMonth:!lockedEquipment&&billingSplit&&crossesMonth(usageStart,usageEnd)? salesLabel(billingParts[0]?.month??""):salesLabel(billingMonth,usageStart),
      shippingFee:mode==='edit'?shippingFee:'',
      usageStart,
      usageEnd,
      deliveryDate,
      deliveryPostal: deliveryRequired ? deliveryPostal : "",
      deliveryAddress: deliveryRequired ? deliveryAddress : "",
      deliveryReceiver: deliveryRequired ? deliveryReceiver : "",
      deliveryContact: deliveryRequired ? deliveryContact : "",
      pickupDate,
      // 集荷は実効値(「配送情報と同じ」時はコピー後の実際の値をFMTへ含める)
      pickupPostal: pickupRequired ? effPickupPostal : "",
      pickupAddress: pickupRequired ? effPickupAddress : "",
      pickupHandover: pickupRequired ? effPickupReceiver : "",
      pickupContact: pickupRequired ? effPickupContact : "",
      slipTo,
      slipCc,
      emergencyName,
      emergencyPhone,
    });

    let requestedBilling:BillingPart[]=[];
    try{if(!lockedEquipment&&billingSplit&&crossesMonth(usageStart,usageEnd))requestedBilling=validateBillingPreference(billingParts,usageStart,usageEnd);}catch(e){setErrors([e instanceof Error?e.message:'請求の分割を確認してください']);setSubmitting(false);return;}
    const payload = {
      ...(mode === "edit" && !inventory && !iv.monthlyBilling && changedApprovalFees(iv, approvedDeliveryFee, approvedRentalFee)),
      billing_parts:requestedBilling,
      form_type_id: formTypeId,
      raw_text: rawText,
      structured: true,
      ...(adminChoice&&(!deliveryRequired||!pickupRequired)?{shipping_requirements:requestedShipping}:{}),
      applicant_name: (operator || applicantName).trim(),
      skip_applicant_contact: omitApplicantContact,
      applicant_phone: omitApplicantContact ? "" : applicantPhone.trim(),
      applicant_cc: omitApplicantContact ? "" : applicantCc.trim(),
      applicant_email: omitApplicantContact ? "" : applicantEmail.trim(),
      company_staff_name: companyStaffName.trim(),
      ...(inventory?{staff_mode:externalStaff?"external":"master"}:{}),
      rental_status: null,
      rental_plan_id: null,
      customer_requests: customerRequests.trim() || null,
      sns_promotion_requested: null,
      expected_updated_at: baseUpdatedAt ?? null,
    };

    try {
      if(inventory){await inventory.onSubmit(payload);draft.clear();return;}
      // 編集モード: 管理者編集API(PATCH)。成功時は申請詳細へ戻る(メール再送なし)。
      if (mode === "edit" && requestId) {
        const res = await fetch(`/api/admin/requests/${requestId}/edit`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => null);
        if (res.ok) {
          draft.clear();
          router.push(`/admin/requests/${requestId}`);
          router.refresh();
          return;
        }
        if(body?.saved&&body?.job_id)setSavedEditJob(body.job_id);
        setErrors(body?.errors ?? ["保存に失敗しました。"]);
        return;
      }

      const res = await fetch(submission?.endpoint??"/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({...payload,...(submission?{id:submissionId,slug:submission.business}:{})}),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
          draft.clear();
        const mail = body?.mail ?? "pending";
        router.push(`/apply/complete?rid=${body?.rid ?? ""}&mail=${mail}`);
        return;
      }
      setErrors(body?.errors ?? [body?.error??"送信に失敗しました。時間をおいて再度お試しください。"]);
    } catch (error) {
      setErrors([error instanceof Error ? error.message : "通信エラーが発生しました。入力は保持しています。"]);
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none";
  const labelClass = "block text-sm font-medium text-gray-700";
  const req = <span className="text-red-600">*</span>;
  const filledCount = validEquipments(effectiveEquipments).length;

  const draft=useFormDraft(draftKey??`application:allmight-apply-form:${pathname}:${requestId??(formTypeId)}`,{requestedShipping,approvedDeliveryFee,approvedRentalFee,billingSplit,billingParts,externalStaff,applicantName,applicantPhone,applicantEmail,applicantCc,companyStaffName,agencyName,eventBooth,billingMonth,shippingFee,usageStart,usageEnd,equipments,manualDeliveryDate,deliveryPostal,deliveryAddress,deliveryReceiver,deliveryContact,manualPickupDate,pickupPostal,pickupAddress,pickupReceiver,pickupContact,sameAsDelivery,slipTo,slipCc,emergencyName,emergencyPhone,customerRequests},{requestedShipping:setRequestedShipping,approvedDeliveryFee:setApprovedDeliveryFee,approvedRentalFee:setApprovedRentalFee,billingSplit:setBillingSplit,billingParts:setBillingParts,externalStaff:setExternalStaff,applicantName:setApplicantName,applicantPhone:setApplicantPhone,applicantEmail:setApplicantEmail,applicantCc:setApplicantCc,companyStaffName:setCompanyStaffName,agencyName:setAgencyName,eventBooth:setEventBooth,billingMonth:setBillingMonth,shippingFee:setShippingFee,usageStart:setUsageStart,usageEnd:setUsageEnd,equipments:setEquipments,manualDeliveryDate:setDeliveryDate,deliveryPostal:setDeliveryPostal,deliveryAddress:setDeliveryAddress,deliveryReceiver:setDeliveryReceiver,deliveryContact:setDeliveryContact,manualPickupDate:setPickupDate,pickupPostal:setPickupPostal,pickupAddress:setPickupAddress,pickupReceiver:setPickupReceiver,pickupContact:setPickupContact,sameAsDelivery:setSameAsDelivery,slipTo:setSlipTo,slipCc:setSlipCc,emergencyName:setEmergencyName,emergencyPhone:setEmergencyPhone,customerRequests:setCustomerRequests},true,draftBaseline??baseUpdatedAt??'');
  if(savedEditJob)return <div className="mt-6 space-y-3"><p role="alert" className="text-sm text-rose-800">{errors.join(' / ')}</p><RegisteredEditRetry jobId={savedEditJob} onComplete={()=>{draft.clear();router.push(`/admin/requests/${requestId}`);router.refresh();}}/></div>;
  return (
    <form onSubmit={handleSubmit} className="application-form mt-6 space-y-6"><DraftNotice draft={{...draft,discard:()=>{if(draft.discard())onDraftDiscard?.();}}}/><fieldset disabled={submitting||!!savedEditJob} className="min-w-0 space-y-6">{mode==='edit'&&!inventory&&iv.monthlyBilling&&requestId&&<MonthlyBillingManager requestId={requestId}/>} {mode==='edit'&&!inventory&&!iv.monthlyBilling&&<ApprovalFeeFields delivery={approvedDeliveryFee} rental={approvedRentalFee} onDelivery={setApprovedDeliveryFee} onRental={setApprovedRentalFee}/>}
      <RentalFormHeader editing={mode==="edit"} inventory={!!inventory} backToRequest={inventory?.backToRequest} onBack={handleBack}/>
      {errors.length > 0 && <FormErrorSummary errors={errors} targets={{
        "入力者氏名": fieldId("applicantName"),
        "入力者電話番号": fieldId("applicantPhone"),
        "入力者メールアドレス": fieldId("applicantEmail"),
        "メールアドレス": fieldId("applicantEmail"),
        "弊社担当者氏名": fieldId("companyStaffName"),
        "取次店名": fieldId("agencyName"),
        "「請求対象年月": fieldId("billingMonth"),
        "配送料": fieldId("shippingFee"),
        "配送日付": fieldId("deliveryDate"),
        "配送の郵便番号": fieldId("deliveryPostal"),
        "配送先住所": fieldId("deliveryAddress"),
        "配送の受領者氏名": fieldId("deliveryReceiver"),
        "配送の連絡先": fieldId("deliveryContact"),
        "集荷日付": fieldId("pickupDate"),
        "集荷の郵便番号": fieldId(deliveryRequired && sameAsDelivery ? "deliveryPostal" : "effPickupPostal"),
        "集荷先住所": fieldId(deliveryRequired && sameAsDelivery ? "deliveryAddress" : "effPickupAddress"),
        "集荷の受領者氏名": fieldId(deliveryRequired && sameAsDelivery ? "deliveryReceiver" : "effPickupReceiver"),
        "集荷の連絡先": fieldId(deliveryRequired && sameAsDelivery ? "deliveryContact" : "effPickupContact"),
        "要望・連絡事項": fieldId("customerRequests"),
        "イベントブース": fieldId("eventBooth"),
        "利用開始日": fieldId("usageStart"),
        "利用最終日": fieldId("usageEnd"),
        "機器商品": fieldId("equipment-0"),
      }} />}

      {/* 入力者情報 */}
      <section id={mode==="create"&&!inventory?"apply-applicant":undefined} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">入力者情報</h2>{mode==="create"&&!inventory&&<p className="apply-hint">お申し込みをする方の連絡先をご入力ください。</p>}
        <div className="mt-3 space-y-3">
          {operator ? (
              <div className="text-sm text-slate-700">
                <p className="break-all font-medium">入力者　{operator}</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">社内で直接本登録します。担当者確認・追加承認を省略し、申請・承認完了メールは送信しません。</p>
              </div>
            ) : (<div>
            <label htmlFor={fieldId("applicantName")} className={labelClass}>氏名 {req}</label>
            <input type="text" id={fieldId("applicantName")} value={applicantName} onChange={(e) => setApplicantName(e.target.value)} maxLength={100} autoComplete="name" placeholder="山田 太郎" className={inputClass} />
          </div>)}
              {!omitApplicantContact && <>
              <div>
            <label htmlFor={fieldId("applicantPhone")} className={labelClass}>電話番号 {req}</label>
            <input type="tel" id={fieldId("applicantPhone")} value={applicantPhone} onChange={(e) => setApplicantPhone(phoneInputValue(e))} maxLength={30} inputMode="tel" placeholder="090-1234-5678" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("applicantEmail")} className={labelClass}>メールアドレス {req}</label>
            <EmailRecipientFields id={fieldId("applicantEmail")} value={applicantEmail} onChange={setApplicantEmail} cc={applicantCc} onCcChange={setApplicantCc} inputClass={inputClass}/>
            <p className="mt-1 text-xs text-gray-500">申請・承認のお知らせを受け取るアドレスを To に入力します。共有したい方は CC に追加できます（合計20件まで）。案件担当者は自動で CC に入ります。<br/>配送の追跡番号は、下の「伝票番号連絡先」で通知先を指定します。</p>
          </div>
          </>}
              <div>
            {!inventory&&<label htmlFor={fieldId("companyStaffName")} className={labelClass}>弊社担当者氏名 {req}</label>}
            {inventory?<StaffNameField inputId={fieldId("companyStaffName")} label="案件担当者" value={companyStaffName} external={externalStaff} onExternalChange={setExternalStaff} onChange={setCompanyStaffName} options={inventory.staff.map(s=>s.name)}/>:<input type="text" id={fieldId("companyStaffName")} value={companyStaffName} onChange={(e) => setCompanyStaffName(e.target.value)} maxLength={100} placeholder="例：吉永、田中、山田太郎" className={inputClass} />}
            {!inventory&&<p className="mt-1 text-xs text-gray-500">ご案内したユニティの担当者名を入力してください。お客様ご自身の名前とは別です。</p>}
          </div>
        </div>
      </section>

      {/* 基本情報 */}
      <section id={mode==="create"&&!inventory?"apply-venue":undefined} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">基本情報</h2>{mode==="create"&&!inventory&&<p className="apply-hint">お申し込み企業の名前と、実際に商品を使う場所を教えてください。</p>}
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={fieldId("agencyName")} className={labelClass}>企業名 {req}</label>
            <input type="text" id={fieldId("agencyName")} value={agencyName} onChange={(e) => setAgencyName(e.target.value)} maxLength={200} placeholder="株式会社〇〇" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("eventBooth")} className={labelClass}>店舗・イベント会場名 {req}</label>
            <input type="text" id={fieldId("eventBooth")} value={eventBooth} onChange={(e) => setEventBooth(e.target.value)} maxLength={200} placeholder="〇〇フェス 特設ブース" className={inputClass} />
          </div>
        </div>
      </section>

      <UsagePeriodFields deliveryRequired={deliveryRequired} pickupRequired={pickupRequired} fieldId={fieldId} start={usageStart} end={usageEnd} onDate={changeUsageDate} automatic={lockShippingDates}/>

      <BillingPreferenceFields allowSplit={!lockedEquipment} start={usageStart} end={usageEnd} month={billingMonth} onMonth={setBillingMonth} enabled={billingSplit} onEnabled={setBillingSplit} rows={billingParts} onChange={setBillingParts} id={fieldId('billingMonth')}/>

      <RentalProducts anchor={mode==="create"&&!inventory}
        count={filledCount} limit={ALLMIGHT_MAX_EQUIPMENT} locked={lockedEquipment}
        help={lockedEquipment ? "確保した商品を表示しています。" : `商品を選択してください（最大${ALLMIGHT_MAX_EQUIPMENT}台・同じ商品を複数選択できます）。`}
        onAdd={addEquipment} onRemove={removeEquipment}
        lines={effectiveEquipments.map((name,i) => ({
          id: fieldId(`equipment-${i}`), name, options: productOptions,
          onName: value => updateEquipment(i, value),
        }))}
      />

      {adminChoice&&<AdminShippingChoices value={requestedShipping} onChange={setRequestedShipping}/>}
      <RentalShippingFields fieldId={fieldId} locked={lockShippingDates} optional={optionalShippingDetails}
        same={sameAsDelivery} onSame={setSameAsDelivery} pickupNameId="effPickupReceiver"
        delivery={{required:deliveryRequired,date:[deliveryDate,v=>changeShippingDate("delivery",v)],postal:[deliveryPostal,setDeliveryPostal],
          address:[deliveryAddress,setDeliveryAddress],name:[deliveryReceiver,setDeliveryReceiver],contact:[deliveryContact,setDeliveryContact]}}
        pickup={{required:pickupRequired,date:[pickupDate,v=>changeShippingDate("pickup",v)],postal:[effPickupPostal,setPickupPostal],
          address:[effPickupAddress,setPickupAddress],name:[effPickupReceiver,setPickupReceiver],contact:[effPickupContact,setPickupContact]}}
        to={[slipTo,setSlipTo]} cc={[slipCc,setSlipCc]} emergencyName={[emergencyName,setEmergencyName]} emergencyPhone={[emergencyPhone,setEmergencyPhone]} />

      <RentalFormFooter preview={mode==="create"&&!inventory?{
          name:applicantName,email:applicantEmail,venue:eventBooth,start:usageStart,end:usageEnd,
          products:effectiveEquipments.filter(Boolean),
          billing:billingSplit&&crossesMonth(usageStart,usageEnd)?billingParts.map(r=>salesLabel(r.month)).join("、"):salesLabel(billingMonth,usageStart),
          delivery:deliveryRequired?[deliveryDate,deliveryAddress,deliveryReceiver].filter(Boolean).join("　"):"手配なし",
          pickup:pickupRequired?[pickupDate,effPickupAddress,effPickupReceiver].filter(Boolean).join("　"):"手配なし"
        }:undefined} fieldId={fieldId} value={[customerRequests,setCustomerRequests]}
        deliveryRequired={deliveryRequired} editing={mode==="edit"} inventory={!!inventory}
        submitting={submitting}/>
    </fieldset></form>
  );
}
