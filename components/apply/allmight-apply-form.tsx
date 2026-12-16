"use client";
import {MonthlyBillingManager} from "../admin/monthly-billing-manager";
import {ApprovalFeeFields} from "../admin/approval-fee-fields";
import {RegisteredEditRetry} from "./registered-edit-retry";
import {StaffNameField} from "../admin/staff-name-field";
import {BillingPreferenceFields} from './billing-preference-fields';
import {crossesMonth,validateBillingPreference,type BillingPart} from '@/lib/billing-preference';
import {useFormDraft,DraftNotice} from "@/components/drafts/form-draft";
import {automaticShippingDay,SHIPPING_DATE_REQUEST_NOTE} from '@/lib/application-shipping';
import {EmailRecipientFields} from "./email-recipient-fields";

import { FormErrorSummary } from "./form-error-summary";

import{parseEmailRecipients}from'@/lib/email-recipients';

import { useState, useRef, useEffect, useId } from "react";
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
const MAX_CUSTOMER_REQUESTS = 2000;
const BILLING_MONTHS = Array.from({ length: 12 }, (_, i) => `${i + 1}月分`);

/** 編集モードの初期値(申請詳細から parsed_data + 申請者情報を詰めて渡す) */
export type AllmightInitialValues = {
  monthlyBilling?:boolean;approvedDeliveryFee?:string;approvedRentalFee?:string;
  applicantName?: string;
  skipApplicantContact?: boolean;
  applicantPhone?: string;
  applicantEmail?: string;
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
  shippingRequirements,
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
  shippingRequirements?:{deliveryRequired:boolean;pickupRequired:boolean};
  inventory?: {editRequest?:boolean;backToRequest?:boolean;equipments:string[];deliveryRequired:boolean;pickupRequired:boolean;staff:{id:string;name:string}[];onBack:()=>void;onSubmit:(payload:Record<string,unknown>)=>Promise<void>};
}) {
  const deliveryRequired=inventory?.deliveryRequired??shippingRequirements?.deliveryRequired??true;
  const pickupRequired=inventory?.pickupRequired??shippingRequirements?.pickupRequired??true;
  const [submissionId]=useState(()=>crypto.randomUUID());
  const router = useRouter();
  const pathname=usePathname();
  const iv = initialValues ?? {};
  const [skipApplicantContact,setSkipApplicantContact]=useState(!!iv.skipApplicantContact);
  const optionalShippingDetails=!!inventory || mode === "edit";
  const canSkipApplicantContact=!!inventory || (mode === "edit" && !!iv.skipApplicantContact);
  const omitApplicantContact=canSkipApplicantContact && skipApplicantContact;

  // 入力者情報
  const fieldPrefix = useId();
  const fieldId = (name: string) => `${fieldPrefix}-${name}`;
  const [applicantName, setApplicantName] = useState(iv.applicantName ?? "");
  const [applicantPhone, setApplicantPhone] = useState(iv.applicantPhone ?? "");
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
  const [manualDeliveryDate, setDeliveryDate] = useState(iv.deliveryDate ?? "");
  const [deliveryPostal, setDeliveryPostal] = useState(iv.deliveryPostal ?? "");
  const [deliveryAddress, setDeliveryAddress] = useState(iv.deliveryAddress ?? "");
  const [deliveryReceiver, setDeliveryReceiver] = useState(iv.deliveryReceiver ?? "");
  const [deliveryContact, setDeliveryContact] = useState(iv.deliveryContact ?? "");

  // 集荷
  const [manualPickupDate, setPickupDate] = useState(iv.pickupDate ?? "");
  const [pickupPostal, setPickupPostal] = useState(iv.pickupPostal ?? "");
  const [pickupAddress, setPickupAddress] = useState(iv.pickupAddress ?? "");
  const [pickupReceiver, setPickupReceiver] = useState(iv.pickupReceiver ?? "");
  const [pickupContact, setPickupContact] = useState(iv.pickupContact ?? "");

  const manuallyChangedShipping = useRef({delivery:false,pickup:false});
  function changeUsageDate(kind:'start'|'end',value:string) {
    const before=kind==='start'?usageStart:usageEnd;
    const oldShipping=kind==='start'?manualDeliveryDate:manualPickupDate;
    const offset=kind==='start'?-1:1;
    const manuallyChanged=manuallyChangedShipping.current[kind==='start'?'delivery':'pickup'];
    if(!manuallyChanged&&(!oldShipping||oldShipping===automaticShippingDay(before,offset))) {
      (kind==='start'?setDeliveryDate:setPickupDate)(automaticShippingDay(value,offset));
    }
    (kind==='start'?setUsageStart:setUsageEnd)(value);
  }
  function changeShippingDate(kind:'delivery'|'pickup',value:string) {
    manuallyChangedShipping.current[kind]=true;
    (kind==='delivery'?setDeliveryDate:setPickupDate)(value);
  }
  const lockShippingDates=!inventory&&mode!=='edit';
  const deliveryDate=lockShippingDates?automaticShippingDay(usageStart,-1):manualDeliveryDate;
  const pickupDate=lockShippingDates?automaticShippingDay(usageEnd,1):manualPickupDate;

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
  const formRef = useRef<HTMLFormElement>(null);
  const inventoryMode = !!inventory;
  useEffect(() => {
    if (inventoryMode && errors.length) formRef.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "start", behavior: "auto" });
  }, [errors, inventoryMode]);
  const [submitting, setSubmitting] = useState(false);

  // 集荷の実効値(「配送情報と同じ」時は配送の値を使用。チェックOFF時は個別入力値)。
  // ※ 個別入力値(pickup*)は保持したまま(チェック解除で元の入力が消えない)。
  const effPickupPostal = sameAsDelivery ? deliveryPostal : pickupPostal;
  const effPickupAddress = sameAsDelivery ? deliveryAddress : pickupAddress;
  const effPickupReceiver = sameAsDelivery ? deliveryReceiver : pickupReceiver;
  const effPickupContact = sameAsDelivery ? deliveryContact : pickupContact;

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
      applicantName || applicantPhone || applicantEmail || companyStaffName ||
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
    if (!applicantName.trim()) errs.push("入力者氏名を入力してください。");
    if (!omitApplicantContact && !applicantPhone.trim()) errs.push("入力者電話番号を入力してください。");
    const emailRecipients=parseEmailRecipients(applicantEmail);
    if(!omitApplicantContact && !emailRecipients.ok)errs.push(emailRecipients.error);
    if (!companyStaffName.trim()) errs.push("弊社担当者氏名を入力してください。");

    if (!agencyName.trim()) errs.push("企業名を入力してください。");
    if (!eventBooth.trim()) errs.push("イベントブースを入力してください。");
    if (!(!lockedEquipment&&billingSplit&&crossesMonth(usageStart,usageEnd))&&!billingMonth.trim()) errs.push("「◯月分として請求」を選択してください。");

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
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    setSubmitting(true);
    setErrors([]);

    const rawText = buildAllmightFmt({
      equipments:effectiveEquipments,
      eventBooth,
      agencyName,
      billingMonth:!lockedEquipment&&billingSplit&&crossesMonth(usageStart,usageEnd)? `${Number(billingParts[0]?.month.slice(5)||1)}月分`:billingMonth,
      shippingFee:mode==='edit'?shippingFee:'',
      usageStart,
      usageEnd,
      deliveryDate,
      deliveryPostal,
      deliveryAddress,
      deliveryReceiver,
      deliveryContact,
      pickupDate,
      // 集荷は実効値(「配送情報と同じ」時はコピー後の実際の値をFMTへ含める)
      pickupPostal: effPickupPostal,
      pickupAddress: effPickupAddress,
      pickupHandover: effPickupReceiver,
      pickupContact: effPickupContact,
      slipTo,
      slipCc,
      emergencyName,
      emergencyPhone,
    });

    let requestedBilling:BillingPart[]=[];
    try{if(!lockedEquipment&&billingSplit&&crossesMonth(usageStart,usageEnd))requestedBilling=validateBillingPreference(billingParts,usageStart,usageEnd);}catch(e){setErrors([e instanceof Error?e.message:'請求の分割を確認してください']);setSubmitting(false);return;}
    const payload = {
      ...(mode==='edit'&&!iv.monthlyBilling?{delivery_fee:approvedDeliveryFee,rental_fee:approvedRentalFee}:{}),
      billing_parts:requestedBilling,
      form_type_id: formTypeId,
      raw_text: rawText,
      structured: true,
      applicant_name: applicantName.trim(),
      skip_applicant_contact: omitApplicantContact,
      applicant_phone: omitApplicantContact ? "" : applicantPhone.trim(),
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
        window.scrollTo({ top: 0, behavior: "auto" });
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
      window.scrollTo({ top: 0, behavior: "auto" });
    } catch (error) {
      setErrors([error instanceof Error ? error.message : "通信エラーが発生しました。入力は保持しています。"]);
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none";
  const roInputClass =
    "mt-1 w-full rounded-md border border-gray-200 bg-gray-100 p-2.5 text-sm text-gray-600";
  const labelClass = "block text-sm font-medium text-gray-700";
  const req = <span className="text-red-600">*</span>;
  const filledCount = validEquipments(effectiveEquipments).length;

  const draft=useFormDraft(draftKey??`application:allmight-apply-form:${pathname}:${requestId??(formTypeId)}`,{approvedDeliveryFee,approvedRentalFee,billingSplit,billingParts,externalStaff,skipApplicantContact,applicantName,applicantPhone,applicantEmail,companyStaffName,agencyName,eventBooth,billingMonth,shippingFee,usageStart,usageEnd,equipments,manualDeliveryDate,deliveryPostal,deliveryAddress,deliveryReceiver,deliveryContact,manualPickupDate,pickupPostal,pickupAddress,pickupReceiver,pickupContact,sameAsDelivery,slipTo,slipCc,emergencyName,emergencyPhone,customerRequests},{approvedDeliveryFee:setApprovedDeliveryFee,approvedRentalFee:setApprovedRentalFee,billingSplit:setBillingSplit,billingParts:setBillingParts,externalStaff:setExternalStaff,skipApplicantContact:setSkipApplicantContact,applicantName:setApplicantName,applicantPhone:setApplicantPhone,applicantEmail:setApplicantEmail,companyStaffName:setCompanyStaffName,agencyName:setAgencyName,eventBooth:setEventBooth,billingMonth:setBillingMonth,shippingFee:setShippingFee,usageStart:setUsageStart,usageEnd:setUsageEnd,equipments:setEquipments,manualDeliveryDate:setDeliveryDate,deliveryPostal:setDeliveryPostal,deliveryAddress:setDeliveryAddress,deliveryReceiver:setDeliveryReceiver,deliveryContact:setDeliveryContact,manualPickupDate:setPickupDate,pickupPostal:setPickupPostal,pickupAddress:setPickupAddress,pickupReceiver:setPickupReceiver,pickupContact:setPickupContact,sameAsDelivery:setSameAsDelivery,slipTo:setSlipTo,slipCc:setSlipCc,emergencyName:setEmergencyName,emergencyPhone:setEmergencyPhone,customerRequests:setCustomerRequests},true,draftBaseline??baseUpdatedAt??'');
  if(savedEditJob)return <div className="mt-6 space-y-3"><p role="alert" className="text-sm text-rose-800">{errors.join(' / ')}</p><RegisteredEditRetry jobId={savedEditJob} onComplete={()=>{draft.clear();router.push(`/admin/requests/${requestId}`);router.refresh();}}/></div>;
  return (
    <form ref={formRef} onSubmit={handleSubmit} className="application-form mt-6 space-y-6"><DraftNotice draft={{...draft,discard:()=>{if(draft.discard())onDraftDiscard?.();}}}/><fieldset disabled={submitting||!!savedEditJob} className="min-w-0 space-y-6">{mode==='edit'&&iv.monthlyBilling&&requestId&&<MonthlyBillingManager requestId={requestId}/>} {mode==='edit'&&!iv.monthlyBilling&&<ApprovalFeeFields delivery={approvedDeliveryFee} rental={approvedRentalFee} onDelivery={setApprovedDeliveryFee} onRental={setApprovedRentalFee}/>}
      <button
        type="button"
        onClick={handleBack}
        className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline"
      >
        ← {inventory?.backToRequest ? "申請詳細に戻る" : inventory ? "予定の編集に戻る" : mode === "edit" ? "申請詳細に戻る" : "事業選択に戻る"}
      </button>
      {mode === "edit" && (
        <p className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          管理者による申請内容の編集です。保存しても申請完了メール・承認完了メールは再送されません。
        </p>
      )}


      {(mode==='edit'||inventory)&&<p className="mb-3 text-xs text-slate-500">機器番号が重なる場合は、確保期間を通して空いている番号へ自動で振り替えて保存します。</p>}
      {errors.length > 0 && <FormErrorSummary errors={errors} targets={{
        "入力者氏名": fieldId("applicantName"),
        "入力者電話番号": fieldId("applicantPhone"),
        "入力者メールアドレス": fieldId("applicantEmail"),
        "メールアドレス": fieldId("applicantEmail"),
        "弊社担当者氏名": fieldId("companyStaffName"),
        "取次店名": fieldId("agencyName"),
        "「◯月分": fieldId("billingMonth"),
        "配送料": fieldId("shippingFee"),
        "配送日付": fieldId("deliveryDate"),
        "配送の郵便番号": fieldId("deliveryPostal"),
        "配送先住所": fieldId("deliveryAddress"),
        "配送の受領者氏名": fieldId("deliveryReceiver"),
        "配送の連絡先": fieldId("deliveryContact"),
        "集荷日付": fieldId("pickupDate"),
        "集荷の郵便番号": fieldId(sameAsDelivery ? "deliveryPostal" : "effPickupPostal"),
        "集荷先住所": fieldId(sameAsDelivery ? "deliveryAddress" : "effPickupAddress"),
        "集荷の受領者氏名": fieldId(sameAsDelivery ? "deliveryReceiver" : "effPickupReceiver"),
        "集荷の連絡先": fieldId(sameAsDelivery ? "deliveryContact" : "effPickupContact"),
        "要望・連絡事項": fieldId("customerRequests"),
        "イベントブース": fieldId("eventBooth"),
        "利用開始日": fieldId("usageStart"),
        "利用最終日": fieldId("usageEnd"),
        "機器商品": fieldId("equipment-0"),
      }} />}

      {/* 入力者情報 */}
      <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">入力者情報</h2>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={fieldId("applicantName")} className={labelClass}>氏名 {req}</label>
            <input type="text" id={fieldId("applicantName")} value={applicantName} onChange={(e) => setApplicantName(e.target.value)} maxLength={100} autoComplete="name" placeholder="山田 太郎" className={inputClass} />
          </div>
          {canSkipApplicantContact && <label className="flex min-h-11 items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm"><input type="checkbox" checked={omitApplicantContact} onChange={e=>setSkipApplicantContact(e.target.checked)} className="mt-0.5 h-5 !min-h-0 w-5 shrink-0"/><span>社内で本登録するため、電話番号・メールアドレスの入力を省略する<span className="mt-1 block text-xs text-slate-600">担当者への確認・追加承認を省略し、入力後そのまま本登録します。申請・承認完了メールは送信されません。配送先の連絡先・伝票番号連絡先は別途入力してください。</span></span></label>}
              {!omitApplicantContact && <>
              <div>
            <label htmlFor={fieldId("applicantPhone")} className={labelClass}>電話番号 {req}</label>
            <input type="tel" id={fieldId("applicantPhone")} value={applicantPhone} onChange={(e) => setApplicantPhone(e.target.value)} maxLength={30} inputMode="tel" placeholder="090-1234-5678" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("applicantEmail")} className={labelClass}>メールアドレス {req}</label>
            <EmailRecipientFields id={fieldId("applicantEmail")} value={applicantEmail} onChange={setApplicantEmail} inputClass={inputClass}/>
            <p className="mt-1 text-xs text-gray-500">1行に1件入力してください。「＋」で追加できます（20件まで）。申請完了・承認完了メールを入力した全員へお送りします。<br/>配送伝票（伝票番号）に関するメールの送付先は、下の「伝票番号連絡先」に入力してください。</p>
          </div>
          </>}
              <div>
            <label htmlFor={fieldId("companyStaffName")} className={labelClass}>弊社担当者氏名 {req}</label>
            {inventory?<StaffNameField label="弊社担当者氏名" value={companyStaffName} external={externalStaff} onExternalChange={setExternalStaff} onChange={setCompanyStaffName} options={inventory.staff.map(s=>s.name)}/>:<input type="text" id={fieldId("companyStaffName")} value={companyStaffName} onChange={(e) => setCompanyStaffName(e.target.value)} maxLength={100} placeholder="例：吉永、田中、山田太郎" className={inputClass} />}
            <p className="mt-1 text-xs text-gray-500">弊社の担当者名をご入力ください(社内で正式名称に確認・修正します)。</p>
          </div>
        </div>
      </section>

      {/* 基本情報 */}
      <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">基本情報</h2>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={fieldId("agencyName")} className={labelClass}>企業名 {req}</label>
            <input type="text" id={fieldId("agencyName")} value={agencyName} onChange={(e) => setAgencyName(e.target.value)} maxLength={200} placeholder="株式会社〇〇" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("eventBooth")} className={labelClass}>イベントブース {req}</label>
            <input type="text" id={fieldId("eventBooth")} value={eventBooth} onChange={(e) => setEventBooth(e.target.value)} maxLength={200} placeholder="〇〇フェス 特設ブース" className={inputClass} />
          </div>
        </div>
      </section>

      {/* 利用期間 */}
      <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">利用期間</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={fieldId("usageStart")} className={labelClass}>利用開始日 {req}</label>
            <input type="date" id={fieldId("usageStart")} min="2000-01-02" max="2100-12-30" value={usageStart} onInput={(e) => changeUsageDate("start",e.currentTarget.value)} onChange={(e) => changeUsageDate("start",e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("usageEnd")} className={labelClass}>利用最終日 {req}</label>
            <input type="date" id={fieldId("usageEnd")} min={usageStart||"2000-01-02"} max="2100-12-30" value={usageEnd} onInput={(e) => changeUsageDate("end",e.currentTarget.value)} onChange={(e) => changeUsageDate("end",e.target.value)} className={inputClass} />
          </div>
        </div>
        {lockShippingDates&&<p className="mt-3 rounded-xl bg-blue-50 p-3 text-xs leading-6 text-slate-600">{SHIPPING_DATE_REQUEST_NOTE}</p>}
      </section>

      <BillingPreferenceFields allowSplit={!lockedEquipment} start={usageStart} end={usageEnd} month={billingMonth} onMonth={setBillingMonth} enabled={billingSplit} onEnabled={setBillingSplit} rows={billingParts} onChange={setBillingParts} id={fieldId('billingMonth')}/>

      {/* 機器商品(最大5枠・数量なし) */}
      <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-800">レンタル機材 {req}</h2>
          <span className="text-xs text-gray-500">{filledCount} / {ALLMIGHT_MAX_EQUIPMENT} 件</span>
        </div>
        <p className="mt-1 text-xs text-gray-500">機材を選択してください(最大{ALLMIGHT_MAX_EQUIPMENT}台・同じ商品を複数選択できます)。</p>
        <div className="mt-3 space-y-2">
          {effectiveEquipments.map((eq, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-xs text-gray-400">{i + 1}.</span>
              <select
                disabled={lockedEquipment}
                id={fieldId(`equipment-${i}`)} aria-label={`レンタル機材${i + 1}`}
                value={eq}
                onChange={(e) => updateEquipment(i, e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none"
              >
                <option value="">機材を選択</option>
                {productOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => removeEquipment(i)}
                disabled={lockedEquipment || equipments.length <= 1}
                aria-label={`機材${i + 1}を削除`}
                className="shrink-0 rounded-md border border-gray-300 px-2 py-2 text-xs text-gray-500 hover:bg-gray-50 disabled:opacity-40"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        {!lockedEquipment && equipments.length < ALLMIGHT_MAX_EQUIPMENT && (
          <button
            type="button"
            onClick={addEquipment}
            className="mt-3 rounded-md border border-blue-300 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
          >
            ＋ 機材を追加
          </button>
        )}
      </section>

      {/* 配送 */}
      <fieldset className="min-w-0" disabled={!deliveryRequired}><section id="delivery-information" className="scroll-mt-24 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">配送{!deliveryRequired?"（不要）":""}</h2>{optionalShippingDetails&&<p className="mt-2 text-xs text-slate-500">住所・郵便番号・氏名・連絡先は後から入力できます（空欄可）。</p>}
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={fieldId("deliveryDate")} className={labelClass}>配送日付 {req}</label>
            <input type="date" id={fieldId("deliveryDate")} readOnly={lockShippingDates} aria-readonly={lockShippingDates} value={deliveryDate} onInput={(e) => changeShippingDate("delivery",e.currentTarget.value)} onChange={(e) => changeShippingDate("delivery",e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("deliveryPostal")} className={labelClass}>郵便番号 {!optionalShippingDetails&&req}</label>
            <input type="text" id={fieldId("deliveryPostal")} value={deliveryPostal} onChange={(e) => setDeliveryPostal(e.target.value)} maxLength={10} inputMode="numeric" placeholder="123-4567" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("deliveryAddress")} className={labelClass}>配送先住所 {!optionalShippingDetails&&req}</label>
            <input type="text" id={fieldId("deliveryAddress")} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} maxLength={300} placeholder="東京都〇〇区〇〇 1-2-3" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("deliveryReceiver")} className={labelClass}>受領者氏名 {!optionalShippingDetails&&req}</label>
            <input type="text" id={fieldId("deliveryReceiver")} value={deliveryReceiver} onChange={(e) => setDeliveryReceiver(e.target.value)} maxLength={100} placeholder="当日の受け取り担当者" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("deliveryContact")} className={labelClass}>連絡先 {!optionalShippingDetails&&req}</label>
            <input type="tel" id={fieldId("deliveryContact")} value={deliveryContact} onChange={(e) => setDeliveryContact(e.target.value)} maxLength={30} inputMode="tel" placeholder="090-1234-5678" className={inputClass} />
          </div>
        </div>
      </section>

      </fieldset>
      {/* 集荷 */}
      <fieldset className="min-w-0" disabled={!pickupRequired}><section id="pickup-information" className="scroll-mt-24 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">集荷{!pickupRequired?"（不要）":""}</h2>{optionalShippingDetails&&<p className="mt-2 text-xs text-slate-500">住所・郵便番号・氏名・連絡先は後から入力できます（空欄可）。</p>}

        {deliveryRequired&&<label className="mt-3 flex cursor-pointer items-center gap-2 rounded-md border border-blue-200 bg-blue-50 p-2.5 text-sm font-medium text-blue-800">
          <input
            type="checkbox"
            checked={sameAsDelivery}
            onChange={(e) => setSameAsDelivery(e.target.checked)}
            className="h-4 w-4 accent-blue-600"
          />
          配送情報と同じ(郵便番号・住所・受領者氏名・連絡先を配送からコピー)
        </label>}

        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={fieldId("pickupDate")} className={labelClass}>集荷日付 {req}</label>
            {/* 集荷日付は「配送情報と同じ」の対象外(独立入力) */}
            <input type="date" id={fieldId("pickupDate")} readOnly={lockShippingDates} aria-readonly={lockShippingDates} value={pickupDate} onInput={(e) => changeShippingDate("pickup",e.currentTarget.value)} onChange={(e) => changeShippingDate("pickup",e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("effPickupPostal")} className={labelClass}>郵便番号 {!optionalShippingDetails&&req}</label>
            <input type="text" id={fieldId("effPickupPostal")} value={effPickupPostal} onChange={(e) => setPickupPostal(e.target.value)} readOnly={sameAsDelivery} maxLength={10} inputMode="numeric" placeholder="123-4567" className={sameAsDelivery ? roInputClass : inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("effPickupAddress")} className={labelClass}>集荷先住所 {!optionalShippingDetails&&req}</label>
            <input type="text" id={fieldId("effPickupAddress")} value={effPickupAddress} onChange={(e) => setPickupAddress(e.target.value)} readOnly={sameAsDelivery} maxLength={300} placeholder="東京都〇〇区〇〇 1-2-3" className={sameAsDelivery ? roInputClass : inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("effPickupReceiver")} className={labelClass}>受領者氏名 {!optionalShippingDetails&&req}</label>
            <input type="text" id={fieldId("effPickupReceiver")} value={effPickupReceiver} onChange={(e) => setPickupReceiver(e.target.value)} readOnly={sameAsDelivery} maxLength={100} placeholder="当日の受け取り担当者" className={sameAsDelivery ? roInputClass : inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("effPickupContact")} className={labelClass}>連絡先 {!optionalShippingDetails&&req}</label>
            <input type="tel" id={fieldId("effPickupContact")} value={effPickupContact} onChange={(e) => setPickupContact(e.target.value)} readOnly={sameAsDelivery} maxLength={30} inputMode="tel" placeholder="090-1234-5678" className={sameAsDelivery ? roInputClass : inputClass} />
          </div>
        </div>
      </section>

      </fieldset>
      {/* 伝票番号連絡先(任意) */}
      <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">
          伝票番号連絡先 <span className="text-xs font-normal text-gray-500">(任意)</span>
        </h2>
            <p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-xs leading-relaxed text-blue-900">配送伝票（伝票番号）の通知先をご入力ください。to・ccは、それぞれメールアドレス1件のみ登録できます。複数のメールアドレスは入力できません。</p>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={fieldId("slipTo")} className={labelClass}>to</label>
            <input type="text" id={fieldId("slipTo")} value={slipTo} onChange={(e) => setSlipTo(e.target.value)} maxLength={254} placeholder="伝票番号の通知先(to)" className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("slipCc")} className={labelClass}>cc</label>
            <input type="text" id={fieldId("slipCc")} value={slipCc} onChange={(e) => setSlipCc(e.target.value)} maxLength={254} placeholder="伝票番号の通知先(cc)" className={inputClass} />
          </div>
        </div>
      </section>

      {/* 緊急時責任者(任意) */}
      <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-800">
          緊急時責任者 <span className="text-xs font-normal text-gray-500">(任意)</span>
        </h2>
        <button type="button" disabled={!deliveryReceiver.trim()&&!deliveryContact.trim()} onClick={()=>{setEmergencyName(deliveryReceiver);setEmergencyPhone(deliveryContact);}} className="mt-2 min-h-11 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 disabled:opacity-40">同上（配送先の受領者・連絡先）</button>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={fieldId("emergencyName")} className={labelClass}>氏名</label>
            <input type="text" id={fieldId("emergencyName")} value={emergencyName} onChange={(e) => setEmergencyName(e.target.value)} maxLength={100} className={inputClass} />
          </div>
          <div>
            <label htmlFor={fieldId("emergencyPhone")} className={labelClass}>電話番号</label>
            <input type="tel" id={fieldId("emergencyPhone")} value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} maxLength={30} inputMode="tel" className={inputClass} />
          </div>
        </div>
      </section>

      {/* お客様からの要望(任意) */}
      <div>
        <label htmlFor={fieldId("customerRequests")} className={labelClass}>
          お客様からの要望 <span className="text-xs font-normal text-gray-500">(任意)</span>
        </label>
        <textarea
          id={fieldId("customerRequests")} value={customerRequests}
          onChange={(e) => setCustomerRequests(e.target.value)}
          rows={4}
          maxLength={MAX_CUSTOMER_REQUESTS}
          placeholder="ご相談・連絡事項・希望台数などがあればご記入ください。"
          className="mt-1 w-full rounded-md border border-gray-300 bg-white p-3 text-sm focus:border-blue-500 focus:outline-none"
        />
        <p className="mt-1 text-right text-xs text-gray-400">{customerRequests.length} / {MAX_CUSTOMER_REQUESTS}</p>
      </div>

      {/* 配送時の注意事項(オールマイト申請のみ。同意操作なしの告知表示) */}
      <div className="rounded-md border border-red-300 bg-red-50 p-4 text-red-600">
        <p className="text-sm font-bold sm:text-base">【重要】商品の引き渡しについて</p>
        <p className="mt-2 text-sm leading-relaxed">
          建物の搬入ルールや、店舗常設ではないイベント会場等への配送の場合、ドライバーが到着後、ご登録いただいた電話番号へご連絡し、搬入口等で商品をお引き渡しする場合がございます。
        </p>
        <p className="mt-2 text-sm leading-relaxed">
          その際、お電話がつながらない場合は商品の引き渡しができず、翌日以降の再配達となる可能性がございます。
        </p>
        <p className="mt-2 text-sm leading-relaxed">
          配送当日は必ず連絡が取れる電話番号をご登録いただき、ドライバーからの着信にご対応いただきますようお願いいたします。
        </p>
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        {submitting
          ? (mode === "edit" ? "保存中..." : "送信中...")
          : (mode === "edit" ? "編集内容を保存" : inventory ? "本登録してkintone連携・管理番号を発行" : "申請する")}
      </button>
    </fieldset></form>
  );
}
