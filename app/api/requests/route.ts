import {canChooseApplicationShipping} from "@/lib/inventory/application-shipping-access";
import {readShippingRequirements} from "@/lib/inventory/shipment-requirements";
import {confirmationShippingLabels,shippingChoiceData} from "@/lib/inventory/confirmation-shipping";
import {BILLING_PREFERENCE,validateBillingPreference,billingPreferenceData} from '@/lib/billing-preference';
import {ensureStaffReview} from '@/lib/staff-review/server';
import {applyUsageShippingDates} from '@/lib/application-shipping';
import {eventShippingDates} from '@/lib/tezukuru-application';
import {assertKitProducts} from '@/lib/tezukuru-application-server';
import{parseApplicantRecipients}from'@/lib/email-recipients';
import{validateRentalItems,rentalMetadata}from'@/lib/inventory/rental-items';
import{rewriteInventoryFmt}from'@/lib/inventory/request-change';
import{addDays,validDate}from'@/lib/inventory/gantt';
import {withInventorySheetPush} from "@/lib/inventory/sheet-push";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseFmt } from "@/lib/parser/fmt-parser";
import { notifyNewRequest } from "@/lib/notify/notify";
import { sendApplicationMail } from "@/lib/mail/application-mails";
import { getMinimumOrderQuantity } from "@/lib/system-settings";
import { contentLabel, quantityLabel, MAX_PRODUCTS } from "@/lib/tezukuru-fmt";
import type { ParserConfig } from "@/types/request";

const MAX_BODY_LENGTH = 40000;
const MAX_NAME = 100;
const MAX_PHONE = 30;
const MAX_CUSTOMER_REQUESTS = 2000;

// 簡易レート制限(インメモリ)。サーバーレス本番環境では Upstash 等に置き換える
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE_LIMIT;
}

/**
 * 申請受付。ペイロード:
 *   { form_type_id, raw_text, applicant_name, applicant_phone, applicant_email,
 *     rental_status, rental_plan_id, customer_requests }
 * ・入力者情報は必須。メール形式チェック・文字数制限あり
 * ・レンタルプラン種別で new_rental の場合、サーバー側で有効プラン名を raw_text に注入
 *   already_renting の場合は レンタルプラン の必須チェックを緩和(承認時に社内で設定)
 */
