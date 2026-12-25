import Link from "next/link";
import type { ReactNode } from "react";
import { ApplicationGuide } from "./application-guide";

export function ApplicationHero({ brand }: { brand?: string }) {
  return (
    <header className="apply-hero">
      <div className="apply-copy">
        <p className="apply-kicker">
          <span /> 株式会社ユニティ　/　レンタル受付
        </p>
        <h1>
          {brand || "案件申請受付"}
          {brand && <small>のお申し込み</small>}
        </h1>
        <p>
          {brand
            ? "利用日、会場の住所、当日の連絡先をご用意ください。"
            : "ご希望のサービスを選ぶと、申請フォームが開きます。"}
        </p>
      </div>
      <svg className="apply-art" aria-hidden="true" viewBox="0 0 320 210" fill="none">
        <ellipse cx="171" cy="178" rx="108" ry="14" fill="#10265a" opacity=".25" />
        <path
          d="M4 117Q0 67 48 55T143 40Q192 53 242 29T321 49"
          stroke="#dcf5ff"
          strokeWidth="2"
          strokeDasharray="4 6"
          opacity=".65"
        />
        <g transform="rotate(10 206 99)">
          <rect x="142" y="37" width="125" height="123" rx="17" fill="#bac8ff" />
          <rect x="138" y="33" width="125" height="123" rx="17" fill="white" />
          <path d="M138 50q0-17 17-17h91q17 0 17 17v16H138Z" fill="#ff886b" />
          <path d="M165 24v22m69-22v22" stroke="#23397c" strokeLinecap="round" strokeWidth="10" />
          {[0, 1, 2].map((y) =>
            [0, 1, 2, 3].map((x) => (
              <rect
                key={x + 4 * y}
                x={155 + 25 * x}
                y={77 + 24 * y}
                width="15"
                height="14"
                rx="4"
                fill="#d9e5ff"
              />
            )),
          )}
          <circle cx="212" cy="108" r="17" fill="#13bfa2" />
          <path
            d="m204 108 6 6 11-13"
            stroke="white"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <path d="m58 102 63-25 68 24-64 29Z" fill="#ffe098" />
        <path d="m58 102 67 28v59l-67-30Z" fill="#ffbd57" />
        <path d="m125 130 64-29v59l-64 29Z" fill="#f19237" />
        <path d="m82 92 17-6 66 26v22l-17 8v-23Z" fill="#fff1c6" />
        <path d="m72 136 25 11v15l-25-11Z" fill="#fff" />
        <path d="M72 56c0 13-19 32-19 32S34 69 34 56a19 19 0 1 1 38 0Z" fill="#6ff0d5" />
        <circle cx="53" cy="56" r="7" fill="#2363ae" />
        <path
          d="m281 123 4 12 12 4-12 4-4 12-4-12-12-4 12-4Zm-174-97 3 9 9 3-9 3-3 9-3-9-9-3 9-3Z"
          fill="#ffe6a2"
        />
        <circle cx="26" cy="146" r="4" fill="#fff" />
        <circle cx="293" cy="80" r="5" fill="#83e7f9" />
      </svg>
    </header>
  );
}

export function ApplicationPage({ brand, children }: { brand: string; children: ReactNode }) {
  return (
    <main className="apply-journey" data-brand={brand}>
      <ApplicationHero brand={brand} />
      <div className="apply-layout">
        <ApplicationGuide />
        <div className="apply-content">{children}</div>
      </div>
      <footer className="apply-foot">
        <Link href="/admin/requests" prefetch={false}>
          管理者画面
        </Link>
      </footer>
    </main>
  );
}
