import {getDriveLinks} from '@/lib/system-settings';
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  EmailTemplateEditor,
  type EmailTemplatesByBusiness,
} from "@/components/admin/email-template-editor";

export const dynamic = "force-dynamic";

/** メールテンプレート編集(事業別: てずくーる/オールマイト × 申請完了/承認完了)。認証必須 */
export default async function EmailTemplatesPage() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("email_templates")
    .select("key, subject, body");

  const byKey = new Map((data ?? []).map((r) => [r.key as string, r]));
  const row = (k: string) => ({
    subject: (byKey.get(k)?.subject as string) ?? "",
    body: (byKey.get(k)?.body as string) ?? "",
  });
  const driveLinks={allmight:await getDriveLinks(supabase,'allmight'),tezukuru:await getDriveLinks(supabase,'tezukuru')};
  const templates: EmailTemplatesByBusiness = {
    tezukuru: [
      { key: "application", ...row("application") },
      { key: "approval", ...row("approval") },
    ],
    allmight: [
      { key: "application", ...row("application_allmight") },
      { key: "approval", ...row("approval_allmight") },
    ],
  };

  return (
    <main className="management-workspace mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
      <Link href="/admin/requests" className="text-sm text-blue-600 hover:underline">
        ← 申請一覧へ戻る
      </Link>
      <h1 className="mt-4 text-xl font-bold sm:text-2xl">メールテンプレート</h1>
      <p className="mt-1 text-sm text-gray-600">
        申請完了メール・本登録完了メールの件名と本文を編集できます。保存した内容は、選択した事業のメールに反映されます。
      </p>
      <Link className="my-4 inline-flex rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-semibold text-indigo-800" href="/admin/dsp#templates">配送・集荷の伝票番号メールを設定する →</Link>
      <EmailTemplateEditor templates={templates} driveLinks={driveLinks} />
    </main>
  );
}
