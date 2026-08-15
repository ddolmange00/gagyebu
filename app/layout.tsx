import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "모니 P",
  description: "쿠팡 매수 · 당근 매도 개인 원장",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
