import {BILLING_PREFERENCE,validateBillingPreference,billingPreferenceData} from '@/lib/billing-preference';
import {editRegisteredRequest} from './edit-registered';
import {reviewAccess,sendStaffReviewMail,ensureStaffReview} from '@/lib/staff-review/server';
import {approvalFees,savedApprovalFees} from '@/lib/approval-fees';
import {eventShippingDates,reviewedEventPeriod} from '@/lib/tezukuru-application';
import {assertKitProducts} from '@/lib/tezukuru-application-server';
import{parseApplicantRecipients}from'@/lib/email-recipients';
import{confirmationShippingLabels,SHIPPING_DETAIL_LABELS}from'@/lib/inventory/confirmation-shipping';
import{refreshTransportAddresses}from'@/lib/inventory/shipping-record';
import{validateRentalItems,rentalMetadata}from'@/lib/inventory/rental-items';
import{rewriteInventoryFmt}from'@/lib/inventory/request-change';
import{addDays,validDate}from'@/lib/inventory/gantt';
import {withInventorySheetPush} from "@/lib/inventory/sheet-push";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAdmin, isActiveAdmin } from "@/lib/admin-users";
import { parseFmt } from "@/lib/parser/fmt-parser";
import { getMinimumOrderQuantity } from "@/lib/system-settings";
import { contentLabel, quantityLabel, MAX_PRODUCTS } from "@/lib/tezukuru-fmt";
import type { ParserConfig } from "@/types/request";

/**
 * 管理者による申請内容の編集。登録済みApp10/49は在庫・kintone同期ジョブを使う。
 *
 * 【安全対策】
 * ・サーバー側で「利用中の管理者」かつ「担当事業(form_type_id)を持つ」ことを検証。
 * ・担当者確認リンクは承認前のみ。登録済みの編集は担当事業の管理者に限定する。
 * ・保存は UPDATE ... where id=? and status='pending' の件数で楽観ロック(承認との競合を防止)。
 * ・raw_text と parsed_data を再生成して同時更新(古い parsed_data / FMT を残さない)。
 * ・変更差分(項目・変更前・変更後)を request_histories(action='edited')に記録。
 * ・申請者の元の入力は履歴(before)に残る。メール再送はしない(ここでは送信処理を呼ばない)。
 * ・手配種別・時刻(allmight_*)はこのAPIでは変更しない(既存の手配種別管理機能を維持)。
 */

const MAX_BODY_LENGTH = 40000;
const MAX_NAME = 100;
const MAX_PHONE = 30;
const MAX_CUSTOMER_REQUESTS = 2000;

