import Link from "next/link";
import Image from "next/image";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Business selection uses the same card component, with stable ordering independent of database row order. */
// オールマイトの公開可否は Vercel 環境変数 ALLMIGHT_PUBLIC("true" で公開)で制御する。
const ALLMIGHT_PUBLIC = process.env.ALLMIGHT_PUBLIC === "true";

export default async function ApplyTopPage() {
  const supabase = createAdminClient();

  const [{ data }, customBusinesses, customNames] = await Promise.all([
    supabase.from("form_types").select("kintone_app_id").eq("is_active", true),
    supabase
      .from("inventory_business_settings")
      .select("category,public_slug")
      .eq("applications_enabled", true),
    supabase.from("item_categories").select("code,name"),
  ]);
  const activeAppIds = new Set((data ?? []).map((r) => r.kintone_app_id as number));
  const tezukuruAvailable = activeAppIds.has(49);
  const allmightAvailable = ALLMIGHT_PUBLIC && activeAppIds.has(10);

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
      <div className="application-page-heading flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">案件申請受付</h1>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            お申し込み希望のコンテンツを選択してください
          </p>
        </div>
        <Link
          href="/admin/requests"
          prefetch={false}
          className="shrink-0 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
        >
          管理者画面
        </Link>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:gap-6">
        <BusinessCard
          available={allmightAvailable}
          href="/apply/allmight"
          logoSrc="/images/allmight-logo.png"
          alt="オールマイト"
          description="アミューズメント機器"
        />
        <BusinessCard
          available={tezukuruAvailable}
          href="/apply/tezukuru"
          logoSrc="/images/tezukuru-logo.png"
          alt="てずくーる!!"
          description="ワークショップ"
        />
        {(customBusinesses.data ?? [])
          .sort(
            (a, b) =>
              Number(b.public_slug === "ryogames") - Number(a.public_slug === "ryogames") ||
              a.public_slug.localeCompare(b.public_slug),
          )
          .map((b) => (
            <BusinessCard
              key={b.category}
              available
              href={`/apply/${b.public_slug}`}
              logoSrc={b.public_slug === "ryogames" ? "/images/ryogames-logo.png" : undefined}
              alt={customNames.data?.find((c) => c.code === b.category)?.name ?? b.public_slug}
              description={b.public_slug === "ryogames" ? "店頭デジタルコンテンツ" : "コンテンツレンタル"}
              darkLogo={b.public_slug === "ryogames"}
            />
          ))}
      </div>
    </main>
  );
}

function BusinessCard({
  available,
  href,
  logoSrc,
  alt,
  description,
  darkLogo = false,
}: {
  available: boolean;
  href: string;
  logoSrc?: string;
  alt: string;
  description: string;
  darkLogo?: boolean;
}) {
  const inner = (
    <>
      <div
        className={`flex h-40 w-full items-center justify-center overflow-hidden rounded-xl lg:h-48 ${darkLogo ? "bg-[#23282b]" : "bg-white"}`}
      >
        {logoSrc ? (
          <div
            className={
              darkLogo ? "relative aspect-[31/20] h-full max-w-full" : "relative h-32 w-full max-w-xs lg:h-40"
            }
          >
            <Image
              src={logoSrc}
              alt={alt}
              fill
              sizes="(min-width: 1152px) 300px, (min-width: 768px) 27vw, (min-width: 640px) 40vw, (min-width: 396px) 320px, 80vw"
              priority={href === "/apply/allmight"}
              className={darkLogo ? "object-cover object-[50%_55%]" : "object-contain"}
            />
          </div>
        ) : (
          <h2 className="text-2xl font-bold tracking-tight text-indigo-800">{alt}</h2>
        )}
      </div>
      <div className="mt-4 text-sm font-medium text-gray-700">{description}</div>
      <div className="mt-4">
        {available ? (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700">
            申請する →
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-gray-200 px-3 py-1 text-xs font-semibold text-gray-600">
            準備中
          </span>
        )}
      </div>
    </>
  );

  if (!available) {
    return (
      <div
        aria-disabled="true"
        className="flex min-h-[20rem] cursor-not-allowed flex-col items-center justify-center rounded-2xl border border-gray-200 bg-gray-50 p-6 text-center opacity-80"
      >
        {inner}
      </div>
    );
  }

  return (
    <Link
      href={href}
      className="application-business-card flex min-h-[20rem] flex-col items-center justify-center rounded-2xl border-2 border-blue-200 bg-white p-6 text-center shadow-sm transition duration-200 hover:-translate-y-1 hover:border-blue-400 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 active:bg-blue-100"
    >
      {inner}
    </Link>
  );
}
