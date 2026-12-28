import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_TC } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

// 中文字型檔很大，Google Fonts 會依 unicode-range 分片載入，不需預載
const notoSans = Noto_Sans_TC({
  variable: "--font-noto-sans",
  weight: ["400", "500", "600"],
  preload: false,
});

export const metadata: Metadata = {
  title: "履歷健檢 — AI 逐句檢查你的履歷",
  description: "上傳履歷 PDF、選擇目標職缺，AI 逐句標出問題並提供可直接替換的改寫。",
};

export const viewport: Viewport = {
  themeColor: "#17191e",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant" className={`${inter.variable} ${notoSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
