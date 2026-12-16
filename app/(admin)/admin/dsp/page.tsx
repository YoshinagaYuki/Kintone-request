import { DspSettingsPanel } from "@/components/admin/dsp-settings";
export const metadata = { title: "配送管理・DSP共有 | レンタル管理" };
export default function DspPage() {
  return (
    <main className="management-workspace mx-auto w-full max-w-5xl px-4 py-7 sm:px-6">
      <p className="workspace-kicker">
        <span />
        配送・倉庫
      </p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight">配送管理・DSP共有</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        3ブランドの納品と集荷をまとめて、配送会社に共有します。
      </p>
      <DspSettingsPanel />
    </main>
  );
}
