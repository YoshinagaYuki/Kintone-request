"use client";
import {RegisteredEditRetry} from "./registered-edit-retry";
import {StaffNameField} from "../admin/staff-name-field";
import {BillingPreferenceFields} from './billing-preference-fields';
import {crossesMonth,validateBillingPreference,type BillingPart} from '@/lib/billing-preference';
import {useFormDraft,DraftNotice} from "@/components/drafts/form-draft";
import {EmailRecipientFields} from "./email-recipient-fields";

import {SHIPPING_DATE_REQUEST_NOTE} from '@/lib/application-shipping';
import {eventShippingDates,kitAllowsProduct,type KitProductRule} from '@/lib/tezukuru-application';
import {addDays,validDate} from '@/lib/inventory/gantt';
import { FormErrorSummary } from "./form-error-summary";

import{parseEmailRecipients}from'@/lib/email-recipients';

import{RentalItemFields,type RentalDraft}from'./rental-item-fields';
import{validateRentalItems}from'@/lib/inventory/rental-items';
import { useState, useId } from "react";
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

const MAX_CUSTOMER_REQUESTS = 2000;
const BILLING_MONTHS = Array.from({ length: 12 }, (_, i) => `${i + 1}月分`);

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
  applicantName?: string;
  skipApplicantContact?: boolean;
  applicantPhone?: string;
  applicantEmail?: string;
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
  baseUpdatedAt,inventory,rentalItemsOptions,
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
  inventory?:{staff:{id:string;name:string}[];deliveryRequired:boolean;pickupRequired:boolean;onBack:()=>void;onSubmit:(payload:Record<string,unknown>)=>Promise<void>};
}) {
  const router = useRouter();
  const pathname=usePathname();
  const iv = initialValues ?? {};
  const [skipApplicantContact,setSkipApplicantContact]=useState(!!iv.skipApplicantContact);
  const optionalShippingDetails=!!inventory || mode === "edit";
  const canSkipApplicantContact=!!inventory || (mode === "edit" && !!iv.skipApplicantContact);
  const omitApplicantContact=canSkipApplicantContact && skipApplicantContact;
  const[rentalItems,setRentalItems]=useState<RentalDraft[]>(iv.rentalItems??[]);
  const fieldPrefix = useId();
  const fieldId = (name: string) => `${fieldPrefix}-${name}`;
  const [selectedId, setSelectedId] = useState(
    formTypes.length === 1 ? formTypes[0].id : ""
  );

  // 入力者情報
  const [applicantName, setApplicantName] = useState(iv.applicantName ?? "");
  const [applicantPhone, setApplicantPhone] = useState(iv.applicantPhone ?? "");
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
  const [shippingFee, setShippingFee] = useState(iv.shippingFee ?? "");

  // 商品(最初は3行。最大10行まで追加可能)
  const [products, setProducts] = useState<ProductRow[]>(
    iv.products && iv.products.length > 0
      ? iv.products
      : [emptyProduct(), emptyProduct(), emptyProduct()]
  );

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
  const lockEventDates=isTezukuru&&!inventory&&(mode!=='edit'||!!iv.deliveryDate&&!!iv.pickupDate);
  const [eventStart,setEventStart]=useState(iv.deliveryDate&&validDate(iv.deliveryDate)?addDays(iv.deliveryDate,1):'');
  const [eventEnd,setEventEnd]=useState(iv.pickupDate&&validDate(iv.pickupDate)?addDays(iv.pickupDate,-1):'');
  const deliveryDate=lockEventDates?(validDate(eventStart)?addDays(eventStart,-1):''):manualDeliveryDate;
  const pickupDate=lockEventDates?(validDate(eventEnd)?addDays(eventEnd,1):''):manualPickupDate;
  const effectiveRentalStatus=isTezukuru?(inventory?'new_rental':mode==='edit'&&rentalStatus?rentalStatus:'already_renting'):rentalStatus;


  // 集荷の実効値(「配送情報と同じ」時は配送の値を使用。個別入力値 pickup* は保持し、
  // チェック解除で元の入力が消えない)。日付は対象外(独立入力)。
  const effPickupPostal = sameAsDelivery ? deliveryPostal : pickupPostal;
  const effPickupAddress = sameAsDelivery ? deliveryAddress : pickupAddress;
  const effPickupHandover = sameAsDelivery ? deliveryReceiver : pickupHandover;
  const effPickupContact = sameAsDelivery ? deliveryContact : pickupContact;

  /** スロット番号(行番号=idx+1)で選択可能な商品名(除外スロットを反映) */
  function slotOptions(slot: number): string[] {
    return productItems.filter((it) => !it.excludedSlots.includes(slot)&&(!rentalItemsOptions||!!it.id&&kitAllowsProduct(it.id,rentalItemsOptions,rentalItems.map(l=>l.item_id)))).map((it) => it.name);
  }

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
    if (!applicantName.trim()) errs.push("入力者氏名を入力してください。");
    if (!omitApplicantContact && !applicantPhone.trim()) errs.push("入力者電話番号を入力してください。");
    const emailRecipients=parseEmailRecipients(applicantEmail);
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
    if(lockEventDates){try{eventShippingDates(eventStart,eventEnd);}catch(e){errs.push(e instanceof Error?e.message:'イベント実施日を確認してください');}}
    if (!agencyName.trim()) errs.push("企業名を入力してください。");
    if (!boothName.trim()) errs.push("送付先名を入力してください。");
    if (!(!inventory&&billingSplit&&crossesMonth((lockEventDates?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(lockEventDates?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):''))))&&!billingMonth.trim()) errs.push("「◯月分として請求」を選択してください。");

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
    if(inventory?.deliveryRequired!==false){
    if (!deliveryDate.trim()) errs.push("配送日付を入力してください。");
    if (!optionalShippingDetails && !deliveryPostal.trim()) errs.push("配送郵便番号を入力してください。");
    if (!optionalShippingDetails && !deliveryAddress.trim()) errs.push("配送住所を入力してください。");
    if (!optionalShippingDetails && !deliveryReceiver.trim()) errs.push("当日受領者氏名を入力してください。");
    if (!optionalShippingDetails && !deliveryContact.trim()) errs.push("配送連絡先を入力してください。");

    }
    // 集荷(必須)
    if(inventory?.pickupRequired!==false){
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
      if(inventory)requestAnimationFrame(()=>document.querySelector('[data-tezukuru-errors]')?.scrollIntoView({block:"nearest",behavior:"auto"}));else window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    setSubmitting(true);
    setErrors([]);

    // 構造化入力 → FMTテキスト(従来の解析・登録パイプラインへ渡す)
    const rawText = buildTezukuruFmt({
      agencyName,
      boothName,
      billingMonth:!inventory&&billingSplit&&crossesMonth((lockEventDates?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(lockEventDates?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):'')))? `${Number(billingParts[0]?.month.slice(5)||1)}月分`:billingMonth,
      shippingFee:mode==='edit'?shippingFee:'',
      products,
      deliveryDate,
      deliveryPostal,
      deliveryAddress,
      deliveryReceiver,
      deliveryContact,
      pickupDate,
      // 集荷は実効値(「配送情報と同じ」時はコピー後の実際の値をFMTへ含める)
      pickupPostal: effPickupPostal,
      pickupAddress: effPickupAddress,
      pickupHandover: effPickupHandover,
      pickupContact: effPickupContact,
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
    try{if(!inventory&&billingSplit&&crossesMonth((lockEventDates?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(lockEventDates?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):''))))requestedBilling=validateBillingPreference(billingParts,(lockEventDates?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):'')),(lockEventDates?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):'')));}catch(e){setErrors([e instanceof Error?e.message:'請求の分割を確認してください']);setSubmitting(false);return;}
    const payload = {
      billing_parts:requestedBilling,
      form_type_id: selected.id,
      raw_text: rawText,
      structured: true,
      ...(lockEventDates?{event_start:eventStart,event_end:eventEnd}:{}),
      applicant_name: applicantName.trim(),
      skip_applicant_contact: omitApplicantContact,
      applicant_phone: omitApplicantContact ? "" : applicantPhone.trim(),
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
        if(inventory)requestAnimationFrame(()=>document.querySelector('[data-tezukuru-errors]')?.scrollIntoView({block:"nearest",behavior:"auto"}));else window.scrollTo({ top: 0, behavior: "auto" });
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
      if(inventory)requestAnimationFrame(()=>document.querySelector('[data-tezukuru-errors]')?.scrollIntoView({block:"nearest",behavior:"auto"}));else window.scrollTo({ top: 0, behavior: "auto" });
    } catch(e) {
      if(inventory&&e instanceof Error){setErrors([e.message]);requestAnimationFrame(()=>document.querySelector('[data-tezukuru-errors]')?.scrollIntoView({block:"nearest",behavior:"auto"}));}else setErrors(["通信エラーが発生しました。時間をおいて再度お試しください。"]);
    } finally {
      setSubmitting(false);
    }
  }

  /** 入力途中かどうか(事業選択に戻る際の確認用) */
  function hasAnyInput(): boolean {
    return Boolean(
      applicantName || applicantPhone || applicantEmail || companyStaffName ||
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
  const roInputClass =
    "mt-1 w-full rounded-md border border-gray-200 bg-gray-100 p-2.5 text-sm text-gray-600";
  const labelClass = "block text-sm font-medium text-gray-700";
  const req = <span className="text-red-600">*</span>;
  const filledProductCount = validProducts(products).length;

  const draft=useFormDraft(draftKey??`application:apply-form:${pathname}:${requestId??(formTypes.map(f=>f.id).join(","))}`,{billingSplit,billingParts,externalStaff,skipApplicantContact,rentalItems,selectedId,applicantName,applicantPhone,applicantEmail,companyStaffName,rentalStatus,rentalPlanId,agencyName,boothName,billingMonth,shippingFee,products,manualDeliveryDate,deliveryPostal,deliveryAddress,deliveryReceiver,deliveryContact,manualPickupDate,pickupPostal,pickupAddress,pickupHandover,pickupContact,sameAsDelivery,slipTo,slipCc,emergencyName,emergencyPhone,snsPromotion,customerRequests,eventStart,eventEnd},{billingSplit:setBillingSplit,billingParts:setBillingParts,externalStaff:setExternalStaff,skipApplicantContact:setSkipApplicantContact,rentalItems:setRentalItems,selectedId:setSelectedId,applicantName:setApplicantName,applicantPhone:setApplicantPhone,applicantEmail:setApplicantEmail,companyStaffName:setCompanyStaffName,rentalStatus:setRentalStatus,rentalPlanId:setRentalPlanId,agencyName:setAgencyName,boothName:setBoothName,billingMonth:setBillingMonth,shippingFee:setShippingFee,products:setProducts,manualDeliveryDate:setDeliveryDate,deliveryPostal:setDeliveryPostal,deliveryAddress:setDeliveryAddress,deliveryReceiver:setDeliveryReceiver,deliveryContact:setDeliveryContact,manualPickupDate:setPickupDate,pickupPostal:setPickupPostal,pickupAddress:setPickupAddress,pickupHandover:setPickupHandover,pickupContact:setPickupContact,sameAsDelivery:setSameAsDelivery,slipTo:setSlipTo,slipCc:setSlipCc,emergencyName:setEmergencyName,emergencyPhone:setEmergencyPhone,snsPromotion:setSnsPromotion,customerRequests:setCustomerRequests,eventStart:setEventStart,eventEnd:setEventEnd},true,draftBaseline??baseUpdatedAt??'');
  if(savedEditJob)return <div className="mt-6 space-y-3"><p role="alert" className="text-sm text-rose-800">{errors.join(' / ')}</p><RegisteredEditRetry jobId={savedEditJob} onComplete={()=>{draft.clear();router.push(`/admin/requests/${requestId}`);router.refresh();}}/></div>;
  return (
    <form onSubmit={handleSubmit} className="application-form mt-6 space-y-6"><DraftNotice draft={{...draft,discard:()=>{if(draft.discard())onDraftDiscard?.();}}}/>
      <button
        type="button"
        onClick={inventory?inventory.onBack:handleBack}
        className="inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:underline"
      >
        ← {inventory?"仮押さえの編集に戻る":mode === "edit" ? "申請詳細に戻る" : "事業選択に戻る"}
      </button>
      {mode === "edit" && (
        <p className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          管理者による申請内容の編集です。保存しても申請完了メール・承認完了メールは再送されません。
        </p>
      )}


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
        "配送郵便番号": fieldId("deliveryPostal"),
        "配送住所": fieldId("deliveryAddress"),
        "当日受領者氏名": fieldId("deliveryReceiver"),
        "配送連絡先": fieldId("deliveryContact"),
        "集荷日付": fieldId("pickupDate"),
        "集荷郵便番号": fieldId(sameAsDelivery ? "deliveryPostal" : "effPickupPostal"),
        "集荷住所": fieldId(sameAsDelivery ? "deliveryAddress" : "effPickupAddress"),
        "当日引渡者氏名": fieldId(sameAsDelivery ? "deliveryReceiver" : "effPickupHandover"),
        "集荷連絡先": fieldId(sameAsDelivery ? "deliveryContact" : "effPickupContact"),
        "要望・連絡事項": fieldId("customerRequests"),
        "イベントブース": fieldId("boothName"),
        "レンタルプラン": fieldId("rentalPlanId"),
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
          <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-800">入力者情報</h2>
            <div className="mt-3 space-y-3">
              <div>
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
              </div>
              {canSkipApplicantContact && <label className="flex min-h-11 items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm"><input type="checkbox" checked={omitApplicantContact} onChange={e=>setSkipApplicantContact(e.target.checked)} className="mt-0.5 h-5 !min-h-0 w-5 shrink-0"/><span>社内で本登録するため、電話番号・メールアドレスの入力を省略する<span className="mt-1 block text-xs text-slate-600">担当者への確認・追加承認を省略し、入力後そのまま本登録します。申請・承認完了メールは送信されません。配送先の連絡先・伝票番号連絡先は別途入力してください。</span></span></label>}
              {!omitApplicantContact && <>
              <div>
                <label htmlFor={fieldId("applicantPhone")} className={labelClass}>電話番号 {req}</label>
                <input
                  type="tel"
                  id={fieldId("applicantPhone")} value={applicantPhone}
                  onChange={(e) => setApplicantPhone(e.target.value)}
                  maxLength={30}
                  autoComplete="tel"
                  inputMode="tel"
                  placeholder="090-1234-5678"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor={fieldId("applicantEmail")} className={labelClass}>メールアドレス {req}</label>
                <EmailRecipientFields id={fieldId("applicantEmail")} value={applicantEmail} onChange={setApplicantEmail} inputClass={inputClass}/>
                <p className="mt-1 text-xs text-gray-500">
                  1行に1件入力してください。「＋」で追加できます（20件まで）。申請完了・承認完了メールを入力した全員へお送りします。<br/>配送伝票（伝票番号）に関するメールの送付先は、下の「伝票番号連絡先」に入力してください。
                </p>
              </div>
              </>}
              <div>
                <label htmlFor={fieldId("companyStaffName")} className={labelClass}>弊社担当者氏名 {req}</label>
                {inventory?<StaffNameField label="弊社担当者氏名" value={companyStaffName} external={externalStaff} onExternalChange={setExternalStaff} onChange={setCompanyStaffName} options={inventory.staff.map(s=>s.name)}/>:<input
                  type="text"
                  id={fieldId("companyStaffName")} value={companyStaffName}
                  onChange={(e) => setCompanyStaffName(e.target.value)}
                  maxLength={100}
                  placeholder="例：吉永、田中、山田太郎"
                  className={inputClass}
                />}
                <p className="mt-1 text-xs text-gray-500">
                  弊社の担当者名をご入力ください(社内で正式名称に確認・修正します)。
                </p>
              </div>
            </div>
          </section>

          {/* 基本情報 */}
          <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-800">基本情報</h2>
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
                <label htmlFor={fieldId("boothName")} className={labelClass}>送付先名 {req}</label>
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

          {usesRentalPlan&&effectiveRentalStatus==='new_rental'&&<section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm"><label htmlFor={fieldId("rentalPlanId")} className={labelClass}>レンタルプラン {req}</label><select id={fieldId("rentalPlanId")} value={rentalPlanId} onChange={e=>setRentalPlanId(e.target.value)} className={inputClass}><option value="">選択してください</option>{rentalPlans.filter(p=>p.is_active).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><p className="mt-1 text-xs text-gray-500">本登録する案件のレンタルプランを選択してください。</p></section>}
          {rentalItemsOptions&&<RentalItemFields options={rentalItemsOptions} value={rentalItems} onChange={setRentalItems}/>}
          {lockEventDates&&<section className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4"><h2 className="font-semibold text-slate-800">イベント実施日</h2><div className="mt-3 grid grid-cols-2 gap-3"><label className={labelClass}>開始日 {req}<input aria-label="イベント開始日" type="date" required min="2000-01-02" max="2100-12-30" value={eventStart} onChange={e=>{const d=e.target.value;setEventStart(d);if(!eventEnd||eventEnd<d)setEventEnd(d);}} className={inputClass}/></label><label className={labelClass}>終了日 {req}<input aria-label="イベント終了日" type="date" required min={eventStart||'2000-01-02'} max="2100-12-30" value={eventEnd} onChange={e=>setEventEnd(e.target.value)} className={inputClass}/></label></div><p className="mt-2 text-xs leading-6 text-slate-500">{SHIPPING_DATE_REQUEST_NOTE}</p></section>}
<BillingPreferenceFields allowSplit={!inventory} start={(lockEventDates?eventStart:(validDate(deliveryDate)?addDays(deliveryDate,1):''))} end={(lockEventDates?eventEnd:(validDate(pickupDate)?addDays(pickupDate,-1):''))} month={billingMonth} onMonth={setBillingMonth} enabled={billingSplit} onEnabled={setBillingSplit} rows={billingParts} onChange={setBillingParts} id={fieldId('billingMonth')}/>
          {/* 商品(コンテンツ)①〜⑩ */}
          <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-800">商品 {req}</h2>
              <span className="text-xs text-gray-500">
                {filledProductCount} / {MAX_PRODUCTS} 件
              </span>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              商品を選び、数量({minimumOrderQuantity}以上の整数)を入力してください。空欄の行は送信されません。
            </p>
            <div className="mt-3 space-y-2">
              {products.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-6 shrink-0 text-xs text-gray-400">{i + 1}.</span>
                  <select
                    id={fieldId(`product-${i}`)} aria-label={`商品${i + 1}`}
                    value={p.name}
                    onChange={(e) => updateProduct(i, { name: e.target.value })}
                    className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none"
                  >
                    <option value="">商品を選択</option>
                    {p.name&&!slotOptions(i+1).includes(p.name)&&<option value={p.name} disabled>{p.name}（レンタル品の候補から選び直してください）</option>}
                    {slotOptions(i + 1).map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={minimumOrderQuantity}
                    step={1}
                    id={fieldId(`quantity-${i}`)} aria-label={`商品${i + 1}の数量`}
                    value={p.quantity}
                    onChange={(e) => updateProduct(i, { quantity: e.target.value })}
                    placeholder="数量"
                    className="w-24 shrink-0 rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => removeProduct(i)}
                    disabled={products.length <= 1}
                    aria-label={`商品${i + 1}を削除`}
                    className="shrink-0 rounded-md border border-gray-300 px-2 py-2 text-xs text-gray-500 hover:bg-gray-50 disabled:opacity-40"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            {products.length < MAX_PRODUCTS && (
              <button
                type="button"
                onClick={addProduct}
                className="mt-3 rounded-md border border-blue-300 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
              >
                ＋ 商品を追加
              </button>
            )}
          </section>

          {/* 配送 */}
          {inventory?.deliveryRequired!==false&&<section id="delivery-information" className="scroll-mt-24 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-800">配送</h2>{optionalShippingDetails&&<p className="mt-2 text-xs text-slate-500">住所・郵便番号・氏名・連絡先は後から入力できます（空欄可）。</p>}
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor={fieldId("deliveryDate")} className={labelClass}>配送日付 {req}</label>
                <input type="date" id={fieldId("deliveryDate")} readOnly={lockEventDates} aria-readonly={lockEventDates} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor={fieldId("deliveryPostal")} className={labelClass}>郵便番号 {!optionalShippingDetails&&req}</label>
                <input type="text" id={fieldId("deliveryPostal")} value={deliveryPostal} onChange={(e) => setDeliveryPostal(e.target.value)} maxLength={10} inputMode="numeric" placeholder="123-4567" className={inputClass} />
              </div>
              <div>
                <label htmlFor={fieldId("deliveryAddress")} className={labelClass}>住所 {!optionalShippingDetails&&req}</label>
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
          </section>}

          {/* 集荷 */}
          {inventory?.pickupRequired!==false&&<section id="pickup-information" className="scroll-mt-24 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-gray-800">集荷</h2>{optionalShippingDetails&&<p className="mt-2 text-xs text-slate-500">住所・郵便番号・氏名・連絡先は後から入力できます（空欄可）。</p>}

            <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-md border border-blue-200 bg-blue-50 p-2.5 text-sm font-medium text-blue-800">
              <input
                type="checkbox"
                checked={sameAsDelivery}
                onChange={(e) => setSameAsDelivery(e.target.checked)}
                className="h-4 w-4 accent-blue-600"
              />
              配送情報と同じ(郵便番号・住所・引渡者氏名・連絡先を配送からコピー)
            </label>

            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor={fieldId("pickupDate")} className={labelClass}>集荷日付 {req}</label>
                {/* 集荷日付は「配送情報と同じ」の対象外(独立入力) */}
                <input type="date" id={fieldId("pickupDate")} readOnly={lockEventDates} aria-readonly={lockEventDates} value={pickupDate} onChange={(e) => setPickupDate(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor={fieldId("effPickupPostal")} className={labelClass}>郵便番号 {!optionalShippingDetails&&req}</label>
                <input type="text" id={fieldId("effPickupPostal")} value={effPickupPostal} onChange={(e) => setPickupPostal(e.target.value)} readOnly={sameAsDelivery} maxLength={10} inputMode="numeric" placeholder="123-4567" className={sameAsDelivery ? roInputClass : inputClass} />
              </div>
              <div>
                <label htmlFor={fieldId("effPickupAddress")} className={labelClass}>住所 {!optionalShippingDetails&&req}</label>
                <input type="text" id={fieldId("effPickupAddress")} value={effPickupAddress} onChange={(e) => setPickupAddress(e.target.value)} readOnly={sameAsDelivery} maxLength={300} placeholder="東京都〇〇区〇〇 1-2-3" className={sameAsDelivery ? roInputClass : inputClass} />
              </div>
              <div>
                <label htmlFor={fieldId("effPickupHandover")} className={labelClass}>当日引渡者氏名 {!optionalShippingDetails&&req}</label>
                <input type="text" id={fieldId("effPickupHandover")} value={effPickupHandover} onChange={(e) => setPickupHandover(e.target.value)} readOnly={sameAsDelivery} maxLength={100} placeholder="当日の引き渡し担当者" className={sameAsDelivery ? roInputClass : inputClass} />
              </div>
              <div>
                <label htmlFor={fieldId("effPickupContact")} className={labelClass}>連絡先 {!optionalShippingDetails&&req}</label>
                <input type="tel" id={fieldId("effPickupContact")} value={effPickupContact} onChange={(e) => setPickupContact(e.target.value)} readOnly={sameAsDelivery} maxLength={30} inputMode="tel" placeholder="090-1234-5678" className={sameAsDelivery ? roInputClass : inputClass} />
              </div>
            </div>
          </section>}

          {/* 伝票番号連絡先 */}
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

          {/* 緊急時責任者 */}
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

          {/* SNS宣伝(てずくーるのみ・必須) */}
          {isTezukuru && (
            <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-gray-800">
                SNSでの宣伝について {req}
              </h2>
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
            </section>
          )}
        </>
      )}

      {/* お客様からの要望(任意) */}
      <div>
        <label htmlFor={fieldId("customerRequests")} className={labelClass}>
          お客様からの要望{" "}
          <span className="text-xs font-normal text-gray-500">(任意)</span>
        </label>
        <textarea
          id={fieldId("customerRequests")} value={customerRequests}
          onChange={(e) => setCustomerRequests(e.target.value)}
          rows={4}
          maxLength={MAX_CUSTOMER_REQUESTS}
          placeholder="イベント内容に関するご相談、その他の連絡事項をご入力ください。"
          className="mt-1 w-full rounded-md border border-gray-300 bg-white p-3 text-sm focus:border-blue-500 focus:outline-none"
        />
        <p className="mt-1 text-right text-xs text-gray-400">
          {customerRequests.length} / {MAX_CUSTOMER_REQUESTS}
        </p>
      </div>

      <button
        type="submit"
        disabled={submitting || !selected}
        className="w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        {submitting
          ? (mode === "edit" ? "保存中..." : "送信中...")
          : (mode === "edit" ? "編集内容を保存" : "申請する")}
      </button>
    </form>
  );
}
