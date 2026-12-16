import Link from "next/link";
import type { ReactNode } from "react";

export function ApplicationPage({ brand, children }: { brand: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-10">
      <div className="application-page-heading flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">{brand} 案件申請</h1>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">各項目を入力して申請してください。</p>
        </div>
        <Link
          href="/admin/requests"
          prefetch={false}
          className="shrink-0 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
        >
          管理者画面
        </Link>
      </div>
      {children}
    </main>
  );
}