async function POSTHandler(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { errors: ["送信回数が多すぎます。しばらく待ってから再度お試しください。"] },
      { status: 429 }
    );
  }

  let body: {
    form_type_id?: string;
    shipping_requirements?: unknown;
    billing_parts?:unknown;
    raw_text?: string;
    rental_items?:unknown;
    event_start?:unknown;
    event_end?:unknown;
    structured?: boolean;
    applicant_name?: string;
    applicant_phone?: string;
    applicant_email?: string;
    applicant_cc?: string;
    company_staff_name?: string;
    rental_status?: string | null;
    rental_plan_id?: string | null;
    customer_requests?: string | null;
    sns_promotion_requested?: boolean | null;
  };
  try {
    const text = await req.text();
    if (text.length > MAX_BODY_LENGTH) {
      return NextResponse.json({ errors: ["送信データが大きすぎます。"] }, { status: 413 });
    }
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ errors: ["不正なリクエストです。"] }, { status: 400 });
  }

  const errors: string[] = [];
  const form_type_id = typeof body.form_type_id === "string" ? body.form_type_id : "";
  const raw_text = typeof body.raw_text === "string" ? body.raw_text : "";
  const applicant_name = (body.applicant_name ?? "").toString().trim();
  const applicant_phone = (body.applicant_phone ?? "").toString().trim();
  const emailRecipients=parseApplicantRecipients((body.applicant_email??" ").toString(),body.applicant_cc);
  const applicant_email=emailRecipients.ok?emailRecipients.value:(body.applicant_email??"").toString().trim();
  const company_staff_name = (body.company_staff_name ?? "").toString().trim();
  const rental_status = body.rental_status ?? null;
  const rental_plan_id = body.rental_plan_id ?? null;
  const customer_requests = (body.customer_requests ?? "").toString();

  if (!form_type_id) errors.push("申請種別が指定されていません。");
  if (!raw_text.trim()) errors.push("FMTを入力してください。");
  if (!applicant_name) errors.push("入力者氏名を入力してください。");
  else if (applicant_name.length > MAX_NAME) errors.push("氏名が長すぎます。");
  if (!applicant_phone) errors.push("入力者電話番号を入力してください。");
  else if (applicant_phone.length > MAX_PHONE) errors.push("電話番号が長すぎます。");
  if(!emailRecipients.ok)errors.push(emailRecipients.error);
  if (!company_staff_name) errors.push("弊社担当者氏名を入力してください。");
  else if (company_staff_name.length > MAX_NAME) errors.push("弊社担当者氏名が長すぎます。");
  if (rental_status !== null && rental_status !== "already_renting" && rental_status !== "new_rental") {
    errors.push("レンタル状況が不正です。");
  }
  if (customer_requests.length > MAX_CUSTOMER_REQUESTS) {
    errors.push("要望・連絡事項が長すぎます。");
  }
  if (errors.length > 0) {
    return NextResponse.json({ errors }, { status: 400 });
  }

  const supabase = createAdminClient();

  // 種別の解決(公開中=is_active のもののみ。無効種別はサーバー側で拒否)
  let { data: formType } = await supabase
    .from("form_types")
    .select("id, name, version, parser_config, kintone_app_id")
    .eq("id", form_type_id)
    .eq("is_active", true)
    .maybeSingle();

  // 【非公開テスト用バイパス(ローカル開発限定)】
  // オールマイト(App10)を本番未公開(is_active=false / ALLMIGHT_PUBLIC=false)のまま、
  // ローカルでのみテスト申請できるようにする。次を「すべて」満たす場合のみ許可:
  //   (1) NODE_ENV === "development"(本番 Vercel は "production" のため常に不許可)
  //   (2) ALLOW_INACTIVE_FORM_TYPE_IDS(.env.local)に対象 form_type_id が含まれる
  //   (3) 対象種別が実際にオールマイト(kintone_app_id === 10)である
  // バイパスするのは「種別の有効判定(is_active)」のみ。必須チェック・FMT解析・保存・
  // 通知などは以降の通常処理をそのまま実行する。てずくーる(App49)には一切影響しない。
  if (!formType && process.env.NODE_ENV === "development") {
    const allowIds = (process.env.ALLOW_INACTIVE_FORM_TYPE_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowIds.includes(form_type_id)) {
      const { data: inactive } = await supabase
        .from("form_types")
        .select("id, name, version, parser_config, kintone_app_id")
        .eq("id", form_type_id)
        .maybeSingle();
      // オールマイト(App10)のみ許可。他事業の未公開種別は許可しない。
      if (inactive && (inactive.kintone_app_id as number) === 10) {
        formType = inactive;
      }
    }
  }

  if (!formType) {
    return NextResponse.json({ errors: ["申請種別が正しくありません。"] }, { status: 400 });
  }

  // 事業判定は表示名ではなく kintone_app_id(49=てずくーる)で行う
  const isTezukuru = (formType.kintone_app_id as number) === 49;
  const snsPromotionRequested =
    typeof body.sns_promotion_requested === "boolean" ? body.sns_promotion_requested : null;
  // SNS宣伝はてずくーるのみ必須(未選択=null は不可)
  if (isTezukuru && snsPromotionRequested === null) {
    return NextResponse.json(
      { errors: ["SNSでの宣伝について、希望する/希望しないを選択してください。"] },
      { status: 400 }
    );
  }

  const parserConfig = (formType.parser_config ?? {}) as ParserConfig;
  const usesRentalPlan = (parserConfig.select_fields ?? []).some(
    (sf) => sf.label === "レンタルプラン"
  );

  // レンタルプラン処理(新規のみ: サーバーで有効プラン名を注入)
  let requestedPlanId: string | null = null;
  let effectiveRawText = raw_text;
  const effectiveConfig: ParserConfig = { ...parserConfig };

  if (usesRentalPlan) {
    if (rental_status !== "already_renting" && rental_status !== "new_rental") {
      return NextResponse.json({ errors: ["レンタル状況を選択してください。"] }, { status: 400 });
    }
    if (rental_status === "new_rental") {
      if (!rental_plan_id) {
        return NextResponse.json({ errors: ["レンタルプランを選択してください。"] }, { status: 400 });
      }
      const { data: plan } = await supabase
        .from("rental_plans")
        .select("id, name, is_active")
        .eq("id", rental_plan_id)
        .maybeSingle();
      if (!plan || !plan.is_active) {
        return NextResponse.json({ errors: ["選択されたレンタルプランは利用できません。"] }, { status: 400 });
      }
      requestedPlanId = plan.id;
      // 「レンタルプラン: <名称>」を先頭注入(FMT解析・kintoneマッピングは既存のまま流れる)
      effectiveRawText = `レンタルプラン: ${plan.name}\n${raw_text}`;
    } else {
      // すでに借りている: この時点ではプラン未確定 → 必須チェックを緩和
      effectiveConfig.required_labels = (parserConfig.required_labels ?? []).filter(
        (l) => l !== "レンタルプラン"
      );
    }
  }

  // FMT形式チェック + パース
  if(isTezukuru&&body.structured===true){try{const dates=eventShippingDates(body.event_start,body.event_end);effectiveRawText=rewriteInventoryFmt(effectiveRawText,{'配送日付':dates.delivery,'集荷日付':dates.pickup});}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'イベント実施日を確認してください']},{status:400});}}
  if(formType.kintone_app_id===10&&body.structured===true){try{effectiveRawText=applyUsageShippingDates(effectiveRawText,effectiveConfig);}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'利用期間を確認してください']},{status:400});}}
  // Validate the original event span before the dispatch dates are removed.
  let shippingChoice: ReturnType<typeof shippingChoiceData> | undefined;
  if (body.shipping_requirements !== undefined) {
    if (body.structured !== true || ![10,49].includes(Number(formType.kintone_app_id)) ||
        !await canChooseApplicationShipping({formTypeId:form_type_id})) {
      return NextResponse.json({errors:["手配を変更するには、この事業の管理者としてログインしてください。"]},{status:403});
    }
    try {
      shippingChoice=shippingChoiceData(readShippingRequirements(body.shipping_requirements));
    } catch {
      return NextResponse.json({errors:["配送・集荷の要否を確認してください。"]},{status:400});
    }
    const omitted=new Set<string>(confirmationShippingLabels(shippingChoice));
    effectiveConfig.required_labels=(effectiveConfig.required_labels??[]).filter(label=>!omitted.has(label));
  }
  const result = parseFmt(effectiveRawText, effectiveConfig);
  if (!result.ok) {
    return NextResponse.json({ errors: result.errors }, { status: 400 });
  }
  for(const key of Object.keys(result.data))if(key.startsWith('_monthly_')||key.startsWith('_inventory_'))delete result.data[key];

  // 商品・数量のサーバー側検証(クライアントと同一ルール)。
  // ・商品と数量はセット(片方だけはエラー)
  // ・数量は整数のみ、最小数量(system_settings.minimum_order_quantity)以上
  const minQty = await getMinimumOrderQuantity(supabase);
  const productErrors: string[] = [];
  for (let i = 1; i <= MAX_PRODUCTS; i++) {
    const name = (result.data[contentLabel(i)] ?? "").trim();
    const qtyRaw = (result.data[quantityLabel(i)] ?? "").trim();
    if (!name && !qtyRaw) continue;
    if (name && !qtyRaw) {
      productErrors.push(`商品${i}の数量を入力してください。`);
      continue;
    }
    if (!name && qtyRaw) {
      productErrors.push(`商品${i}が未選択です(数量のみ入力されています)。`);
      continue;
    }
    if (!/^\d+$/.test(qtyRaw)) {
      productErrors.push(`商品${i}の数量は整数で入力してください。`);
      continue;
    }
    if (Number.parseInt(qtyRaw, 10) < minQty) {
      productErrors.push(`商品${i}の数量は${minQty}以上で入力してください。`);
    }
  }
  if (productErrors.length > 0) {
    return NextResponse.json({ errors: productErrors }, { status: 400 });
  }

  // スロット固有の選択肢制約(App49: シールは①のみ・粘土12色は④に無い 等)をサーバー側でも検証。
  // 画面①〜⑩は位置を保持して登録するため、スロットに存在しない商品は拒否する。
  const { data: slotItems } = await supabase
    .from("item_name_master")
    .select("name, excluded_slots").is("inventory_role",null)
    .eq("category", "tezukuru")
    .eq("is_active", true);
  const excludedBy = new Map<string, number[]>(
    (slotItems ?? []).map((r) => [
      r.name as string,
      Array.isArray(r.excluded_slots) ? (r.excluded_slots as number[]) : [],
    ])
  );
  const slotErrors: string[] = [];
  for (let i = 1; i <= MAX_PRODUCTS; i++) {
    const name = (result.data[contentLabel(i)] ?? "").trim();
    if (!name) continue;
    const ex = excludedBy.get(name);
    if (ex && ex.includes(i)) {
      slotErrors.push(`商品${i}に「${name}」は選択できません(このスロットでは取り扱いがありません)。`);
    }
  }
  if (slotErrors.length > 0) {
    return NextResponse.json({ errors: slotErrors }, { status: 400 });
  }

  if(isTezukuru&&body.rental_items!==undefined){const kits=await supabase.from('item_name_master').select('id,name,is_active').eq('category','tezukuru').eq('inventory_role','rental_kit').eq('is_active',true);if(kits.error)return NextResponse.json({errors:['レンタル品マスタを確認できません']},{status:503});try{const meta=rentalMetadata(validateRentalItems(body.rental_items,kits.data??[],false));await assertKitProducts(supabase,result.data,meta._inventory_rental_items.map(l=>l.item_id));if(meta._inventory_kit_names.length){const delivery=result.data['配送日付'],pickup=result.data['集荷日付'];if(!validDate(delivery)||!validDate(pickup)||addDays(delivery,1)>addDays(pickup,-1))throw Error('納品日と集荷日の間に利用日が1日以上ある日程を指定してください');Object.assign(result.data,{_inventory_usage_start:addDays(delivery,1),_inventory_usage_end:addDays(pickup,-1)});}Object.assign(result.data,meta);effectiveRawText=rewriteInventoryFmt(effectiveRawText,{'レンタル品一覧':meta['レンタル品一覧']});}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'レンタル品を確認してください']},{status:400});}}

  if (shippingChoice) {
    if (isTezukuru) Object.assign(result.data,{_inventory_usage_start:body.event_start,_inventory_usage_end:body.event_end});
    const omitted=confirmationShippingLabels(shippingChoice);
    for (const key of omitted) delete result.data[key];
    effectiveRawText=rewriteInventoryFmt(effectiveRawText,Object.fromEntries(omitted.map(key=>[key,""])));
    Object.assign(result.data,shippingChoice);
  }
  if(body.billing_parts!==undefined){try{const p=result.data as Record<string,any>;Object.assign(p,billingPreferenceData([]));if(!Array.isArray(body.billing_parts))throw Error('請求の分割を確認してください');if(body.billing_parts.length){const start=p._inventory_usage_start||p['利用開始日']||(validDate(p['配送日付'])?addDays(p['配送日付'],1):'');const end=p._inventory_usage_end||p['利用最終日']||(validDate(p['集荷日付'])?addDays(p['集荷日付'],-1):'');Object.assign(p,billingPreferenceData(validateBillingPreference(body.billing_parts,start,end)));}}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'請求の分割を確認してください']},{status:400});}}
  const { data: request, error: insertError } = await supabase
    .from("requests")
    .insert({
      form_type_id: formType.id,
      form_type_version: formType.version,
      raw_text: effectiveRawText,
      parsed_data: {...result.data,_inventory_applicant_cc:emailRecipients.ok?emailRecipients.cc:""},
      status: "pending",
      applicant_name,
      applicant_phone,
      applicant_email,
      company_staff_name_input: company_staff_name,
      is_structured: body.structured === true,
      sns_promotion_requested: snsPromotionRequested,
      rental_status: usesRentalPlan ? rental_status : null,
      requested_rental_plan_id: requestedPlanId,
      customer_requests: customer_requests.trim() || null,
    })
    .select("id, created_at")
    .single();

  if (insertError || !request) {
    console.error("[api/requests] insert failed:", insertError?.message);
    return NextResponse.json(
      { errors: ["保存に失敗しました。時間をおいて再度お試しください。"] },
      { status: 500 }
    );
  }

  await supabase.from("request_histories").insert({
    request_id: request.id,
    action: "submitted",
    actor: "surely",
  });

  // 管理者/担当者への新規申請通知(事業別Push + 管理者メール + 担当者メール)。
  // 失敗しても申請保存は成功のまま(notifyNewRequest 内で try/catch 済み)。
  // イベントブース名のラベルは事業で異なる(てずくーる=「イベントブース名」/ オールマイト=「イベントブース」)
  const boothName = result.data["イベントブース名"] ?? result.data["イベントブース"] ?? "";
  const baseUrl = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const staffReviewPending=await ensureStaffReview(request.id,true).catch(()=>true);
  await notifyNewRequest({
    staffReviewPending,requestId:request.id,
    formTypeId: formType.id,
    formTypeName: formType.name,
    applicantName: applicant_name,
    agencyName: result.data["取次店名"] ?? "",
    boothName,
    deliveryDate: result.data["配送日付"] ?? "",
    pickupDate: result.data["集荷日付"] ?? "",
    submittedAt: request.created_at,
    adminUrl: `${baseUrl}/admin/requests/${request.id}`,
    staffNameInput: company_staff_name,
  });

  // 申請完了メール(入力者宛)。送信失敗でも申請は成功のまま
  const mailResult = await sendApplicationMail(
    supabase,
    request.id,
    {
      applicant_name,
      applicant_email,
      management_no: null, // 管理番号は承認時に採番
      formTypeName: formType.name,
      boothName,
      agencyName: result.data["取次店名"] ?? "",
      parsedData: {...result.data,_inventory_applicant_cc:emailRecipients.ok?emailRecipients.cc:""},
      staffName: company_staff_name || null, // 申請時点は申請入力(確定は承認時)
      customerRequests: customer_requests.trim() || null,
      kintoneAppId: formType.kintone_app_id as number, // 事業別メール判定
    },
    request.created_at
  );
  const mail = mailResult.sent ? "sent" : "skipped" in mailResult ? "pending" : "failed";

  return NextResponse.json({ ok: true, rid: request.id, mail }, { status: 201 });
}

export const POST=withInventorySheetPush(POSTHandler);
