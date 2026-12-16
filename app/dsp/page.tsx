import type { Metadata } from "next";
import { DspPortal } from "@/components/dsp/portal";
import "./portal.css";

export const metadata: Metadata = {
  title: "配送管理 | DSP",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};
export default function DeliveryPage() {
  return <DspPortal />;
}
