import {approvalShippingDates,shipmentCorrectionLabels} from '@/lib/inventory/approval-shipping-dates';
import {resolveAdminStaff} from '@/lib/inventory/admin-staff';
import {ensureStaffReview} from '@/lib/staff-review/server';
import{approvalCorrections,correctionsSignature,selectedApprovalCorrections}from'@/lib/mail/approval-corrections';
import {approvedCompanyName} from '@/lib/company-portal/company-name';
import {approvalFees} from '@/lib/approval-fees';
import{applyCopyShipping}from'@/lib/inventory/copy-shipping';
import{requestShipping}from'@/lib/inventory/request-shipping';
import {activeTransport,parseActiveTransport,readShippingRequirements} from '@/lib/inventory/shipment-requirements';
import {withInventorySheetPush} from "@/lib/inventory/sheet-push";
import {tezukuruKitNames} from '@/lib/inventory/business';
import {matchCapacityItem} from '@/lib/inventory/availability';
import {savedRentalItems} from '@/lib/inventory/rental-items';
import { after, NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { registerRequestToKintone } from "@/lib/kintone/register-request";
import { getVersionedConfig, isKintoneReady } from "@/lib/form-types";
import type { FieldMapping } from "@/lib/kintone/mapper";
import type { ParserConfig } from "@/types/request";

export const maxDuration=60;

/**
 * 承認: status=approved → kintone登録 → registered / register_failed。
 * レンタルプランを使う種別(てずくーる)は承認前にプラン確定が必須:
 *   ・body.rental_plan_id があればそれを approved_rental_plan_id に採用
 *   ・無ければ既存の approved/requested を採用。どちらも無ければ 409(承認不可)
 * middleware は /api を保護しないため、ここで認証チェックする。
 */
async function POSTHandler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
  }

  let body: {
    correction_keys?:unknown;corrections_signature?:unknown;
    company_name?:unknown;
    transport?:unknown;shipping_dates?:unknown;
    delivery_fee?:unknown;
    rental_fee?:unknown;
    rental_plan_id?: string | null;
    /** 承認画面で確定したコンテンツ正式名称 { "コンテンツ1": "..." } */
    contents?: Record<string, string> | null;
    /** 承認画面で確定した弊社担当者の正式名称 */
    staff_name?: string | null;
    staff_mode?: "master" | "external";
    /** 料金区分(てずくーるのみ): 'paid'|'free' */
    billing_type?: string | null;
    /** DSP様共有事項(倉庫への引き継ぎ)。任意。改行保持。空欄も可 */
    dsp_handover_note?: string | null;
    dsp_handover_before?: string;
  } = {};
  try {
    body = await req.json();
  } catch {
    /* body なしも許容 */
  }

  const { data: request, error: requestError } = await supabase
    .from("requests")
    .select(
      "id, status, deleted_at, inventory_parent_request_id, applicant_name,applicant_phone,applicant_email,customer_requests,form_type_id, form_type_version, parsed_data, requested_rental_plan_id, approved_rental_plan_id, company_staff_name_input, allmight_delivery_arrangement, allmight_pickup_arrangement, allmight_delivery_time, allmight_pickup_time, allmight_arrangement_updated_at, form_types(field_mapping, parser_config, kintone_app_id)"
    )
    .eq("id", id)
    .maybeSingle();

  if (requestError) return NextResponse.json({error:"申請情報を取得できませんでした。再度お試しください。"},{status:503});
  if (!request) {
    return NextResponse.json({ error: "申請が見つかりません" }, { status: 404 });
  }
  if(await ensureStaffReview(id))return NextResponse.json({error:'担当者の確認・承認が完了していません'},{status:409});
  // 削除済み(ゴミ箱)は承認不可
  if (request.deleted_at) {
    return NextResponse.json(
      { error: "この申請は削除済みです。復元してから承認してください。" },
      { status: 409 }
    );
  }
  if (request.status !== "pending") {
    return NextResponse.json(
      { error: `このステータス(${request.status})では承認できません` },
      { status: 409 }
    );
  }

  if (body.dsp_handover_note != null && (typeof body.dsp_handover_note !== "string" || body.dsp_handover_note.length > 2000 || body.dsp_handover_note.includes("\0"))) {
    return NextResponse.json({ error: "DSPへの共有事項は2,000文字以内で入力してください。" }, { status: 400 });
  }
  const formType = request.form_types as unknown as {
    field_mapping?: FieldMapping;
    parser_config?: ParserConfig;
    kintone_app_id?: number;
  } | null;

  // 事業判定は表示名ではなく kintone_app_id(49=てずくーる)で行う。
  // てずくーるのみ料金区分(有償/無償)を必須にする。オールマイトは対象外。
  const isTezukuru = formType?.kintone_app_id === 49;
  // pickup_cancelled is derived from completed extensions, never a requests column.
  const [copy,extension,correctionHistory,dspBefore]=await Promise.all([
    supabase.from('inventory_copy_requests').select('id,state').eq('id',id).maybeSingle(),
    supabase.from('inventory_extensions').select('parent_request_id').eq('parent_request_id',id).eq('state','complete').limit(1).maybeSingle(),
    supabase.from('request_histories').select('action,detail').eq('request_id',id).order('created_at',{ascending:true}).order('id',{ascending:true}),
    typeof body.dsp_handover_before === "string" && [10,49].includes(formType?.kintone_app_id??0)
      ? import("@/lib/supabase/admin").then(({createAdminClient})=>createAdminClient().from("dsp_request_messages").select("message").eq("request_id",id).single())
      : null,
  ]);
  if(dspBefore?.error)return NextResponse.json({error:"DSPへの共有事項を確認できませんでした。再度お試しください。"},{status:503});
  if(dspBefore && dspBefore.data?.message!==body.dsp_handover_before)return NextResponse.json({error:"DSPへの共有事項が更新されました。画面を開き直してご確認ください。"},{status:409});
  if(extension.error)return NextResponse.json({error:'延長の状態を確認できません'},{status:503});
  if(copy.error)return NextResponse.json({error:'コピー申請の状態を確認できません'},{status:503});
  let shippingData:Record<string,unknown>|undefined;
  let shippingCorrections:Record<string,string>={};
  if([10,49].includes(formType?.kintone_app_id??0)){
    try{
      const currentShipping:Record<string,unknown>={...approvalShippingDates(request.parsed_data??{},body.shipping_dates,formType!.kintone_app_id!,!!extension.data,request.inventory_parent_request_id)};
      const existing=requestShipping({...request,pickup_cancelled:!!extension.data,management_no:null,approved_staff_name:null},formType!.kintone_app_id!);
      const choice=readShippingRequirements(undefined,{
        deliveryRequired:currentShipping._inventory_delivery_required!==false&&existing?.dates.deliveryRequired!==false,
        pickupRequired:currentShipping._inventory_pickup_required!==false&&existing?.dates.pickupRequired!==false,
      });
      const transport=parseActiveTransport(body.transport,choice)??(existing?activeTransport(existing.transport,choice):undefined);
      if(transport)currentShipping._inventory_transport=transport;
      if (body.shipping_dates!==undefined && existing) shippingCorrections=shipmentCorrectionLabels(existing.dates,choice);
      shippingData=copy.data&&copy.data.state!=='cancelled'?applyCopyShipping(currentShipping,transport,currentShipping._inventory_delivery_required!==false,currentShipping._inventory_pickup_required!==false):currentShipping;
      const plan=requestShipping({...request,management_no:null,parsed_data:shippingData??null,approved_staff_name:null,approved_contents:body.contents??undefined},formType!.kintone_app_id!);
    }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'配送日数を確認してください'},{status:400});}
  }
  try{shippingData=approvalFees(shippingData??request.parsed_data??{},body);if([10,49].includes(formType?.kintone_app_id??0))shippingData=approvedCompanyName(shippingData,body.company_name);}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'費用を確認してください'},{status:400});}
  if(correctionHistory.error)return NextResponse.json({error:'訂正履歴を確認できませんでした。もう一度お試しください'},{status:503});
  const correctionData={...request.parsed_data,'担当者':request.company_staff_name_input??request.parsed_data?.['担当者']??'','氏名':request.applicant_name??'','電話番号':request.applicant_phone??'','メールアドレス':request.applicant_email??'','お客様からの要望':request.customer_requests??''};
  const correctionRows=approvalCorrections(correctionData,correctionHistory.data??[],{...shippingData,...body.contents,...shippingCorrections,...(body.delivery_fee!==undefined?{'配送費':body.delivery_fee}:{}),...(typeof body.staff_name==='string'&&body.staff_name?{'担当者':body.staff_name}:{})});
  // Internal hold promotion sends no applicant mail; there is no correction-mail selection to confirm.
  const internalSource=request.parsed_data?._inventory_skip_applicant_contact===true?await supabase.from('inventory_confirmation_sources').select('request_id').eq('request_id',id).limit(1).maybeSingle():null;
  if(internalSource?.error)return NextResponse.json({error:'社内本登録の保存元を確認できません'},{status:503});
  const internalConfirmation=!!internalSource?.data;
  if(!internalConfirmation&&(correctionRows.length||body.corrections_signature!==undefined)&&body.corrections_signature!==correctionsSignature(correctionRows))return NextResponse.json({error:'訂正内容が変わっています。画面を再読み込みし、メールに記載する項目を確認してください'},{status:409});
  let selectedCorrections;try{selectedCorrections=selectedApprovalCorrections(correctionRows,body.correction_keys??[]);}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'訂正箇所を確認してください'},{status:400});}
  if (isTezukuru) {
    const kits = await supabase.from('item_name_master').select('id,name,aliases,is_active').eq('category','tezukuru').eq('inventory_role','rental_kit');
    if (kits.error) return NextResponse.json({error:'レンタル品マスタを確認できません'},{status:503});
    const data = request.parsed_data ?? {};
    const choices = Array.isArray(data._inventory_rental_items)
      ? savedRentalItems(data,kits.data??[]).map(l=>kits.data?.find(i=>i.id===l.item_id))
      : tezukuruKitNames(data).map(n=>matchCapacityItem(n,kits.data??[]));
    if (choices.some(i=>!i||i.is_active===false)) return NextResponse.json({error:'削除済みのレンタル品が含まれています。申請のレンタル品を選び直すか、レンタル品マスタから復元してください'},{status:409});
  }
  if (isTezukuru) {
    const billingType = typeof body.billing_type === "string" ? body.billing_type : "";
    if (billingType !== "paid" && billingType !== "free") {
      return NextResponse.json({ error: "料金区分を選択してください" }, { status: 409 });
    }
    await supabase.from("requests").update({ billing_type: billingType }).eq("id", id);
  }

  // 設定駆動ガード: 申請時点version の field_mapping が空なら承認不可
  const versioned = await getVersionedConfig(
    supabase,
    request.form_type_id as string,
    request.form_type_version as number
  );
  if (!isKintoneReady(versioned?.field_mapping ?? formType?.field_mapping)) {
    return NextResponse.json(
      { error: "kintone登録は未設定です(この種別のマッピング確定後に承認できます)" },
      { status: 409 }
    );
  }

  // レンタルプラン確定(てずくーる)
  const usesRentalPlan = (formType?.parser_config?.select_fields ?? []).some(
    (sf) => sf.label === "レンタルプラン"
  );
  if (usesRentalPlan) {
    const desiredPlanId =
      (typeof body.rental_plan_id === "string" && body.rental_plan_id) ||
      (request.approved_rental_plan_id as string | null) ||
      (request.requested_rental_plan_id as string | null);

    // 旧申請(プランマスタ導入前)は parsed_data に既にレンタルプランを持つ → プラン確定は不要
    const legacyPlan = Boolean(
      (request.parsed_data as Record<string, string> | null)?.["レンタルプラン"]
    );

    if (desiredPlanId) {
      const { data: plan } = await supabase
        .from("rental_plans")
        .select("id, is_active")
        .eq("id", desiredPlanId)
        .maybeSingle();
      if (!plan || !plan.is_active) {
        return NextResponse.json(
          { error: "選択されたレンタルプランは利用できません" },
          { status: 400 }
        );
      }
      await supabase
        .from("requests")
        .update({ approved_rental_plan_id: plan.id })
        .eq("id", id);
    } else if (!legacyPlan) {
      return NextResponse.json(
        { error: "レンタルプランを選択してください(承認にはプランの確定が必要です)" },
        { status: 409 }
      );
    }
  }

  // コンテンツ確定(商品マスタの正式名称のみ許可)。申請原文は parsed_data に保持したまま
  if (body.contents && typeof body.contents === "object") {
    const entries = Object.entries(body.contents).filter(
      ([label, name]) => /^コンテンツ\d+$/.test(label) && typeof name === "string" && name.trim()
    );
    if (entries.length > 0) {
      const { data: masterRows } = await supabase
        .from("item_name_master")
        .select("name").is("inventory_role",null)
        .eq("is_active", true);
      const validNames = new Set((masterRows ?? []).map((r) => r.name as string));
      const invalid = entries.filter(([, name]) => !validNames.has(name));
      if (invalid.length > 0) {
        return NextResponse.json(
          {
            error: `商品マスタに存在しない(または無効な)コンテンツが指定されました: ${invalid
              .map(([l, n]) => `${l}=${n}`)
              .join(", ")}`,
          },
          { status: 400 }
        );
      }
      await supabase
        .from("requests")
        .update({ approved_contents: Object.fromEntries(entries) })
        .eq("id", id);
    }
  }

  // 弊社担当者の確定(担当者マスターに存在する有効な正式名称のみ許可)。
  // 申請に担当者入力がある場合は確定必須(申請原文は company_staff_name_input に保持)
  const staffInput = (request.company_staff_name_input as string | null)?.trim() ?? "";
  if (staffInput) {
    const staffName = (typeof body.staff_name === "string" ? body.staff_name : "").trim();
    if (!staffName) {
      return NextResponse.json(
        { error: "弊社担当者の正式名称を選択してください" },
        { status: 409 }
      );
    }
    if(body.staff_mode==="external"){try{resolveAdminStaff(body,[]);}catch(e){return NextResponse.json({error:e instanceof Error?e.message:"担当者名を確認してください"},{status:400});}}
    const { data: staff } = await supabase
      .from("staff_members")
      .select("name, is_active")
      .eq("name", staffName)
      .maybeSingle();
    if (body.staff_mode!=="external" && (!staff || !staff.is_active)) {
      return NextResponse.json(
        { error: "選択された担当者は担当者マスターに存在しないか、無効です" },
        { status: 400 }
      );
    }
    const staffSaved=await supabase
      .from("requests")
      .update({ approved_staff_name: body.staff_mode==="external" ? resolveAdminStaff(body,[]).name : staff!.name,approved_staff_external:body.staff_mode==="external" })
      .eq("id", id);
    if(staffSaved.error)return NextResponse.json({error:"担当者の確定内容を保存できませんでした"},{status:400});
  }

  // Omission preserves the draft. An explicit empty string clears an inherited handover.
  if(typeof body.dsp_handover_note === "string"){
    const result=await supabase.from("requests").update({dsp_handover_note:body.dsp_handover_note.trim()})
      .eq("id",id).eq("status","pending").select("id").maybeSingle();
    if(result.error||!result.data)return NextResponse.json({error:"DSPへの共有事項を保存できませんでした。承認は実行されていません。"},{status:409});
  }

  // Persist invoice boundaries before any kintone record can be issued.
  if([10,49].includes(formType?.kintone_app_id??0)){
    try{
      const {createAdminClient}=await import('@/lib/supabase/admin');
      const db=createAdminClient();
      const membership=await db.from('monthly_billing_members').select('request_id').eq('request_id',id).maybeSingle();
      if(membership.error)throw Error('月別登録の設定を確認できません');
      if(!membership.data){
        const {requestedMonthlyBills}=await import('@/lib/inventory/requested-monthly-billing');
        const rows=requestedMonthlyBills(shippingData??request.parsed_data??{});
        if(rows.length){
          const current=await db.from('requests').select('*,form_types(field_mapping,kintone_app_id)').eq('id',id).single();
          if(current.error||JSON.stringify(current.data.parsed_data)!==JSON.stringify(request.parsed_data))throw Error('申請内容が更新されています。画面を開き直してください');
          const {prepareMonthlyBilling}=await import('@/lib/inventory/monthly-billing-server');
          await prepareMonthlyBilling(db,{...current.data,parsed_data:shippingData??current.data.parsed_data},user.id,rows,crypto.randomUUID(),current.data.updated_at);
          const updated=await db.from('requests').select('parsed_data').eq('id',id).single();
          if(updated.error)throw Error('分割後の申請を確認できません');
          request.parsed_data=updated.data.parsed_data;shippingData=updated.data.parsed_data;
        }
      }
    }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'請求分割を保存できません'},{status:409});}
  }

  // 連携処理の所有トークン(解除は自処理のみ=他処理のロックを誤って解除しない)
  const processingToken = crypto.randomUUID();

  // 承認を記録(競合防止: pending かつ 未削除 のときだけ approved に遷移する。
  // 削除と承認が同時に起きても、削除が先に確定していればここで 0 件更新となり、
  // kintone 登録へ進まない=削除済みの申請が登録されることを防ぐ)。
  const { data: approvedRow, error: updateError } = await supabase
    .from("requests")
    .update({
      ...(shippingData?{parsed_data:shippingData}:{}),
      approval_email_corrections:selectedCorrections,
      status: "approved",
      approved_by: user.id,
      approved_at: new Date().toISOString(),
      processing_at: new Date().toISOString(), // 連携中=削除不可の目印(登録完了/失敗で自処理が解除)
      processing_token: processingToken, // 自処理の所有トークン(他処理が誤解除しないため)
    })
    .eq("id", id)
    .eq("status", "pending")
    .filter("parsed_data",request.parsed_data===null?"is":"eq",request.parsed_data===null?"null":JSON.stringify(request.parsed_data))
    .is("deleted_at", null)
    .is("processing_at", null) // 既に処理中なら承認しない(二重処理防止)
    .select("id")
    .maybeSingle();

  if (updateError) {
    return NextResponse.json(
      { error: `承認の記録に失敗しました: ${updateError.message}` },
      { status: 500 }
    );
  }
  if (!approvedRow) {
    // pending でない or 削除済みに変化 → 承認を中止(kintone登録へ進まない)
    return NextResponse.json(
      { error: "承認できませんでした。申請の状態が変わっています(削除済み/承認済みの可能性)。画面を更新してください。" },
      { status: 409 }
    );
  }

  await supabase.from("request_histories").insert({
    request_id: id,
    action: "approved",
    actor: user.id,
    detail:{email_corrections:selectedCorrections,...(body.shipping_dates!==undefined?{shipping_dates_before:{delivery:request.parsed_data?.['配送日付']??'',pickup:request.parsed_data?.['集荷日付']??''},shipping_dates_after:{delivery:shippingData?.['配送日付']??'',pickup:shippingData?.['集荷日付']??''}}:{}),...(isTezukuru?{billing_type:body.billing_type}:{}),...(body.company_name!==undefined?{company_name_before:request.parsed_data?.['企業名']??request.parsed_data?.['取次店名']??'',company_name_after:shippingData?.['企業名']??''}:{})},
  });

  // kintone登録(共通処理。成功時に承認完了メールも送信される)
  const result = await registerRequestToKintone(supabase, id, user.id, {deferNotifications:after});

  // 連携処理の終了(成功/失敗問わず)で processing_at を解除。自処理のトークン一致時のみ解除する
  // (他処理が設定したロックを誤解除しない)。
  await supabase
    .from("requests")
    .update({ processing_at: null, processing_token: null })
    .eq("id", id)
    .eq("processing_token", processingToken);

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 502 });
  }
  return NextResponse.json({ ok: true, recordId: result.recordId, inventoryWarning: result.inventoryWarning,monthlyBilling:result.monthlyBilling });
}

export const POST=withInventorySheetPush(POSTHandler);
