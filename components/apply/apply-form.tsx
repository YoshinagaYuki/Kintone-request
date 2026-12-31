"use client";
import { AdminShippingChoices } from "./shipping-choices";
import { bothRequired } from "@/lib/inventory/shipment-requirements";
import {salesLabel,salesMonth} from "@/lib/sales-month";
import { phoneInputValue } from "@/components/apply/phone-input";
import { applicantMode } from "@/lib/inventory/applicant-mode";
import {RegisteredEditRetry} from "./registered-edit-retry";
import {StaffNameField} from "../admin/staff-name-field";
import {BillingPreferenceFields} from './billing-preference-fields';
import {crossesMonth,validateBillingPreference,type BillingPart} from '@/lib/billing-preference';
import {ApprovalFeeFields} from "../admin/approval-fee-fields";
import {MonthlyBillingManager} from "../admin/monthly-billing-manager";
import {useFormDraft,DraftNotice} from "@/components/drafts/form-draft";
import {EmailRecipientFields} from "./email-recipient-fields";

import {automaticShippingDay} from "@/lib/application-shipping";
import {RentalShippingFields,UsagePeriodFields,useRentalDateChanges,RentalFormHeader,RentalFormFooter,MAX_CUSTOMER_REQUESTS} from "./rental-fields";
import {eventShippingDates,kitAllowsProduct,type KitProductRule} from '@/lib/tezukuru-application';
import {addDays,validDate} from '@/lib/inventory/gantt';
import { changedApprovalFees } from "@/lib/approval-fees";
import { RentalProducts } from "./rental-products";
import { FormErrorSummary } from "./form-error-summary";

import{parseApplicantRecipients}from'@/lib/email-recipients';

import{RentalItemFields,type RentalDraft}from'./rental-item-fields';
import{validateRentalItems}from'@/lib/inventory/rental-items';
import { useMemo, useState, useId, useEffect } from "react";
import type { RegistrationSummary } from "../admin/confirmation-overview";
import { useRouter, usePathname } from "next/navigation";
import {
  type RentalPlan,
  type RentalStatus,
} from "@/types/request";
import {
  buildTezukuruFmt,
  validProducts,
  MAX_PRODUCTS,
  SNS_PROMOTION_LABELS,
  type ProductRow,
} from "@/lib/tezukuru-fmt";

/**
 * 申請フォーム(構造化入力)。
 * ・FMT貼り付けは廃止。商品①〜⑩(商品マスターのプルダウン+数量)と配送/集荷情報を個別入力。
 * ・送信時に buildTezukuruFmt で従来と同じFMTテキストへ組み立てて送信するため、
 *   サーバー側(解析・kintone登録・承認・通知・履歴)は変更不要。
 * ・数量の最小値は system_settings(minimumOrderQuantity)で管理(ハードコードしない)。
 * ・弊社担当者は入力者情報として入力(承認時に正式名称へ確定)。
 * ・レンタル状況/プランは既存機能を維持。
 */
export type SelectFieldDef = {
  label: string;
  options: string[];
  required?: boolean;
};

export type ApplyFormType = {
  id: string;
  name: string;
  fmt_template: string;
  input_guide: string;
  notes: string;
  select_fields: SelectFieldDef[];
  has_rental_plan?: boolean;
  /** てずくーる(App49)か。SNS宣伝など てずくーる限定項目の表示判定に使う(表示名では判定しない) */
  is_tezukuru?: boolean;
};

/**
 * 担当者マスター(staff_members)の選択肢。
 * 担当者選択は現在機能オフ(公開申請では非表示)だが、再開できるよう型/コンポーネントは残置。
 */
export type StaffOption = {
  id: string;
  name: string;
  company: string;
};



const emptyProduct = (): ProductRow => ({ name: "", quantity: "" });

/** 商品マスターの1件(スロット固有の除外情報つき) */
export type ProductItem = {
  id?:string;
  name: string;
  /** このスロット番号(1〜10)では選択不可 */
  excludedSlots: number[];
};

/** 編集モードの初期値(申請詳細から parsed_data + 申請者情報を詰めて渡す) */
export type TezukuruInitialValues = {
  monthlyBilling?: boolean;
  approvedDeliveryFee?: string;
  approvedRentalFee?: string;
  operatorName?: string;
  applicantName?: string;
  skipApplicantContact?: boolean;
  applicantPhone?: string;
  applicantEmail?: string;
  applicantCc?: string;
  companyStaffName?: string;
  externalStaff?:boolean;
  rentalItems?: RentalDraft[];
  rentalStatus?: RentalStatus | "";
  rentalPlanId?: string;
  agencyName?: string;
  boothName?: string;
  billingParts?: BillingPart[];
  billingMonth?: string;
  shippingFee?: string;
  products?: ProductRow[];
  usageStart?:string;
  usageEnd?:string;
  deliveryDate?: string;
  deliveryPostal?: string;
  deliveryAddress?: string;
  deliveryReceiver?: string;
  deliveryContact?: string;
  pickupDate?: string;
  pickupPostal?: string;
  pickupAddress?: string;
  pickupHandover?: string;
  pickupContact?: string;
  slipTo?: string;
  slipCc?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  snsPromotion?: "" | "yes" | "no";
  customerRequests?: string;
};