export async function editPendingRequest(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
  reviewToken?:string
) {
  const { id } = await params;
  const supabase = await createClient();
  const review=reviewToken?await reviewAccess(reviewToken):null;
  if(reviewToken&&(!review||review.request.id!==id))return NextResponse.json({errors:["確認リンクが無効です"]},{status:403});
  const me = review?null:await getCurrentAdmin(supabase);
  if (!review&&!isActiveAdmin(me)) {
    return NextResponse.json({ errors: ["権限がありません"] }, { status: 403 });
  }

  let body: {
    delivery_fee?:unknown;rental_fee?:unknown;
    billing_parts?:unknown;
    raw_text?: string;
    rental_items?:unknown;
    separate_shipping_dates?:boolean;
    event_start?:unknown;
    event_end?:unknown;
    structured?: boolean;
    applicant_name?: string;
    skip_applicant_contact?: boolean;
    applicant_phone?: string;
    applicant_email?: string;
    applicant_cc?: string;
    company_staff_name?: string;
    rental_status?: string | null;
    rental_plan_id?: string | null;
    customer_requests?: string | null;
    sns_promotion_requested?: boolean | null;
    /** 編集開始時に読み込んだ updated_at(楽観ロック用トークン) */
    expected_updated_at?: string | null;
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

  const expectedUpdatedAt =
    typeof body.expected_updated_at === "string" ? body.expected_updated_at : null;
  if (!expectedUpdatedAt) {
    return NextResponse.json(
      { errors: ["編集トークンが不正です。画面を再読み込みしてください。"] },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: request } = await admin
    .from("requests")
    .select(
      "*, form_types(name, kintone_app_id, parser_config,field_mapping)"
    )
    .eq("id", id)
    .maybeSingle();
  if (!request) {
    return NextResponse.json({ errors: ["申請が見つかりません。"] }, { status: 404 });
  }

  // 削除済み(ゴミ箱)は編集不可
  if (request.deleted_at) {
    return NextResponse.json(
      { errors: ["この申請は削除済みです。復元してから編集してください。"] },
      { status: 409 }
    );
  }

  // 未承認(pending)かつ kintone未登録のみ編集可(API側で必ず確認)
  const registeredEdit=!review&&request.status==='registered'&&!!request.kintone_record_id&&[10,49].includes((request.form_types as any)?.kintone_app_id);
  if (!registeredEdit&&(request.status !== "pending" || request.kintone_record_id)) {
    return NextResponse.json(
      { errors: ["この申請は承認・登録済みのため編集できません。"] },
      { status: 409 }
    );
  }

  if(!review){
  // 担当事業(この申請の form_type_id)を持つ管理者のみ編集可
  const { data: biz } = await admin
    .from("admin_business_access")
    .select("form_type_id")
    .eq("admin_user_id", me!.id)
    .eq("form_type_id", request.form_type_id as string)
    .maybeSingle();
  if (!biz) {
    return NextResponse.json(
      { errors: ["この事業の担当管理者のみ編集できます。"] },
      { status: 403 }
    );
  }

  }
  const formType = request.form_types as unknown as {
    name: string;
    kintone_app_id: number;
    parser_config: ParserConfig | null;
  } | null;
  const isTezukuru = formType?.kintone_app_id === 49;

  const copy=await admin.from('inventory_copy_requests').select('id').eq('id',id).maybeSingle();
  if(copy.error)return NextResponse.json({errors:['コピー申請の状態を確認できません']},{status:503});

  // ---- 入力検証(/api/requests と同じルール) ----
  const errors: string[] = [];
  const raw_text = typeof body.raw_text === "string" ? body.raw_text : "";
  const applicant_name = (body.applicant_name ?? "").toString().trim();
  const omitApplicantContact = (!!copy.data || request.parsed_data?._inventory_skip_applicant_contact === true) && body.skip_applicant_contact === true;
  const applicant_phone = omitApplicantContact ? "" : (body.applicant_phone ?? "").toString().trim();
  const emailRecipients=parseApplicantRecipients((body.applicant_email??" ").toString(),body.applicant_cc);
  const applicant_email=omitApplicantContact?"":emailRecipients.ok?emailRecipients.value:(body.applicant_email??"").toString().trim();
  const company_staff_name = (body.company_staff_name ?? "").toString().trim();
  const rental_status = body.rental_status ?? null;
  const rental_plan_id = body.rental_plan_id ?? null;
  const customer_requests = (body.customer_requests ?? "").toString();

  if (!raw_text.trim()) errors.push("申請内容を入力してください。");
  if (!applicant_name) errors.push("入力者氏名を入力してください。");
  else if (applicant_name.length > MAX_NAME) errors.push("氏名が長すぎます。");
  if (!omitApplicantContact && !applicant_phone) errors.push("入力者電話番号を入力してください。");
  else if (applicant_phone.length > MAX_PHONE) errors.push("電話番号が長すぎます。");
  if(!omitApplicantContact && !emailRecipients.ok)errors.push(emailRecipients.error);
  if (!company_staff_name) errors.push("弊社担当者氏名を入力してください。");
  else if (company_staff_name.length > MAX_NAME) errors.push("弊社担当者氏名が長すぎます。");
  if (customer_requests.length > MAX_CUSTOMER_REQUESTS) errors.push("要望・連絡事項が長すぎます。");

  const snsPromotionRequested =
    typeof body.sns_promotion_requested === "boolean" ? body.sns_promotion_requested : null;
  if (isTezukuru && snsPromotionRequested === null) {
    errors.push("SNSでの宣伝について、希望する/希望しないを選択してください。");
  }
  if (errors.length > 0) {
    return NextResponse.json({ errors }, { status: 400 });
  }

  // ---- レンタルプラン(てずくーる)処理 + FMT再生成 ----
  const parserConfig = (formType?.parser_config ?? {}) as ParserConfig;
  const usesRentalPlan = (parserConfig.select_fields ?? []).some(
    (sf) => sf.label === "レンタルプラン"
  );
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
      const { data: plan } = await admin
        .from("rental_plans")
        .select("id, name, is_active")
        .eq("id", rental_plan_id)
        .maybeSingle();
      if (!plan || !plan.is_active) {
        return NextResponse.json({ errors: ["選択されたレンタルプランは利用できません。"] }, { status: 400 });
      }
      requestedPlanId = plan.id;
      effectiveRawText = `レンタルプラン: ${plan.name}\n${raw_text}`;
    } else {
      effectiveConfig.required_labels = (parserConfig.required_labels ?? []).filter(
        (l) => l !== "レンタルプラン"
      );
    }
  }

  const omittedShipping=[...SHIPPING_DETAIL_LABELS,...confirmationShippingLabels({...request.parsed_data,...(copy.data?{_inventory_copy:true}:{})})];
  effectiveConfig.required_labels=(effectiveConfig.required_labels??[]).filter(label=>!omittedShipping.includes(label as any));
  if(isTezukuru&&body.separate_shipping_dates!==true&&!copy.data&&(body.event_start!==undefined||body.event_end!==undefined)){try{const dates=eventShippingDates(body.event_start,body.event_end);effectiveRawText=rewriteInventoryFmt(effectiveRawText,{'配送日付':dates.delivery,'集荷日付':dates.pickup});}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'イベント実施日を確認してください']},{status:400});}}
  const result = parseFmt(effectiveRawText, effectiveConfig);
  if (!result.ok) {
    return NextResponse.json({ errors: result.errors }, { status: 400 });
  }

  for(const key of Object.keys(result.data))if(key.startsWith('_monthly_'))delete result.data[key];
  // 商品・数量のサーバー側検証(てずくーると同一ルール)。allmight はこれらのラベルが無く素通り。
  const minQty = await getMinimumOrderQuantity(admin);
  const productErrors: string[] = [];
  for (let i = 1; i <= MAX_PRODUCTS; i++) {
    const name = (result.data[contentLabel(i)] ?? "").trim();
    const qtyRaw = (result.data[quantityLabel(i)] ?? "").trim();
    if (!name && !qtyRaw) continue;
    if (name && !qtyRaw) { productErrors.push(`商品${i}の数量を入力してください。`); continue; }
    if (!name && qtyRaw) { productErrors.push(`商品${i}が未選択です(数量のみ入力されています)。`); continue; }
    if (!/^\d+$/.test(qtyRaw)) { productErrors.push(`商品${i}の数量は整数で入力してください。`); continue; }
    if (Number.parseInt(qtyRaw, 10) < minQty) productErrors.push(`商品${i}の数量は${minQty}以上で入力してください。`);
  }
  if (productErrors.length > 0) {
    return NextResponse.json({ errors: productErrors }, { status: 400 });
  }

  // スロット固有制約(てずくーる)
  const { data: slotItems } = await admin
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

  let reviewedPeriod:ReturnType<typeof reviewedEventPeriod>|undefined;
  if(isTezukuru&&body.separate_shipping_dates===true){
    try {
      reviewedPeriod=reviewedEventPeriod(body.event_start,body.event_end,result.data["配送日付"],result.data["集荷日付"]);
      Object.assign(result.data,reviewedPeriod);
    }catch(e){
      return NextResponse.json({errors:[e instanceof Error?e.message:"利用期間・配送日を確認してください"]},{status:400});
    }
  }
  if(body.billing_parts!==undefined){try{const p=result.data as Record<string,any>;Object.assign(p,billingPreferenceData([]));if(!Array.isArray(body.billing_parts))throw Error('請求の分割を確認してください');if(body.billing_parts.length){const start=p._inventory_usage_start||p['利用開始日']||(validDate(p['配送日付'])?addDays(p['配送日付'],1):'');const end=p._inventory_usage_end||p['利用最終日']||(validDate(p['集荷日付'])?addDays(p['集荷日付'],-1):'');Object.assign(p,billingPreferenceData(validateBillingPreference(body.billing_parts,start,end)));}}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'請求の分割を確認してください']},{status:400});}}
  if(body.billing_parts===undefined)Object.assign(result.data,{_billing_request:request.parsed_data?._billing_request??'',[BILLING_PREFERENCE]:request.parsed_data?.[BILLING_PREFERENCE]??''});
  const before = request.parsed_data ?? {};
  const internal = Object.fromEntries(
    Object.entries(before).filter(([key]) => key.startsWith("_inventory_") || key.startsWith("_monthly_"))
  );
  // Only the administrator's explicit amount changes can override agreed fees.
  // The shared review link can edit the request text, never approval-only prices.
  try {
    const saved = {
      ...savedApprovalFees(before),
      ...(registeredEdit ? savedApprovalFees(request.approved_contents ?? {}) : {}),
    };
    const fees = approvalFees(saved, review ? {} : body);
    Reflect.deleteProperty(result.data, "_approved_delivery_fee");
    Reflect.deleteProperty(result.data, "_internal_rental_fee");
    Object.assign(result.data, internal, fees, { _inventory_optional_shipping_details: true });
  } catch (e) {
    return NextResponse.json({ errors: [e instanceof Error ? e.message : "費用を確認してください"] }, { status: 400 });
  }
  if(isTezukuru){if(body.rental_items!==undefined){const kits=await admin.from('item_name_master').select('id,name,is_active').eq('category','tezukuru').eq('inventory_role','rental_kit').eq('is_active',true);if(kits.error)return NextResponse.json({errors:['レンタル品マスタを確認できません']},{status:503});try{const meta=rentalMetadata(validateRentalItems(body.rental_items,kits.data??[],false));await assertKitProducts(admin,result.data,meta._inventory_rental_items.map(l=>l.item_id));Object.assign(result.data,meta);effectiveRawText=rewriteInventoryFmt(effectiveRawText,{'レンタル品一覧':meta['レンタル品一覧']});}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'レンタル品を確認してください']},{status:400});}}for(const [date,key,offset]of[['配送日付','_inventory_usage_start',1],['集荷日付','_inventory_usage_end',-1]]as const)if((result.data[date]!==before[date]||!validDate((result.data as any)[key]))&&validDate(result.data[date]))Object.assign(result.data,{[key]:addDays(result.data[date],offset)});}

  if (reviewedPeriod)Object.assign(result.data,reviewedPeriod);
  const transport=refreshTransportAddresses(before,result.data);if(transport)Object.assign(result.data,{_inventory_transport:transport});
  if (body.applicant_cc !== undefined && emailRecipients.ok && !omitApplicantContact)
    Object.assign(result.data,{_inventory_applicant_cc:emailRecipients.cc});
  const newParsed = result.data;

  // ---- 保存(原子的: 申請更新 + 編集履歴を RPC で1トランザクション実行) ----
  // ・UPDATE と request_histories INSERT のどちらかが失敗すれば両方ロールバック(履歴保存を保証)。
  // ・RPC 内で updated_at(楽観ロック)と status/kintone を検証し、競合は 'conflict' を返す。
  // ・変更差分(before/after)は RPC 内でロックした更新前の実データから生成する
  //   (API提供の before を信用しない)。ここでは編集者 email のみ渡す。
  const editArgs = {
    p_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_raw_text: effectiveRawText,
    p_parsed_data: newParsed,
    p_applicant_name: applicant_name,
    p_applicant_phone: applicant_phone,
    p_applicant_email: applicant_email,
    p_company_staff_name_input: company_staff_name,
    p_customer_requests: customer_requests.trim() || null,
    p_is_structured: body.structured === true ? true : request.is_structured === true,
    p_set_sns: isTezukuru,
    p_sns_promotion_requested: snsPromotionRequested,
    p_set_rental: usesRentalPlan,
    p_rental_status: usesRentalPlan ? rental_status : null,
    p_requested_rental_plan_id: usesRentalPlan ? requestedPlanId : null,
    p_actor: review?`staff-review:${review.role}`:me!.auth_user_id ?? "system",
    p_editor: review?review.review.reviewer_email:me!.email ?? null,
  };
  if(registeredEdit){try{const result=await editRegisteredRequest(admin,request,editArgs,body);return NextResponse.json(result,{status:result.ok?200:409});}catch(e){return NextResponse.json({errors:[e instanceof Error?e.message:'保存できませんでした']},{status:409});}}
  const {p_actor,p_editor,...reviewArgs}=editArgs;
  const {data:rpc,error:rpcErr}=review?await admin.rpc('edit_staff_review_request',{...reviewArgs,p_hash:review.hash,p_revision:review.request.staff_review_revision}):await admin.rpc('edit_request_atomic',editArgs);

  if (rpcErr) {
    return NextResponse.json(
      { errors: [`保存に失敗しました: ${rpcErr.message}`] },
      { status: 500 }
    );
  }
  const res = (rpc ?? {}) as { ok?: boolean; code?: string };
  if (!res.ok) {
    if (res.code === "not_found") {
      return NextResponse.json({ errors: ["申請が見つかりません。"] }, { status: 404 });
    }
    if (res.code === "not_editable") {
      return NextResponse.json(
        { errors: ["この申請は承認・登録済みのため編集できません。"] },
        { status: 409 }
      );
    }
    // conflict(編集開始後に他の管理者が保存/承認した)
    return NextResponse.json(
      {
        errors: [
          "他の管理者がこの申請を更新したため保存できませんでした。画面を再読み込みして最新内容を確認してください。",
        ],
      },
      { status: 409 }
    );
  }

  try{if(!review)await ensureStaffReview(id,true);else if(review.role==='requester')await sendStaffReviewMail(id);}catch{console.error('[staff-review] 再確認メールは管理画面から再送してください');}
  const okRes = (rpc ?? {}) as { changed?: number };
  return NextResponse.json({ ok: true, changed: okRes.changed ?? 0 });
}


