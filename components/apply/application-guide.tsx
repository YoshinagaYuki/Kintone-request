"use client";
import { useEffect, useState } from "react";
const steps = [
  ["applicant", "お客様情報", "連絡先と会場"],
  ["schedule", "日程・請求", "利用期間と請求月"],
  ["products", "商品", "商品と数量"],
  ["delivery-information", "配送・集荷", "住所と受取担当者"],
  ["review", "確認", "ご要望と送信"],
];
export function ApplicationGuide() {
  const [active, setActive] = useState(0);
  useEffect(() => {
    let frame = 0;
    function update() {
      frame = 0;
      let current = 0;
      steps.forEach(([step], index) => {
        const el = document.getElementById(step === "delivery-information" ? step : "apply-" + step);
        if (el && el.getBoundingClientRect().top <= Math.max(130, window.innerHeight * 0.21)) current = index;
      });
      if (
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 3
      )
        current = steps.length - 1;
      setActive(current);
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, []);
  return (
    <nav className="apply-guide" aria-label="申請の流れ">
      <h2>申請の流れ</h2>
      <ol>
        {steps.map(([id, title, hint], i) => (
          <li key={id}>
            <a
              href={id === "delivery-information" ? "#" + id : "#apply-" + id}
              aria-current={i === active ? "step" : undefined}
            >
              <b>{i + 1}</b>
              <span>
                {title}
                <small>{hint}</small>
              </span>
            </a>
          </li>
        ))}
      </ol>
      <p>
        <strong>＊</strong> は必須項目です。
        <br />
        項目を押すと移動できます。
      </p>
    </nav>
  );
}