export function ApplyForm({
  formTypes,
  rentalPlans,
  productItems,
  minimumOrderQuantity,
  backHref = "/apply",
  mode = "create",
  requestId,
  draftKey, draftBaseline, onDraftDiscard,
  initialValues,
  baseUpdatedAt,inventory,rentalItemsOptions,allowShippingChoice=false,shippingRequirements,
}: {
  formTypes: ApplyFormType[];
  rentalPlans: RentalPlan[];
  /** 商品(コンテンツ)の選択肢(商品マスターの有効な正式名称+除外スロット) */
  productItems: ProductItem[];
  /** 数量の最小値(system_settings) */
  minimumOrderQuantity: number;
  /** 「事業選択に戻る」ボタンの遷移先(既定: /apply) */
  backHref?: string;
  /** "create"=新規申請 / "edit"=管理者編集 */
  mode?: "create" | "edit";
  /** 編集対象の申請ID(mode="edit" で必須) */
  requestId?: string;
  /** 編集時の初期値 */
  initialValues?: TezukuruInitialValues;
  /** 編集開始時の updated_at(楽観ロック用。mode="edit" で渡す) */
  baseUpdatedAt?: string;
  draftKey?: string;
  draftBaseline?: string;
  onDraftDiscard?:()=>void;
  rentalItemsOptions?:(KitProductRule&{name:string})[];
  allowShippingChoice?:boolean;
  shippingRequirements?:{deliveryRequired:boolean;pickupRequired:boolean};
  inventory?:{staff:{id:string;name:string}[];deliveryRequired:boolean;pickupRequired:boolean;onSummaryChange?:(value:RegistrationSummary)=>void;onBack:()=>void;onSubmit:(payload:Record<string,unknown>)=>Promise<void>};
}) {
  const router = useRouter();
  const pathname=usePathname();
  const iv = initialValues ?? {};
  const [requestedShipping,setRequestedShipping]=useState(bothRequired);
  const adminChoice=!!allowShippingChoice&&!inventory&&mode==="create";
  const {deliveryRequired,pickupRequired}=inventory??shippingRequirements??(adminChoice?requestedShipping:bothRequired);
  const optionalShippingDetails=!!inventory || mode === "edit";
  const { operator, omitApplicantContact } = applicantMode(iv, !!inventory, mode === "edit");
  const[rentalItems,setRentalItems]=useState<RentalDraft[]>(iv.rentalItems??[]);
  const fieldPrefix = useId();
  const fieldId = (name: string) => `${fieldPrefix}-${name}`;
  const [selectedId, setSelectedId] = useState(
    formTypes.length === 1 ? formTypes[0].id : ""
  );

  // 入力者情報
  const [applicantName, setApplicantName] = useState(iv.applicantName ?? "");
  const [applicantPhone, setApplicantPhone] = useState(iv.applicantPhone ?? "");
  const [applicantCc,setApplicantCc]=useState(iv.applicantCc??"");
  const [applicantEmail, setApplicantEmail] = useState(iv.applicantEmail ?? "");
  const [companyStaffName, setCompanyStaffName] = useState(iv.companyStaffName ?? "");
  const [externalStaff,setExternalStaff]=useState(iv.externalStaff??false);

  // レンタル
  const [rentalStatus, setRentalStatus] = useState<RentalStatus | "">(iv.rentalStatus ?? "");
  const [rentalPlanId, setRentalPlanId] = useState(iv.rentalPlanId ?? "");

  // 基本情報
  const [agencyName, setAgencyName] = useState(iv.agencyName ?? "");
  const [boothName, setBoothName] = useState(iv.boothName ?? "");
  const [billingMonth, setBillingMonth] = useState(iv.billingMonth ?? "");
  const [billingSplit,setBillingSplit]=useState(!!iv.billingParts?.length);
  const [billingParts,setBillingParts]=useState<BillingPart[]>(iv.billingParts??[]);
  const [approvedDeliveryFee, setApprovedDeliveryFee] = useState(iv.approvedDeliveryFee ?? "");
  const [approvedRentalFee, setApprovedRentalFee] = useState(iv.approvedRentalFee ?? "");
  const [shippingFee, setShippingFee] = useState(iv.shippingFee ?? "");

  // 商品(最大10行まで追加可能)
  const [products, setProducts] = useState<ProductRow[]>(
    iv.products && iv.products.length > 0
      ? iv.products
      : [emptyProduct()]
  );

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
  const [pickupHandover, setPickupHandover] = useState(iv.pickupHandover ?? "");
  const [pickupContact, setPickupContact] = useState(iv.pickupContact ?? "");

  // 「配送情報と同じ」(集荷の 郵便番号/住所/引渡者/連絡先 を配送から反映。日付は連動しない)
  const [sameAsDelivery, setSameAsDelivery] = useState(false);

  // 伝票番号連絡先 / 緊急時責任者
  const [slipTo, setSlipTo] = useState(iv.slipTo ?? "");
  const [slipCc, setSlipCc] = useState(iv.slipCc ?? "");
  const [emergencyName, setEmergencyName] = useState(iv.emergencyName ?? "");
  const [emergencyPhone, setEmergencyPhone] = useState(iv.emergencyPhone ?? "");

  // SNS宣伝(てずくーるのみ・必須)。"" = 未選択 / "yes" / "no"
  const [snsPromotion, setSnsPromotion] = useState<"" | "yes" | "no">(iv.snsPromotion ?? "");

  const [customerRequests, setCustomerRequests] = useState(iv.customerRequests ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const [savedEditJob,setSavedEditJob]=useState('');
  const [submitting, setSubmitting] = useState(false);

  const selected = formTypes.find((f) => f.id === selectedId) ?? null;
  const usesRentalPlan = Boolean(selected?.has_rental_plan);
  // てずくーる限定項目(SNS宣伝)の表示判定。表示名ではなく is_tezukuru(App49)で判定
  const isTezukuru = Boolean(selected?.is_tezukuru);
  const editFees = isTezukuru && !inventory && mode==="edit" && !!requestId;
  const lockEventDates=isTezukuru&&!inventory&&mode!=="edit";
  const [eventStart,setEventStart]=useState(iv.usageStart||automaticShippingDay(iv.deliveryDate??"",1));
  const [eventEnd,setEventEnd]=useState(iv.usageEnd||automaticShippingDay(iv.pickupDate??"",-1));
  const {changeUsageDate,changeShippingDate}=useRentalDateChanges(
    [eventStart,setEventStart],[eventEnd,setEventEnd],[manualDeliveryDate,setDeliveryDate],[manualPickupDate,setPickupDate]);
  const deliveryDate=deliveryRequired?(lockEventDates?automaticShippingDay(eventStart,-1):manualDeliveryDate):"";
  const pickupDate=pickupRequired?(lockEventDates?automaticShippingDay(eventEnd,1):manualPickupDate):"";
  const effectiveRentalStatus=isTezukuru?(inventory?'new_rental':mode==='edit'&&rentalStatus?rentalStatus:'already_renting'):rentalStatus;


  // 集荷の実効値(「配送情報と同じ」時は配送の値を使用。個別入力値 pickup* は保持し、
  // チェック解除で元の入力が消えない)。日付は対象外(独立入力)。
  const onSummaryChange = inventory?.onSummaryChange;
  useEffect(() => {
    onSummaryChange?.({store:boothName, staff:companyStaffName, start:eventStart, end:eventEnd, delivery:deliveryDate, pickup:pickupDate});
  }, [onSummaryChange, boothName, companyStaffName, eventStart, eventEnd, deliveryDate, pickupDate]);

  // If the delivery leg is removed, its shared pickup address becomes separately editable.
  useEffect(() => {
    if (deliveryRequired || !sameAsDelivery) return;
    setPickupPostal(deliveryPostal);
    setPickupAddress(deliveryAddress);
    setPickupHandover(deliveryReceiver);
    setPickupContact(deliveryContact);
    setSameAsDelivery(false);
  }, [deliveryRequired, sameAsDelivery, deliveryPostal, deliveryAddress, deliveryReceiver, deliveryContact]);
  const effPickupPostal = deliveryRequired && sameAsDelivery ? deliveryPostal : pickupPostal;
  const effPickupAddress = deliveryRequired && sameAsDelivery ? deliveryAddress : pickupAddress;
  const effPickupHandover = deliveryRequired && sameAsDelivery ? deliveryReceiver : pickupHandover;
  const effPickupContact = deliveryRequired && sameAsDelivery ? deliveryContact : pickupContact;

  const optionsBySlot = useMemo(() => {
    const selectedKits = rentalItems.map(line => line.item_id);
    const allowed = rentalItemsOptions
      ? productItems.filter(item => item.id && kitAllowsProduct(item.id, rentalItemsOptions, selectedKits))
      : productItems;
    return Array.from({length: MAX_PRODUCTS}, (_,index) =>
      allowed.filter(item => !item.excludedSlots.includes(index + 1)).map(item => item.name)
    );
  }, [productItems, rentalItemsOptions, rentalItems]);
  const slotOptions = (slot: number) => optionsBySlot[slot - 1] ?? [];

  function updateProduct(i: number, patch: Partial<ProductRow>) {
    setProducts((prev) => prev.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));
  }
  function addProduct() {
    setProducts((prev) => (prev.length >= MAX_PRODUCTS ? prev : [...prev, emptyProduct()]));
  }
  function removeProduct(i: number) {
    setProducts((prev) => (prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== i)));
  }

  function validate(): string[] {
    const errs: string[] = [];
    if (!selected) errs.push("申請種別を選択してください。");

    // 入力者情報
    if (!(operator || applicantName).trim()) errs.push("入力者氏名を入力してください。");
    if (!omitApplicantContact && !applicantPhone.trim()) errs.push("入力者電話番号を入力してください。");
    const emailRecipients=parseApplicantRecipients(applicantEmail,applicantCc);
    if(!omitApplicantContact && !emailRecipients.ok)errs.push(emailRecipients.error);
    if (!companyStaffName.trim()) errs.push("弊社担当者氏名を入力してください。");

    // レンタル
    if (usesRentalPlan) {
      if (!isTezukuru && !rentalStatus) errs.push("レンタル状況を選択してください。");
      if (effectiveRentalStatus === "new_rental" && !rentalPlanId)
        errs.push("レンタルプランを選択してください。");
    }

    // Rental validation belongs with field validation, before the network step.
    // Otherwise missing kits are caught as a misleading communication failure.
    if(rentalItemsOptions){try{validateRentalItems(rentalItems,rentalItemsOptions,false);}catch(error){errs.push(error instanceof Error?error.message:'レンタル品と台数を確認してください');}}

    // 基本情報
    if(isTezukuru){try{eventShippingDates(eventStart,eventEnd);
        if(deliveryDate&&deliveryDate>eventStart)throw Error("納品日は利用開始日以前にしてください。");
        if(pickupDate&&pickupDate<eventEnd)throw Error("集荷日は利用最終日以降にしてください。");}catch(e){errs.push(e instanceof Error?e.message:'イベント実施日を確認してください');}}
    if (!agencyName.trim()) errs.push("企業名を入力してください。");
    if (!boothName.trim()) errs.push("送付先名を入力してください。");
    if (!(!inventory&&billingSplit&&crossesMonth((isTezukuru?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(isTezukuru?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):''))))&&!salesMonth(billingMonth,(isTezukuru?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')))) errs.push("「請求対象年月」を選択してください。");

    // 商品・数量(セット必須・整数・最小数量)
    let hasProduct = false;
    products.forEach((p, idx) => {
      const name = p.name.trim();
      const qty = p.quantity.trim();
      if (!name && !qty) return; // 空行は無視
      const n = idx + 1;
      if (name && !qty) {
        errs.push(`商品${n}の数量を入力してください。`);
        return;
      }
      if (!name && qty) {
        errs.push(`商品${n}が未選択です(数量のみ入力されています)。`);
        return;
      }
      if (!/^\d+$/.test(qty)) {
        errs.push(`商品${n}の数量は整数で入力してください。`);
        return;
      }
      if (Number.parseInt(qty, 10) < minimumOrderQuantity) {
        errs.push(`商品${n}の数量は${minimumOrderQuantity}以上で入力してください。`);
        return;
      }
      if(!slotOptions(n).includes(name))errs.push(`商品${n}は選択したレンタル品の候補から選び直してください。`);
      hasProduct = true;
    });
    if (!hasProduct) errs.push("商品を1つ以上入力してください。");

    // 配送(必須)
    if(deliveryRequired){
    if (!deliveryDate.trim()) errs.push("配送日付を入力してください。");
    if (!optionalShippingDetails && !deliveryPostal.trim()) errs.push("配送郵便番号を入力してください。");
    if (!optionalShippingDetails && !deliveryAddress.trim()) errs.push("配送住所を入力してください。");
    if (!optionalShippingDetails && !deliveryReceiver.trim()) errs.push("当日受領者氏名を入力してください。");
    if (!optionalShippingDetails && !deliveryContact.trim()) errs.push("配送連絡先を入力してください。");

    }
    // 集荷(必須)
    if(pickupRequired){
    if (!pickupDate.trim()) errs.push("集荷日付を入力してください。");
    if (!optionalShippingDetails && !effPickupPostal.trim()) errs.push("集荷郵便番号を入力してください。");
    if (!optionalShippingDetails && !effPickupAddress.trim()) errs.push("集荷住所を入力してください。");
    if (!optionalShippingDetails && !effPickupHandover.trim()) errs.push("当日引渡者氏名を入力してください。");
    if (!optionalShippingDetails && !effPickupContact.trim()) errs.push("集荷連絡先を入力してください。");

    }
    // SNS宣伝(てずくーるのみ必須)
    if (isTezukuru && snsPromotion === "") {
      errs.push("SNSでの宣伝について、希望する/希望しないを選択してください。");
    }

    if (customerRequests.length > MAX_CUSTOMER_REQUESTS)
      errs.push(`要望・連絡事項は${MAX_CUSTOMER_REQUESTS}文字以内で入力してください。`);
    return errs;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !selected) return;
    const errs = validate();
    if (errs.length > 0) {
      setErrors(errs);
      return;
    }
    setSubmitting(true);
    setErrors([]);

    // 構造化入力 → FMTテキスト(従来の解析・登録パイプラインへ渡す)
    const rawText = buildTezukuruFmt({
      agencyName,
      boothName,
      billingMonth:!inventory&&billingSplit&&crossesMonth((isTezukuru?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(isTezukuru?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):'')))? salesLabel(billingParts[0]?.month??""):salesLabel(billingMonth,(isTezukuru?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):''))),
      shippingFee:mode==='edit'?shippingFee:'',
      products,
      deliveryDate,
      deliveryPostal: deliveryRequired ? deliveryPostal : "",
      deliveryAddress: deliveryRequired ? deliveryAddress : "",
      deliveryReceiver: deliveryRequired ? deliveryReceiver : "",
      deliveryContact: deliveryRequired ? deliveryContact : "",
      pickupDate,
      // 集荷は実効値(「配送情報と同じ」時はコピー後の実際の値をFMTへ含める)
      pickupPostal: pickupRequired ? effPickupPostal : "",
      pickupAddress: pickupRequired ? effPickupAddress : "",
      pickupHandover: pickupRequired ? effPickupHandover : "",
      pickupContact: pickupRequired ? effPickupContact : "",
      slipTo,
      slipCc,
      emergencyName,
      emergencyPhone,
      snsPromotion:
        snsPromotion === "yes"
          ? SNS_PROMOTION_LABELS.yes
          : snsPromotion === "no"
            ? SNS_PROMOTION_LABELS.no
            : "",
    });

    let requestedBilling:BillingPart[]=[];
    try{if(!inventory&&billingSplit&&crossesMonth((isTezukuru?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(isTezukuru?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):''))))requestedBilling=validateBillingPreference(billingParts,(isTezukuru?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(isTezukuru?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):'')));}catch(e){setErrors([e instanceof Error?e.message:'請求の分割を確認してください']);setSubmitting(false);return;}
    const payload = {
      billing_parts:requestedBilling,
      ...(editFees && !iv.monthlyBilling && changedApprovalFees(iv, approvedDeliveryFee, approvedRentalFee)),
      form_type_id: selected.id,
      raw_text: rawText,
      structured: true,
      ...(adminChoice&&(!deliveryRequired||!pickupRequired)?{shipping_requirements:requestedShipping}:{}),
      ...(isTezukuru?{event_start:eventStart,event_end:eventEnd,...(mode==="edit"?{separate_shipping_dates:true}:{})}:{}),
      applicant_name: (operator || applicantName).trim(),
      skip_applicant_contact: omitApplicantContact,
      applicant_phone: omitApplicantContact ? "" : applicantPhone.trim(),
      applicant_cc: omitApplicantContact ? "" : applicantCc.trim(),
      applicant_email: omitApplicantContact ? "" : applicantEmail.trim(),
      company_staff_name: companyStaffName.trim(),
      ...(inventory?{staff_mode:externalStaff?"external":"master"}:{}),
      rental_status: usesRentalPlan ? effectiveRentalStatus : null,
      rental_plan_id: effectiveRentalStatus === "new_rental" ? rentalPlanId : null,
      customer_requests: customerRequests.trim() || null,
      sns_promotion_requested: snsPromotion === "" ? null : snsPromotion === "yes",
      expected_updated_at: baseUpdatedAt ?? null,
      ...(rentalItemsOptions?{rental_items:rentalItems}:{}),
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

      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
          draft.clear();
        const mail = body?.mail ?? "pending";
        router.push(`/apply/complete?rid=${body?.rid ?? ""}&mail=${mail}`);
        return;
      }
      setErrors(body?.errors ?? ["送信に失敗しました。時間をおいて再度お試しください。"]);
    } catch(e) {
      if(inventory&&e instanceof Error){setErrors([e.message]);}else setErrors(["通信エラーが発生しました。時間をおいて再度お試しください。"]);
    } finally {
      setSubmitting(false);
    }
  }

  /** 入力途中かどうか(事業選択に戻る際の確認用) */
  function hasAnyInput(): boolean {
    return Boolean(
      applicantName || applicantPhone || applicantEmail || applicantCc || companyStaffName ||
      rentalStatus || rentalPlanId || agencyName || boothName || billingMonth ||
      shippingFee || deliveryDate || deliveryPostal || deliveryAddress ||
      deliveryReceiver || deliveryContact || pickupDate || pickupPostal ||
      pickupAddress || pickupHandover || pickupContact || slipTo || slipCc ||
      emergencyName || emergencyPhone || snsPromotion || customerRequests ||
      products.some((p) => p.name || p.quantity)
    );
  }

  /** 事業選択へ戻る。入力があれば確認してからブラウザ履歴に依存せず遷移 */
  function handleBack() {
    if (submitting) return;
    if (inventory) {
      if (window.confirm("入力内容は保存されません。予定の編集に戻りますか？")) inventory.onBack();
      return;
    }
    if (mode === "edit") {
      if (!window.confirm("編集内容は保存されません。申請詳細に戻りますか?")) return;
      router.push(`/admin/requests/${requestId}`);
      return;
    }
    if (hasAnyInput() && !window.confirm("入力内容は保存されません。事業選択に戻りますか?")) {
      return;
    }
    router.push(backHref);
  }

  const inputClass =
    "mt-1 w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none";
  const labelClass = "block text-sm font-medium text-gray-700";
  const req = <span className="text-red-600">*</span>;
  const filledProductCount = validProducts(products).length;

  const draft=useFormDraft(draftKey??`application:apply-form:${pathname}:${requestId??(formTypes.map(f=>f.id).join(","))}`,{requestedShipping,approvedDeliveryFee,approvedRentalFee,billingSplit,billingParts,externalStaff,rentalItems,selectedId,applicantName,applicantPhone,applicantEmail,applicantCc,companyStaffName,rentalStatus,rentalPlanId,agencyName,boothName,billingMonth,shippingFee,products,manualDeliveryDate,deliveryPostal,deliveryAddress,deliveryReceiver,deliveryContact,manualPickupDate,pickupPostal,pickupAddress,pickupHandover,pickupContact,sameAsDelivery,slipTo,slipCc,emergencyName,emergencyPhone,snsPromotion,customerRequests,eventStart,eventEnd},{requestedShipping:setRequestedShipping,approvedDeliveryFee:setApprovedDeliveryFee,approvedRentalFee:setApprovedRentalFee,billingSplit:setBillingSplit,billingParts:setBillingParts,externalStaff:setExternalStaff,rentalItems:setRentalItems,selectedId:setSelectedId,applicantName:setApplicantName,applicantPhone:setApplicantPhone,applicantEmail:setApplicantEmail,applicantCc:setApplicantCc,companyStaffName:setCompanyStaffName,rentalStatus:setRentalStatus,rentalPlanId:setRentalPlanId,agencyName:setAgencyName,boothName:setBoothName,billingMonth:setBillingMonth,shippingFee:setShippingFee,products:setProducts,manualDeliveryDate:setDeliveryDate,deliveryPostal:setDeliveryPostal,deliveryAddress:setDeliveryAddress,deliveryReceiver:setDeliveryReceiver,deliveryContact:setDeliveryContact,manualPickupDate:setPickupDate,pickupPostal:setPickupPostal,pickupAddress:setPickupAddress,pickupHandover:setPickupHandover,pickupContact:setPickupContact,sameAsDelivery:setSameAsDelivery,slipTo:setSlipTo,slipCc:setSlipCc,emergencyName:setEmergencyName,emergencyPhone:setEmergencyPhone,snsPromotion:setSnsPromotion,customerRequests:setCustomerRequests,eventStart:setEventStart,eventEnd:setEventEnd},true,draftBaseline??baseUpdatedAt??'');
  if(savedEditJob)return <div className="mt-6 space-y-3"><p role="alert" className="text-sm text-rose-800">{errors.join(' / ')}</p><RegisteredEditRetry jobId={savedEditJob} onComplete={()=>{draft.clear();router.push(`/admin/requests/${requestId}`);router.refresh();}}/></div>;
  return (
    <form onSubmit={handleSubmit} className="application-form mt-6 space-y-6"><DraftNotice draft={{...draft,discard:()=>{if(draft.discard())onDraftDiscard?.();}}}/>
    <fieldset disabled={submitting||!!savedEditJob} className="min-w-0 space-y-6">
      {editFees && (iv.monthlyBilling && requestId ? <MonthlyBillingManager requestId={requestId} /> :
        <ApprovalFeeFields material delivery={approvedDeliveryFee} rental={approvedRentalFee} onDelivery={setApprovedDeliveryFee} onRental={setApprovedRentalFee} />)}
      <RentalFormHeader editing={mode==="edit"} inventory={!!inventory} onBack={handleBack}/>
      {errors.length > 0 && <FormErrorSummary errors={errors} targets={{
        "入力者氏名": fieldId("applicantName"),
        "入力者電話番号": fieldId("applicantPhone"),
        "入力者メールアドレス": fieldId("applicantEmail"),
        "メールアドレス": fieldId("applicantEmail"),
        "弊社担当者氏名": fieldId("companyStaffName"),
        "取次店名": fieldId("agencyName"),
        "「請求対象年月": fieldId("billingMonth"),
        "配送料": fieldId("shippingFee"),
        "イベント実施日": fieldId("usageStart"),
        "利用開始日":fieldId("usageStart"),"利用最終日":fieldId("usageEnd"),
        "配送日付": fieldId("deliveryDate"),
        "配送郵便番号": fieldId("deliveryPostal"),
        "配送住所": fieldId("deliveryAddress"),
        "当日受領者氏名": fieldId("deliveryReceiver"),
        "配送連絡先": fieldId("deliveryContact"),
        "集荷日付": fieldId("pickupDate"),
        "集荷郵便番号": fieldId(deliveryRequired && sameAsDelivery ? "deliveryPostal" : "effPickupPostal"),
        "集荷住所": fieldId(deliveryRequired && sameAsDelivery ? "deliveryAddress" : "effPickupAddress"),
        "当日引渡者氏名": fieldId(deliveryRequired && sameAsDelivery ? "deliveryReceiver" : "effPickupHandover"),
        "集荷連絡先": fieldId(deliveryRequired && sameAsDelivery ? "deliveryContact" : "effPickupContact"),
        "要望・連絡事項": fieldId("customerRequests"),
        "イベントブース": fieldId("boothName"),
        "レンタルプラン": fieldId("rentalPlanId"),
        "レンタル品": fieldId("kit-0"),
        "選択したレンタル品": fieldId("kit-0"),
        "SNSでの宣伝": fieldId("sns-yes"),
        "商品を1つ": fieldId("product-0"),
        ...Object.fromEntries(products.flatMap((_, i) => [[`商品${i + 1}の数量`, fieldId(`quantity-${i}`)], [`商品${i + 1}が`, fieldId(`product-${i}`)]])),
      }} />}

      {/* 種別選択(複数種別がある場合のみ) */}
      {formTypes.length > 1 && (
        <fieldset className="min-w-0">
          <legend className="text-sm font-medium text-gray-700">申請種別 {req}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {formTypes.map((f) => (
              <label
                key={f.id}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${
                  selectedId === f.id
                    ? "border-blue-600 bg-blue-50 text-blue-800"
                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                }`}
              >
                <input
                  type="radio"
                  name="form_type"
                  value={f.id}
                  checked={selectedId === f.id}
                  onChange={() => {
                    setSelectedId(f.id);
                    setRentalStatus("");
                    setRentalPlanId("");
                    setErrors([]);
                  }}
                  className="h-4 w-4 accent-blue-600"
                />
                {f.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {selected && (
        <>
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
                <input
                  type="text"
                  id={fieldId("applicantName")} value={applicantName}
                  onChange={(e) => setApplicantName(e.target.value)}
                  maxLength={100}
                  autoComplete="name"
                  placeholder="山田 太郎"
                  className={inputClass}
                />
              </div>)}
              {!omitApplicantContact && <>
              <div>
                <label htmlFor={fieldId("applicantPhone")} className={labelClass}>電話番号 {req}</label>
                <input
                  type="tel"
                  id={fieldId("applicantPhone")} value={applicantPhone}
                  onChange={(e) => setApplicantPhone(phoneInputValue(e))}
                  maxLength={30}
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="090-1234-5678"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor={fieldId("applicantEmail")} className={labelClass}>メールアドレス {req}</label>
                <EmailRecipientFields id={fieldId("applicantEmail")} value={applicantEmail} onChange={setApplicantEmail} cc={applicantCc} onCcChange={setApplicantCc} inputClass={inputClass}/>
                <p className="mt-1 text-xs text-gray-500">
                  申請・承認のお知らせを受け取るアドレスを To に入力します。共有したい方は CC に追加できます（合計20件まで）。案件担当者は自動で CC に入ります。<br/>配送の追跡番号は、下の「伝票番号連絡先」で通知先を指定します。
                </p>
              </div>
              </>}
              <div>
                {!inventory&&<label htmlFor={fieldId("companyStaffName")} className={labelClass}>弊社担当者氏名 {req}</label>}
                {inventory?<StaffNameField inputId={fieldId("companyStaffName")} label="案件担当者" value={companyStaffName} external={externalStaff} onExternalChange={setExternalStaff} onChange={setCompanyStaffName} options={inventory.staff.map(s=>s.name)}/>:<input
                  type="text"
                  id={fieldId("companyStaffName")} value={companyStaffName}
                  onChange={(e) => setCompanyStaffName(e.target.value)}
                  maxLength={100}
                  placeholder="例：吉永、田中、山田太郎"
                  className={inputClass}
                />}
                {!inventory&&<p className="mt-1 text-xs text-gray-500">
                  ご案内したユニティの担当者名を入力してください。お客様ご自身の名前とは別です。
                </p>}
              </div>
            </div>
          </section>

          {/* 基本情報 */}
          <section id={mode==="create"&&!inventory?"apply-venue":undefined} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-800">基本情報</h2>{mode==="create"&&!inventory&&<p className="apply-hint">お申し込み企業の名前と、実際に商品を使う場所を教えてください。</p>}
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor={fieldId("agencyName")} className={labelClass}>企業名 {req}</label>
                <input
                  type="text"
                  id={fieldId("agencyName")} value={agencyName}
                  onChange={(e) => setAgencyName(e.target.value)}
                  maxLength={200}
                  placeholder="株式会社〇〇"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor={fieldId("boothName")} className={labelClass}>店舗・イベント会場名 {req}</label>
                <input
                  type="text"
                  id={fieldId("boothName")} value={boothName}
                  onChange={(e) => setBoothName(e.target.value)}
                  maxLength={200}
                  placeholder="〇〇フェス 特設ブース"
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          {isTezukuru&&<UsagePeriodFields deliveryRequired={deliveryRequired} pickupRequired={pickupRequired} fieldId={fieldId} start={eventStart} end={eventEnd} onDate={changeUsageDate} automatic={lockEventDates}/>}
<BillingPreferenceFields allowSplit={!inventory} start={(isTezukuru?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):''))} end={(isTezukuru?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):''))} month={billingMonth} onMonth={setBillingMonth} enabled={billingSplit} onEnabled={setBillingSplit} rows={billingParts} onChange={setBillingParts} id={fieldId('billingMonth')}/>
          {usesRentalPlan&&effectiveRentalStatus==='new_rental'&&<section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"><label htmlFor={fieldId("rentalPlanId")} className={labelClass}>レンタルプラン {req}</label><select id={fieldId("rentalPlanId")} value={rentalPlanId} onChange={e=>setRentalPlanId(e.target.value)} className={inputClass}><option value="">選択してください</option>{rentalPlans.filter(p=>p.is_active).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><p className="mt-1 text-xs text-gray-500">本登録する案件のレンタルプランを選択してください。</p></section>}
          <RentalProducts anchor={mode==="create"&&!inventory}
            count={filledProductCount} limit={MAX_PRODUCTS}
            help={`商品を選び、数量（${minimumOrderQuantity}以上の整数）を入力してください。空欄の行は送信されません。`}
            onAdd={addProduct} onRemove={removeProduct}
            kits={rentalItemsOptions && (
              <RentalItemFields id={fieldId("kit-0")} options={rentalItemsOptions} value={rentalItems} onChange={setRentalItems} />
            )}
            lines={products.map((p,i) => ({
              id: fieldId(`product-${i}`), name: p.name, options: slotOptions(i+1),
              onName: name => updateProduct(i, {name}),
              quantity: {
                id: fieldId(`quantity-${i}`), min: minimumOrderQuantity, value: p.quantity,
                onChange: quantity => updateProduct(i, {quantity}),
              },
            }))}
          >
            {/* SNS宣伝(てずくーるのみ・必須) */}
            {isTezukuru && (
              <fieldset className="mt-4 min-w-0 border-t border-slate-200 pt-3">
                <legend className="text-sm font-semibold text-gray-800">
                  SNSでの宣伝について {req}
                </legend>
                <div className="mt-3 flex flex-wrap gap-2">
                  {([
                    ["yes", SNS_PROMOTION_LABELS.yes],
                    ["no", SNS_PROMOTION_LABELS.no],
                  ] as const).map(([val, label]) => (
                    <label
                      key={val}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${
                        snsPromotion === val
                          ? "border-blue-600 bg-blue-50 text-blue-800"
                          : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="sns_promotion"
                        id={fieldId(`sns-${val}`)}
                        value={val}
                        checked={snsPromotion === val}
                        onChange={() => {
                          setSnsPromotion(val);
                          setErrors([]);
                        }}
                        className="h-4 w-4 accent-blue-600"
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                  <p className="font-semibold">ご注意ください</p>
                  <p className="mt-1">
                    SNSでの宣伝は<strong>有料サービス</strong>です。内容・スケジュール・案件条件等によっては
                    お受けできない場合があります。「希望する」を選択した時点では<strong>実施確定ではありません</strong>。
                    別途お見積り・ご相談のうえで実施可否を判断いたします。
                  </p>
                </div>
              </fieldset>
            )}
          </RentalProducts>

          {adminChoice&&<AdminShippingChoices value={requestedShipping} onChange={setRequestedShipping}/>}
      <RentalShippingFields fieldId={fieldId} locked={lockEventDates} optional={optionalShippingDetails}
        same={sameAsDelivery} onSame={setSameAsDelivery} pickupNameId="effPickupHandover"
        delivery={{required:deliveryRequired,date:[deliveryDate,v=>changeShippingDate("delivery",v)],postal:[deliveryPostal,setDeliveryPostal],
          address:[deliveryAddress,setDeliveryAddress],name:[deliveryReceiver,setDeliveryReceiver],contact:[deliveryContact,setDeliveryContact]}}
        pickup={{required:pickupRequired,date:[pickupDate,v=>changeShippingDate("pickup",v)],postal:[effPickupPostal,setPickupPostal],
          address:[effPickupAddress,setPickupAddress],name:[effPickupHandover,setPickupHandover],contact:[effPickupContact,setPickupContact]}}
        to={[slipTo,setSlipTo]} cc={[slipCc,setSlipCc]} emergencyName={[emergencyName,setEmergencyName]} emergencyPhone={[emergencyPhone,setEmergencyPhone]} />

        </>
      )}

      <RentalFormFooter preview={mode==="create"&&!inventory?{
          name:applicantName,email:applicantEmail,venue:boothName,start:eventStart,end:eventEnd,
          products:[...(usesRentalPlan&&effectiveRentalStatus==="new_rental"&&rentalPlanId?[rentalPlans.find(p=>p.id===rentalPlanId)?.name??""]:[]),...rentalItems.filter(r=>r.item_id).map(r=>(rentalItemsOptions?.find(o=>o.id===r.item_id)?.name??"キット")+" × "+r.quantity+"台"),...products.filter(p=>p.name).map(p=>p.name+" × "+(p.quantity===""?"数量未入力":p.quantity))],
          billing:billingSplit&&crossesMonth(eventStart,eventEnd)?billingParts.map(r=>salesLabel(r.month)).join("、"):salesLabel(billingMonth,eventStart),
          delivery:deliveryRequired?[deliveryDate,deliveryAddress,deliveryReceiver].filter(Boolean).join("　"):"手配なし",
          pickup:pickupRequired?[pickupDate,effPickupAddress,effPickupHandover].filter(Boolean).join("　"):"手配なし"
        }:undefined} fieldId={fieldId} value={[customerRequests,setCustomerRequests]}
        deliveryRequired={deliveryRequired} editing={mode==="edit"} inventory={!!inventory}
        submitting={submitting} disabled={!selected}/>
    </fieldset></form>
  );
}
