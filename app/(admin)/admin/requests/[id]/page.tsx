import {LocalRequestDetail} from "@/components/admin/local-request-detail";
import {localRequestKey} from "@/lib/rental-requests";
import {MonthlyBillingManager} from "@/components/admin/monthly-billing-manager";
import {InventoryNumberChanges} from '@/components/admin/inventory-number-changes';
import {StaffReviewPanel} from '@/components/admin/staff-review-panel';
import {reviewBlocksRegistration,type ReviewState} from '@/lib/staff-review/model';
import{transportFromRequest}from'@/lib/inventory/shipping-record';
import {applyApprovalFees} from '@/lib/approval-fees';
import{shippingAddressIssues}from'@/lib/inventory/shipping-policy';
import{confirmationMapping,applyConfirmationShipping}from'@/lib/inventory/confirmation-shipping';
import{requestShipping}from'@/lib/inventory/request-shipping';
import{loadInventoryModel}from'@/lib/inventory/model';
import{InventoryCopyPanel}from'@/components/admin/inventory-copy-panel';
import{InventorySyncStatus}from'@/components/admin/inventory-sync-status';
import Link from "next/link";
import {InventoryImportLinks} from "@/components/admin/inventory-import-links";
import { InventoryExtensionPanel } from "@/components/admin/inventory-extension-panel";
import { InventoryMatch } from "@/components/admin/inventory-match";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {RegisteredDspHandover} from "@/components/admin/dsp-handover";
import { getCurrentAdmin, isMaster, isActiveAdmin } from "@/lib/admin-users";
import { StatusBadge } from "@/components/admin/status-badge";
import { ApproveActions } from "@/components/admin/approve-actions";
import { ArrangementEditor } from "@/components/admin/arrangement-editor";
import { RestoreButton } from "@/components/admin/restore-button";
import { ClearProcessingButton } from "@/components/admin/clear-processing-button";
import { buildKintoneRecord, type FieldMapping } from "@/lib/kintone/mapper";
import { getVersionedConfig, isKintoneReady } from "@/lib/form-types";
import { suggestItemName, type ItemMasterEntry } from "@/lib/item-normalizer";
import { matchStaffName } from "@/lib/name-matcher";
import { formatPhoneNumber } from "@/lib/phone";
import { FMT_LABELS } from "@/lib/tezukuru-fmt";
import type { ApproveContentSlot } from "@/components/admin/approve-actions";
import {
  ACTION_LABELS,
  RENTAL_STATUS_LABELS,
  type HistoryAction,
  type RequestStatus,
  type RentalStatus,
  type ParserConfig,
  type RentalPlan,
} from "@/types/request";

export const dynamic = "force-dynamic";

type Detail = {
  staff_review_state:ReviewState;
  staff_review_revision:number;
  inventory_parent_request_id: string | null;
  id: string;
  raw_text: string;
  parsed_data: Record<string, string>;
  status: RequestStatus;
  reject_reason: string | null;
  kintone_record_id: string | null;
  management_no: string | null;
  form_type_id: string;
  form_type_version: number;
  created_at: string;
  applicant_name: string | null;
  applicant_phone: string | null;
  applicant_email: string | null;
  rental_status: RentalStatus | null;
  requested_rental_plan_id: string | null;
  approved_rental_plan_id: string | null;
  customer_requests: string | null;
  approved_contents: Record<string, string> | null;
  is_structured: boolean | null;
  sns_promotion_requested: boolean | null;
  billing_type: string | null;
  allmight_delivery_arrangement: string | null;
  allmight_pickup_arrangement: string | null;
  allmight_delivery_time: string | null;
  allmight_pickup_time: string | null;
  allmight_arrangement_sync_failed: boolean | null;
  deleted_at: string | null;
  deleted_by: string | null;
  processing_at: string | null;
  company_staff_name_input: string | null;
  approved_staff_name: string | null;
  application_email_sent_at: string | null;
  approval_email_sent_at: string | null;
  application_email_error: string | null;
  approval_email_error: string | null;
  form_types: {
    name: string;
    kintone_app_id: number;
    field_mapping: FieldMapping;
    parser_config: ParserConfig;
  } | null;
};

type History = {
  id: string;
  action: HistoryAction;
  actor: string;
  detail: Record<string, unknown> | null;
  created_at: string;
};

