"use client";
import { useRef, useState } from "react";
import { MAX_RECIPIENTS } from "@/lib/email-recipients";

const split = (s: string) => s.replace(/[,，、;；\r]+\s*/g, "\n").split("\n");
export function EmailRecipientFields({
  id,
  value,
  onChange,
  cc,
  onCcChange,
  inputClass,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  cc: string;
  onCcChange: (value: string) => void;
  inputClass: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [showCc, setShowCc] = useState(false);
  const to = split(value),
    copies = cc || showCc ? split(cc) : [];
  const count = to.length + copies.length;
  function fields(kind: "To" | "CC", lines: string[], update: (s: string) => void) {
    return lines.map((line, index) => {
      const primary = kind === "To" && index === 0;
      return (
        <div key={kind + index} className="flex items-center gap-2">
          <span
            className={
              kind === "To"
                ? "w-8 text-center text-sm font-semibold text-indigo-700"
                : "w-8 text-center text-sm font-semibold text-slate-600"
            }
          >
            {kind}
          </span>
          <input
            id={primary ? id : id + "-" + kind + index}
            data-recipient={kind}
            aria-label={kind + " メールアドレス" + (index + 1)}
            type="email"
            inputMode="email"
            autoComplete={primary ? "email" : "off"}
            value={line}
            onChange={(e) => update(lines.map((v, i) => (i === index ? e.target.value : v)).join("\n"))}
            maxLength={254}
            placeholder={primary ? "申請者のメールアドレス" : "example@example.com"}
            className={inputClass + " min-w-0 flex-1"}
          />
          {!primary && (
            <button
              type="button"
              aria-label={kind + " メールアドレス" + (index + 1) + "を削除"}
              onClick={() => {
                if (kind === "CC" && lines.length === 1) setShowCc(false);
                update(lines.filter((_, i) => i !== index).join("\n"));
              }}
              className="h-11 w-11 shrink-0 rounded-xl border text-xl text-slate-500 hover:text-rose-600"
            >
              ×
            </button>
          )}
        </div>
      );
    });
  }
  function add(kind: "To" | "CC") {
    if (count >= MAX_RECIPIENTS) return;
    if (kind === "CC") {
      setShowCc(true);
      onCcChange([...copies, ""].join("\n"));
    } else onChange([...to, ""].join("\n"));
    requestAnimationFrame(() =>
      container.current
        ?.querySelectorAll<HTMLInputElement>('input[data-recipient="' + kind + '"]')
        .item(kind === "CC" ? copies.length : to.length)
        ?.focus(),
    );
  }
  return (
    <div ref={container} className="space-y-2">
      {fields("To", to, onChange)}
      {fields("CC", copies, onCcChange)}
      <div className="flex flex-wrap items-center gap-2">
        {(["To", "CC"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => add(kind)}
            disabled={count >= MAX_RECIPIENTS}
            className="min-h-11 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
          >
            ＋ {kind}を追加
          </button>
        ))}
        <span className="text-xs text-slate-500">
          {count}/{MAX_RECIPIENTS}
        </span>
      </div>
    </div>
  );
}