const HISTORY_DOT: Partial<Record<HistoryAction, string>> = {
  kintone_failed: "bg-red-500",
  notify_failed: "bg-red-400",
  rejected: "bg-gray-400",
  kintone_registered: "bg-green-500",
  numbered: "bg-green-500",
  shipping_synced: "bg-green-500",
  arrangement_synced: "bg-green-500",
  arrangement_sync_failed: "bg-red-500",
  arrangement_changed: "bg-blue-400",
  edited: "bg-purple-500",
  deleted: "bg-red-500",
  restored: "bg-green-500",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SectionCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="request-detail-section mt-6 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
      <h2 className="border-b border-gray-200 bg-gray-50 px-4 py-2.5 text-sm font-semibold text-gray-700">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default async function RequestDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (localRequestKey(id)) return <LocalRequestDetail requestKey={id}/>;
  const supabase = await createClient();

  const { data } = await supabase
    .from("requests")
    .select(
      "id, staff_review_state, staff_review_revision, inventory_parent_request_id, raw_text, parsed_data, status, reject_reason, kintone_record_id, management_no, form_type_id, form_type_version, created_at, applicant_name, applicant_phone, applicant_email, rental_status, requested_rental_plan_id, approved_rental_plan_id, customer_requests, approved_contents, is_structured, sns_promotion_requested, billing_type, allmight_delivery_arrangement, allmight_pickup_arrangement, allmight_delivery_time, allmight_pickup_time, allmight_arrangement_updated_at, allmight_arrangement_sync_failed, deleted_at, deleted_by, processing_at, company_staff_name_input, approved_staff_name, application_email_sent_at, approval_email_sent_at, application_email_error, approval_email_error, form_types(name, kintone_app_id, field_mapping, parser_config)"
    )
    .eq("id", id)
    .maybeSingle();

  if (!data) notFound();
  const request = data as unknown as Detail;
  const service = createAdminClient();
  const isShippingBusiness = [10,49].includes(request.form_types?.kintone_app_id ?? 0);
  const [reviewRow,extensionCheck,me,dspRow,historyResult] = await Promise.all([
    service.from('request_staff_reviews').select('reason,reviewer_mail_error,requester_mail_error').eq('request_id',id).maybeSingle(),
    supabase.from("inventory_extensions").select("id").or(`parent_request_id.eq.${id},child_request_id.eq.${id}`).limit(1),
    getCurrentAdmin(supabase),
    isShippingBusiness && !request.deleted_at ? service.from("dsp_request_messages").select("message").eq("request_id",id).maybeSingle() : null,
    supabase.from("request_histories").select("id, action, actor, detail, created_at").eq("request_id",id)
      .order("created_at",{ascending:true}).order("id",{ascending:true}),
  ]);
  const hasExtension = Boolean(extensionCheck.error || extensionCheck.data?.length || request.inventory_parent_request_id);
  const isAllmight = request.form_types?.kintone_app_id === 10;
  const membership = isActiveAdmin(me) ? await service.from("admin_user_businesses").select("form_type_id")
    .eq("admin_user_id",me.id).eq("form_type_id",request.form_type_id).maybeSingle() : null;
  const canManage = !!membership?.data;
  const canEditArrangement = isAllmight && canManage;
  const canShare = isShippingBusiness && isActiveAdmin(me) && (canManage || isMaster(me));

  // 削除状態と、この申請を操作(復元)できる管理者か(担当事業の利用中管理者)
  const isDeleted = !!request.deleted_at;
  // 処理中(連携中)。15分以上経過は「異常終了の疑い=要確認」(自動解除はしない)
  const isProcessing = !!request.processing_at;
  const processingStale =
    isProcessing &&
    Date.now() - new Date(request.processing_at as string).getTime() > 15 * 60 * 1000;
  const historiesData = historyResult.data;

  const histories = (historiesData ?? []) as History[];
  let rentalRows:{item_id:string;name:string;quantity:number;inactive?:boolean}[]=[];let rentalReadError=false;if(request.form_types?.kintone_app_id===49){try{const inventory=await loadInventoryModel(supabase,'','tezukuru');for(const r of inventory.allRecords.filter(r=>r.booking.kind==='request'&&r.booking.id===id)){const item=inventory.items.find(i=>i.id===r.itemId),line=rentalRows.find(l=>l.item_id===r.itemId);if(line)line.quantity++;else rentalRows.push({item_id:r.itemId,name:item?.name??'レンタル品',quantity:1,inactive:item?.is_active===false});}}catch{rentalReadError=true;}}
  const parsedEntries = Object.entries(request.parsed_data ?? {}).filter(([key])=>!key.startsWith('_inventory_')&&key!=='_billing_request');
  const shippingSynced = histories.some((h) => h.action === "shipping_synced");

  // 通知結果(共通通知サービスの結果。最新の notified/notify_failed 履歴から取得)
  const notifyHistory = [...histories]
    .reverse()
    .find((h) => h.action === "notified" || h.action === "notify_failed");
  const notifyResults = ((notifyHistory?.detail?.results ?? []) as {
    channel: string;
    ok: boolean;
    error?: string;
  }[]).filter((n) => typeof n?.channel === "string");

  // 登録失敗の最新エラー(赤色表示用)
  const lastFailure = [...histories]
    .reverse()
    .find((h) => h.action === "kintone_failed");
  const lastFailureMessage =
    typeof lastFailure?.detail?.error === "string" ? lastFailure.detail.error : null;

  // 「確認が必要な項目」(parser_config.confirm_labels): 未入力でも申請は通るが承認前に要確認
  const confirmLabelWarnings = (request.form_types?.parser_config?.confirm_labels ?? [])
    .filter((label) => !((request.parsed_data ?? {})[label] ?? "").trim())
    .map((label) => `${label}が未入力です。`);

  // レンタルプラン(てずくーる)関連
  const usesRentalPlan = (request.form_types?.parser_config?.select_fields ?? []).some(
    (sf) => sf.label === "レンタルプラン"
  );
  const { data: plansData } = usesRentalPlan
    ? await supabase
        .from("rental_plans")
        .select("id, name, description, sort_order, is_active")
        .order("sort_order", { ascending: true })
    : { data: [] };
  const allPlans = (plansData ?? []) as RentalPlan[];
  const activePlans = allPlans.filter((p) => p.is_active);
  const planName = (pid: string | null) =>
    pid ? allPlans.find((p) => p.id === pid)?.name ?? "(削除済みプラン)" : null;
  const requestedPlanName = planName(request.requested_rental_plan_id);
  const approvedPlanName = planName(request.approved_rental_plan_id);

  // コンテンツ確定用: 商品マスタ(有効な正式名称)と、申請入力からの自動選択
  const itemCategory =
    request.form_types?.name === "オールマイト" ? "allmight" : "tezukuru";
  const { data: itemData } = await supabase
    .from("item_name_master")
    .select("name, aliases, sort_order").is("inventory_role",null)
    .eq("category", itemCategory)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  const itemEntries: ItemMasterEntry[] = (itemData ?? []).map((r) => ({
    name: r.name as string,
    aliases: Array.isArray(r.aliases) ? (r.aliases as string[]) : [],
  }));
  const itemOptions = itemEntries.map((e) => e.name);

  // 申請にコンテンツ入力があるスロットのみ対象(数量との対応はラベルで保持)。
  // 構造化フォーム由来(is_structured)は申請時に商品マスターの正式名称を選択済みのため、
  // 承認画面での再マッチング・再選択は行わない(申請時の値をそのまま登録する)。
  const parsed = (request.parsed_data ?? {}) as Record<string, string>;
  const approvedContents = (request.approved_contents ?? {}) as Record<string, string>;
  const contentSlots: ApproveContentSlot[] = request.is_structured
    ? []
    : Array.from({ length: 10 }, (_, i) => {
    const label = `コンテンツ${i + 1}`;
    const original = (parsed[label] ?? "").trim();
    if (!original) return null;
    // 承認済みの選択があればそれを、無ければ商品マスタから自動選択(低類似度は未選択)
    const suggested =
      approvedContents[label] ??
      suggestItemName(original, itemEntries)?.name ??
      "";
    return {
      label,
      original,
      suggested: itemOptions.includes(suggested) ? suggested : "",
      quantity: (parsed[`数量${i + 1}`] ?? "").trim(),
    };
  }).filter((s): s is ApproveContentSlot => s !== null);

  // 弊社担当者: 担当者マスター(有効)から自動照合(既存の商品照合ロジックを再利用)
  const { data: staffData } = await supabase
    .from("staff_members")
    .select("name, is_active, sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  const staffOptions = (staffData ?? []).map((r) => r.name as string);
  // 照合は 完全一致 / 部分一致 / 名字一致 / 類似度50%以上 のみ(読み仮名は使わない)
  const staffCandidates = (staffData ?? []).map((r) => ({
    name: r.name as string,
  }));
  const staffInputRaw = (request.company_staff_name_input ?? "").trim();
  const staffMatch = matchStaffName(staffInputRaw, staffCandidates);
  // 既に承認済みの確定値があればそれを初期選択に
  const staffSuggested = request.approved_staff_name
    ? staffOptions.includes(request.approved_staff_name)
      ? request.approved_staff_name
      : ""
    : staffMatch.suggested;

  // 申請時点の version の定義を使用(FMT改訂後も過去申請の表示・承認が壊れない)
  const versioned = await getVersionedConfig(
    supabase,
    request.form_type_id,
    request.form_type_version
  );
  const fieldMapping =
    versioned?.field_mapping ?? request.form_types?.field_mapping ?? null;

  // kintone登録が設定済みか(設定駆動: field_mapping が空の種別は未設定 = 承認不可)
  const kintoneReady = isKintoneReady(fieldMapping);

  // kintone登録予定データ(承認・再実行と同じ buildKintoneRecord を使用)
  const showPreview =
    kintoneReady &&
    (request.status === "pending" ||
      request.status === "approved" ||
      request.status === "register_failed");
  // プレビュー用 parsed_data: レンタルプランは承認/申請プラン名で補完
  // (already_renting で未確定でも他項目の検証ができるよう、承認時に選択する旨のプレースホルダを入れる)
  const previewParsed: Record<string, string> = { ...(request.parsed_data ?? {}) };
  const copyPreview=await supabase.from('inventory_copy_requests').select('id').eq('id',id).maybeSingle();
  if(copyPreview.data)(previewParsed as Record<string,unknown>)._inventory_copy=true;
  // 承認画面で選択済みのコンテンツ正式名称をプレビューへ反映
  for (const [label, name] of Object.entries(approvedContents)) {
    if (name) previewParsed[label] = name;
  }
  if (usesRentalPlan && !previewParsed["レンタルプラン"]) {
    previewParsed["レンタルプラン"] =
      approvedPlanName ?? requestedPlanName ?? "(承認時に選択)";
  }
  // 承認プレビューの弊社担当者を補完する。
  // 【条件】field_mapping が「担当者」を required としている種別(= オールマイト)でのみ補完する。
  //   kintone_app_id の値ではなく「マッピングが担当者を必須にしているか」で判定するため堅牢。
  //   てずくーるは担当者を必須にしていない → 補完されず、承認プレビュー・処理に影響しない。
  // 【決定ルール】実際の承認処理と同じ既定値 staffSuggested(= 承認済み確定値があればそれ、
  //   無ければ担当者マスターの自動照合結果)を使用。自動選択されていればプレビューに反映される。
  // 【未確定時】staffSuggested が空ならプレースホルダでプレビュー自体は通すが、実際の承認は
  //   ApproveActions の staffUnselected ゲート(担当者未選択なら承認ボタン無効)が拒否するため
  //   「担当者未確定では承認不可」は維持される(レンタルプラン・コンテンツ選択と同じ方式)。
  const requiresStaffField =
    Array.isArray(fieldMapping?.mappings) &&
    fieldMapping!.mappings.some((m) => m.fmt_label === "担当者" && m.required === true);
  if (requiresStaffField && staffInputRaw && !previewParsed["担当者"]) {
    previewParsed["担当者"] = staffSuggested || "(承認時に選択)";
  }
  const preview =
    showPreview && fieldMapping
      ? buildKintoneRecord(previewParsed, confirmationMapping(fieldMapping,previewParsed))
      : null;
  if(preview?.ok&&fieldMapping)applyConfirmationShipping(preview.record,previewParsed,fieldMapping);

  if(preview?.ok)applyApprovalFees(preview.record,previewParsed);

  // 「確認が必要な項目」= 未入力の confirm_labels + 変換できず送信を見送った項目(請求月など)
  const confirmWarnings = [
    ...confirmLabelWarnings,
    ...(preview?.ok ? preview.warnings : []),
  ];

  // オールマイト: ハイフンの無い電話番号を管理画面で警告する(承認は妨げない。てずくーるは対象外)。
  const allmightPhoneFields = isAllmight
    ? [
        { label: "入力者 電話番号", value: request.applicant_phone ?? "" },
        { label: FMT_LABELS.deliveryContact, value: parsed[FMT_LABELS.deliveryContact] ?? "" },
        { label: FMT_LABELS.pickupContact, value: parsed[FMT_LABELS.pickupContact] ?? "" },
        { label: FMT_LABELS.emergencyPhone, value: parsed[FMT_LABELS.emergencyPhone] ?? "" },
      ]
    : [];
  const phoneHyphenWarnings = allmightPhoneFields
    .filter((f) => f.value.trim() !== "" && !/[-‐-―ー－−]/.test(f.value))
    .map((f) => f.label);

  const approvalShipping=requestShipping(request,request.form_types?.kintone_app_id??0);
  const copyShippingIssues=request.status==='pending'&&!isDeleted&&approvalShipping?shippingAddressIssues({...approvalShipping.dates,transport:approvalShipping.transport}):[];
  const inventoryJobs=await supabase.from('inventory_change_jobs').select('id,request_id,status,error,created_at').eq('request_id',request.id).neq('status','succeeded');
  return (
    <main className="request-detail mx-auto w-full max-w-4xl px-4 py-8 sm:py-10">
      <Link
        href="/admin/requests"
        className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
      >
        ← 申請一覧へ戻る
      </Link>

      <InventoryCopyPanel requestId={request.id} shippingIssues={copyShippingIssues}/><InventorySyncStatus jobs={inventoryJobs.data??[]}/>
      {/* ヘッダー */}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold sm:text-2xl">
          申請詳細({request.form_types?.name ?? "-"})
        </h1>
        <StatusBadge status={request.status} />
        {/* 申請内容を編集(未承認かつ kintone未登録・未削除のときのみ) */}
        {((request.status === "pending" && !request.kintone_record_id && !hasExtension)||(request.status === "registered"&&!!request.kintone_record_id&&[10,49].includes(request.form_types?.kintone_app_id??0))) && !isDeleted && (
          <Link
            href={`/admin/requests/${request.id}/edit`}
            className="ml-auto rounded-md border border-blue-300 bg-white px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50"
          >
            申請内容を編集
          </Link>
        )}
      </div>

      {!isDeleted&&['pending','registered'].includes(request.status)&&[10,49].includes(request.form_types?.kintone_app_id??0)&&<details className="mt-4 rounded-xl border border-indigo-200 bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-indigo-900">請求月ごとの管理番号・売上</summary><div className="mt-3"><MonthlyBillingManager requestId={request.id}/></div></details>}
      {/* 削除済み(ゴミ箱)バナー + 復元 */}
      {isDeleted && (
        <div className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">🗑 この申請は削除済み(ゴミ箱)です</p>
          <p className="mt-1">
            削除日時: {request.deleted_at ? formatDateTime(request.deleted_at) : "-"}。
            承認・編集・手配種別の操作はできません。通常の一覧には表示されません。
          </p>
          {canManage && (
            <div className="mt-2">
              <RestoreButton requestId={request.id} />
            </div>
          )}
        </div>
      )}

      {/* 処理中(連携中/異常終了未解除)バナー + 手動解除 */}
      {!isDeleted && isProcessing && (
        <div className="mt-4 rounded-lg border border-orange-300 bg-orange-50 p-4 text-sm text-orange-900">
          <p className="font-semibold">
            ⏳ この申請は処理中(kintone連携中)です{processingStale ? " — 処理状態の確認が必要" : ""}
          </p>
          <p className="mt-1">
            処理中は削除・編集できません。
            {processingStale
              ? "処理開始から時間が経過しています。異常終了が疑われる場合は、連携が実際に停止していることを確認のうえ、処理状態を手動で解除してください(自動解除はされません)。"
              : "処理が完了すると自動的に解除されます。"}
            {request.processing_at ? ` 処理開始: ${formatDateTime(request.processing_at)}` : ""}
          </p>
          {canManage && processingStale && (
            <div className="mt-2">
              <ClearProcessingButton requestId={request.id} />
            </div>
          )}
        </div>
      )}
      <p className="mt-1 text-sm text-gray-500">
        申請日時: {formatDateTime(request.created_at)}

      </p>

      <InventoryNumberChanges value={request.parsed_data?._inventory_confirmation_number_changes}/>
      {!isDeleted&&request.status==='pending'&&<StaffReviewPanel requestId={id} state={request.staff_review_state} revision={request.staff_review_revision} staffName={request.company_staff_name_input??undefined} reason={reviewRow.data?.reason} error={request.staff_review_state==='returned'?reviewRow.data?.requester_mail_error:reviewRow.data?.reviewer_mail_error}/>}

      {/* 登録完了の成功メッセージ(ページ再読み込み後も登録済みなら表示・自動消去しない) */}
      {request.status === "registered" && (
        <div className="request-detail-success mt-5 rounded-lg border-2 border-green-400 bg-green-50 p-5 shadow-sm">
          <p className="text-lg font-bold text-green-800">✅ 登録が完了しました</p>
          <p className="mt-1 text-sm text-green-900">
            kintoneへの登録と配送管理連携が正常に完了しました。
          </p>
          <dl className="mt-3 space-y-1 text-sm text-green-900">
            <div className="flex gap-2">
              <dt className="w-40 shrink-0 text-green-700">管理番号</dt>
              <dd className="font-mono font-bold">{request.management_no ?? "未採番"}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-40 shrink-0 text-green-700">kintoneレコードID</dt>
              <dd className="font-mono font-bold">{request.kintone_record_id ?? "-"}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-40 shrink-0 text-green-700">配送管理連携</dt>
              <dd className="font-bold">{shippingSynced ? "完了" : "未完了"}</dd>
            </div>
          </dl>
          {notifyResults.length > 0 && (
            <dl className="mt-3 space-y-1 border-t border-green-200 pt-3 text-sm text-green-900">
              {notifyResults.map((n) => (
                <div key={n.channel} className="flex gap-2">
                  <dt className="w-40 shrink-0 text-green-700">{n.channel}</dt>
                  <dd className={n.ok ? "font-bold" : "font-bold text-red-700"}>
                    {n.ok ? "成功" : `失敗${n.error ? `(${n.error})` : ""}`}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {/* 登録失敗(赤色。再試行はこの下の操作ボタンから) */}
      {request.status === "register_failed" && (
        <div className="mt-5 rounded-lg border-2 border-red-400 bg-red-50 p-5 shadow-sm">
          <p className="text-lg font-bold text-red-800">⛔ 登録に失敗しました</p>
          {lastFailureMessage && (
            <p className="mt-1 break-words text-sm text-red-900">{lastFailureMessage}</p>
          )}
          <p className="mt-2 text-sm text-red-900">
            下の「kintone登録を再実行」から再試行してください(登録済みの処理はスキップされます)。
          </p>
        </div>
      )}

      {/* kintone連携サマリー */}
      {request.kintone_record_id && request.status !== "registered" && (
        <div
          className="mt-5 overflow-hidden rounded-lg border border-orange-300 bg-orange-50 shadow-sm"
        >
          <div
            className="grid grid-cols-1 divide-y divide-orange-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0"
          >
            <div className="px-4 py-3">
              <p className="text-xs text-gray-600">管理番号</p>
              <p className="mt-0.5 font-mono text-lg font-bold text-gray-900">
                {request.management_no ?? "未採番"}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-xs text-gray-600">kintoneレコードID</p>
              <p className="mt-0.5 font-mono text-lg font-bold text-gray-900">
                {request.kintone_record_id}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-xs text-gray-600">配送管理連携</p>
              <p
                className={`mt-0.5 text-lg font-bold ${shippingSynced ? "text-green-700" : "text-orange-700"}`}
              >
                {shippingSynced ? "✓ 完了" : "未完了"}
              </p>
            </div>
          </div>
          <p
            className="border-t border-orange-200 px-4 py-2 text-xs text-orange-800"
          >
            連携が未完了です。エラーを確認のうえ、下の「再実行」ボタンで再開してください。
          </p>
        </div>
      )}

      {request.reject_reason && (
        <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm">
          <span className="font-semibold text-red-700">差戻し理由: </span>
          {request.reject_reason}
        </div>
      )}

      {/* 確認が必要な項目(未入力でも申請は可。承認前に承認者が確認する) */}
      {confirmWarnings.length > 0 &&
        (request.status === "pending" || request.status === "register_failed") && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">確認が必要な項目</p>
            <ul className="mt-2 space-y-1">
              {confirmWarnings.map((text) => (
                <li key={text}>⚠ {text}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs">
              未入力でも承認できます。内容をご確認のうえ、必要に応じてkintone側で補記してください。
            </p>
          </div>
        )}

      {/* 電話番号ハイフン警告(オールマイトのみ。承認は妨げない) */}
      {phoneHyphenWarnings.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">電話番号にハイフンがありません。入力内容を確認してください。</p>
          <ul className="mt-2 list-disc pl-5">
            {phoneHyphenWarnings.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs">この警告は承認を妨げません。</p>
        </div>
      )}

      {(request.parsed_data?._approved_delivery_fee!=null||request.parsed_data?._internal_rental_fee!=null)&&<SectionCard title="登録時の費用"><dl className="grid gap-3 p-4 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">配送費（kintone連携）</dt><dd className="mt-1 font-semibold">{request.parsed_data?._approved_delivery_fee!=null?`${Number(request.parsed_data._approved_delivery_fee).toLocaleString('ja-JP')}円`:'未入力'}</dd></div><div><dt className="text-slate-500">レンタル費用（社内保存のみ）</dt><dd className="mt-1 font-semibold">{request.parsed_data?._internal_rental_fee!=null?`${Number(request.parsed_data._internal_rental_fee).toLocaleString('ja-JP')}円`:'未入力'}</dd></div></dl></SectionCard>}
      {/* 入力者情報 */}
      <SectionCard title="入力者情報">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-gray-100">
            <tr>
              <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                氏名
              </th>
              <td className="px-4 py-2">{request.applicant_name ?? "-"}</td>
            </tr>
            <tr>
              <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                電話番号
              </th>
              <td className="px-4 py-2">
                {request.applicant_phone ? (
                  <a href={`tel:${request.applicant_phone}`} className="text-blue-600 hover:underline">
                    {/* オールマイトは自動整形せず入力値のまま表示(てずくーるは従来どおり整形) */}
                    {isAllmight ? request.applicant_phone : formatPhoneNumber(request.applicant_phone)}
                  </a>
                ) : (
                  "-"
                )}
              </td>
            </tr>
            <tr>
              <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                メールアドレス
              </th>
              <td className="break-all px-4 py-2">
                {request.applicant_email ? (
                  <a href={`mailto:${request.applicant_email}`} className="text-blue-600 hover:underline">
                    {request.applicant_email}
                  </a>
                ) : (
                  "-"
                )}
              </td>
            </tr>
            <tr>
              <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                弊社担当者氏名
              </th>
              <td className="px-4 py-2">
                {staffInputRaw ? (
                  <span>
                    <span className="text-gray-500">申請入力: </span>
                    {staffInputRaw}
                    {request.approved_staff_name ? (
                      <span className="ml-2 inline-flex items-center rounded bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                        確定: {request.approved_staff_name}
                      </span>
                    ) : (
                      <span className="ml-2 inline-flex items-center rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                        未確定(承認時に選択)
                      </span>
                    )}
                  </span>
                ) : (
                  "-"
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </SectionCard>

      {/* レンタル情報(てずくーる) */}
      {usesRentalPlan && (
        <SectionCard title="レンタル情報">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-gray-100">
              <tr>
                <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                  レンタル状況
                </th>
                <td className="px-4 py-2">
                  {request.rental_status
                    ? RENTAL_STATUS_LABELS[request.rental_status]
                    : "-"}
                </td>
              </tr>
              <tr>
                <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                  申請時プラン
                </th>
                <td className="px-4 py-2">
                  {requestedPlanName ?? (request.rental_status === "already_renting" ? "(承認時に設定)" : "-")}
                </td>
              </tr>
              <tr>
                <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                  承認プラン
                </th>
                <td className="px-4 py-2 font-medium">
                  {approvedPlanName ?? "(未確定)"}
                </td>
              </tr>
            </tbody>
          </table>
        </SectionCard>
      )}

      {/* 案件区分(SNS宣伝 / 料金区分) */}
      <SectionCard title="案件区分">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-gray-100">
            <tr>
              <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                SNS宣伝
              </th>
              <td className="px-4 py-2">
                {request.sns_promotion_requested === null
                  ? "未設定"
                  : request.sns_promotion_requested
                    ? "希望する"
                    : "希望しない"}
              </td>
            </tr>
            {request.form_types?.kintone_app_id === 49 && (
              <tr>
                <th className="w-36 bg-gray-50 px-4 py-2 text-left font-medium text-gray-600 sm:w-48">
                  料金区分
                </th>
                <td className="px-4 py-2">
                  {request.billing_type === "paid"
                    ? "有償"
                    : request.billing_type === "free"
                      ? "無償"
                      : "未設定(承認時に確定)"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </SectionCard>

      {canShare && !isDeleted && !isProcessing && request.status==="registered" &&
        <RegisteredDspHandover key={id} requestId={id} message={dspRow?.data?.message} />}
      {isAllmight && <InventoryExtensionPanel request={request} canManage={canManage} />}
      {/* 手配種別(オールマイト=App10のみ。配送/集荷を独立編集。てずくーるでは非表示) */}
      {isAllmight && <InventoryImportLinks requestId={request.id}/>}
      {[10,49].includes(request.form_types?.kintone_app_id??0) && !request.processing_at && <InventoryMatch request={request} canEdit={canManage&&!isDeleted&&((request.status==='pending'&&!hasExtension)||(request.status==='registered'&&!!request.kintone_record_id))} business={isAllmight?"allmight":"tezukuru"} />}
      {isAllmight && (
        <SectionCard title="手配種別(配送 / 集荷)">
          <ArrangementEditor
            requestId={request.id}
            deliveryDefault={transportFromRequest(request)?.deliveryArrangement??request.allmight_delivery_arrangement}
            pickupDefault={transportFromRequest(request)?.pickupArrangement??request.allmight_pickup_arrangement}
            deliveryTimeDefault={transportFromRequest(request)?.deliveryTime??request.allmight_delivery_time}
            pickupTimeDefault={transportFromRequest(request)?.pickupTime??request.allmight_pickup_time}
            canEdit={canEditArrangement && !isDeleted && !hasExtension}
            kintoneRegistered={Boolean(request.kintone_record_id)}
            syncFailed={request.allmight_arrangement_sync_failed === true}
          />
        </SectionCard>
      )}

      {/* お客様からの要望(承認画面でも表示・改行保持) */}
      {request.customer_requests && (
        <SectionCard title="お客様からの要望">
          <p className="whitespace-pre-wrap break-words p-4 text-sm leading-relaxed">
            {request.customer_requests}
          </p>
        </SectionCard>
      )}

      {/* メール送信状況 */}
      {(request.application_email_error || request.approval_email_error) && (
        <div className="mt-4 rounded-md border border-orange-300 bg-orange-50 p-3 text-sm text-orange-800">
          <p className="font-semibold">メール送信エラー</p>
          {request.application_email_error && (
            <p className="mt-1">申請完了メール: {request.application_email_error}</p>
          )}
          {request.approval_email_error && (
            <p className="mt-1">承認完了メール: {request.approval_email_error}</p>
          )}
        </div>
      )}

      {request.form_types?.kintone_app_id===49&&<><SectionCard title="レンタル品・台数"><div className="p-4">{rentalReadError?<p className="text-sm text-amber-800">レンタル品の現在の情報を取得できませんでした。在庫表から確認してください。</p>:rentalRows.length?<ul className="space-y-2">{rentalRows.map(l=><li key={l.item_id} className="flex items-center justify-between gap-3 rounded-xl bg-indigo-50 px-3 py-3 text-sm"><span>{l.name}{l.inactive&&<span className="ml-2 text-xs text-slate-500">削除済み・履歴保持</span>}</span><strong className="shrink-0 text-indigo-700">{l.quantity}台</strong></li>)}</ul>:<p className="text-sm text-slate-500">今回の追加貸出はありません。</p>}<p className="mt-3 text-xs text-slate-500">ガントチャートで管理する貸出キットです。下の教材の商品数量とは別に管理します。</p></div></SectionCard><SectionCard title="商品・教材の数量"><ul className="divide-y p-4">{Array.from({length:10},(_,i)=>i+1).filter(i=>parsed[`コンテンツ${i}`]).map(i=><li key={i} className="flex justify-between gap-3 py-2 text-sm"><span>{request.approved_contents?.[`コンテンツ${i}`]??parsed[`コンテンツ${i}`]}</span><span className="shrink-0 font-semibold">{parsed[`数量${i}`]??'未記載'}</span></li>)}</ul></SectionCard></>}

      {/* パース結果 */}
      <SectionCard title="パース結果">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-gray-100">
              {parsedEntries.length === 0 && (
                <tr>
                  <td className="px-4 py-4 text-gray-500">パース済み項目はありません</td>
                </tr>
              )}
              {parsedEntries.map(([label, value]) => {
                // 電話番号ラベルは共通フォーマッタで整形表示(固定電話は対応住所で市外局番判定)
                const phoneAddr: Record<string, string> = {
                  [FMT_LABELS.deliveryContact]: parsed[FMT_LABELS.deliveryAddress] ?? "",
                  [FMT_LABELS.pickupContact]: parsed[FMT_LABELS.pickupAddress] ?? "",
                  [FMT_LABELS.emergencyPhone]: parsed[FMT_LABELS.deliveryAddress] ?? "",
                };
                // オールマイトは電話番号を自動整形せず入力値のまま表示する(てずくーるは従来どおり)。
                const shown =
                  !isAllmight && label in phoneAddr
                    ? formatPhoneNumber(value, phoneAddr[label])
                    : value;
                return (
                  <tr key={label}>
                    <th className="w-36 bg-gray-50 px-4 py-2 text-left align-top font-medium text-gray-600 sm:w-48">
                      {label}
                    </th>
                    <td className="whitespace-pre-wrap break-words px-4 py-2">{shown}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {/* kintone登録予定データ */}
      {preview && (
        <details className="mt-5 rounded-xl border border-slate-200 bg-white p-4" open={!preview.ok}><summary className="cursor-pointer text-sm font-semibold text-slate-700">Kintoneへ転記される内容を確認する</summary><SectionCard
          title={`kintone登録予定データ(AppID: ${request.form_types?.kintone_app_id})`}
        >
          {request.status==='pending'&&!request.kintone_record_id&&!isDeleted&&!hasExtension&&<div className="flex items-center justify-between gap-3 border-b bg-slate-50 px-4 py-3"><p className="text-xs text-slate-600">修正内容は保存後、この登録予定データに反映されます。</p><Link href={`/admin/requests/${request.id}/edit`} className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">入力内容を編集</Link></div>}
          {preview.ok ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">フィールドコード</th>
                    <th className="px-4 py-2 font-medium">登録値</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {Object.entries(preview.record).map(([code, { value }]) => (
                    <tr key={code}>
                      <th className="w-40 bg-gray-50 px-4 py-2 text-left align-top font-mono text-xs font-medium text-gray-600 sm:w-56">
                        {code}
                      </th>
                      <td className="whitespace-pre-wrap break-words px-4 py-2">
                        {Array.isArray(value) ? value.join("、") : value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="m-4 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
              <p className="font-semibold">登録予定データを組み立てられません:</p>
              <ul className="mt-1 list-disc pl-5">
                {preview.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard></details>
      )}

      <div id="request-approval" className="scroll-mt-24"/>
      {/* 削除済みは承認・再実行などの操作を一切表示しない(復元後に操作) */}
      {isDeleted||reviewBlocksRegistration(request.staff_review_state) ? null : !kintoneReady &&
      (request.status === "pending" || request.status === "register_failed") ? (
        <div className="mt-6 rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-800">
          <p className="font-semibold">kintone登録は未設定</p>
          <p className="mt-1">
            {request.form_types?.name ?? "この種別"}
            のkintoneマッピングが未確定のため、承認(kintone登録)はまだ実行できません。
            マッピング確定後に form_types の field_mapping を設定すると有効化されます。
          </p>
        </div>
      ) : (
        <ApproveActions correctionData={{...request.parsed_data,'担当者':request.company_staff_name_input??request.parsed_data?.['担当者']??'','氏名':request.applicant_name??'','電話番号':request.applicant_phone??'','メールアドレス':request.applicant_email??'','お客様からの要望':request.customer_requests??''}} correctionHistories={histories} defaultCompanyName={[10,49].includes(request.form_types?.kintone_app_id??0)?String(request.parsed_data?.['企業名']||request.parsed_data?.['取次店名']||''):undefined} defaultDeliveryFee={String(request.parsed_data?._approved_delivery_fee??request.parsed_data?.['配送料']??request.parsed_data?.['内）配送料']??'')} defaultRentalFee={String(request.parsed_data?._internal_rental_fee??'')} optionalShippingAddress={!!copyPreview.data}
          dspHandoverNoteDefault={dspRow?.data?.message ?? ""}
          dspHandoverUnavailable={isShippingBusiness && !dspRow?.data}
          shipping={approvalShipping}
          requestId={request.id}
          status={request.status}
          previewOk={preview?.ok ?? false}
          confirmWarnings={confirmWarnings}
          usesRentalPlan={usesRentalPlan}
          planSelectionRequired={
            usesRentalPlan && !(request.parsed_data ?? {})["レンタルプラン"]
          }
          rentalStatus={request.rental_status}
          requestedPlanName={requestedPlanName}
          defaultPlanId={
            request.approved_rental_plan_id ?? request.requested_rental_plan_id ?? ""
          }
          plans={activePlans.map((p) => ({ id: p.id, name: p.name }))}
          contentSlots={contentSlots}
          itemOptions={itemOptions}
          staffInput={staffInputRaw}
          staffSuggested={staffSuggested}
          staffScore={staffMatch.score}
          staffAmbiguous={staffMatch.ambiguous}
          staffAmbiguousCandidates={staffMatch.ambiguousCandidates}
          staffOptions={staffOptions}
          requireBillingType={request.form_types?.kintone_app_id === 49}
          billingTypeDefault={
            request.billing_type === "paid" || request.billing_type === "free"
              ? request.billing_type
              : ""
          }
        />
      )}

      {/* FMT原文 */}
      <SectionCard title="FMT原文">
        <pre className="overflow-x-auto whitespace-pre-wrap break-words p-4 text-sm leading-relaxed">
          {request.raw_text}
        </pre>
      </SectionCard>

      {/* 操作履歴(タイムライン) */}
      <SectionCard title="操作履歴">
        <ol className="p-4">
          {histories.length === 0 && (
            <li className="text-sm text-gray-500">履歴はありません</li>
          )}
          {histories.map((h, i) => (
            <li key={h.id} className="relative flex gap-3 pb-4 last:pb-0">
              {/* 縦線 */}
              {i < histories.length - 1 && (
                <span
                  className="absolute left-[5px] top-4 h-full w-px bg-gray-200"
                  aria-hidden="true"
                />
              )}
              <span
                className={`relative mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full ${HISTORY_DOT[h.action] ?? "bg-blue-400"}`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="text-sm font-medium">{ACTION_LABELS[h.action]}</span>
                  <span className="text-xs text-gray-500">
                    {formatDateTime(h.created_at)} / {h.actor}
                  </span>
                </div>
                {h.detail && (
                  <details className="mt-2"><summary className="cursor-pointer text-xs font-medium text-slate-600">操作の詳細を見る</summary><pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded bg-gray-50 p-2 text-xs text-gray-600">
                    {h.detail.kind==='staff_review_admin_override'?`管理者が担当者に代わって承認しました。\n理由：${String(h.detail.reason??'')}`:h.detail.kind==='staff_review_link_reissued'?`確認URLを再発行しました（${h.detail.role==='requester'?'申請者の修正用':'担当者の確認用'}）。以前のURLは無効です。`:JSON.stringify(h.detail, null, 2)}
                  </pre></details>
                )}
              </div>
            </li>
          ))}
        </ol>
      </SectionCard>

      {/* TODO: 差戻し(reject)ボタンは別途実装(FR-14) */}
    </main>
  );
}
