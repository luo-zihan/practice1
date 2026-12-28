import type { Metadata } from "next";
import Link from "next/link";
import CardsClient from "./cards-client";

export const metadata: Metadata = {
  title: "音樂卡牌抽卡",
  description: "每首歌都是一張卡，抽卡收集你的音樂圖鑑。",
};

export default function CardsPage() {
  return (
    <main className="flex flex-1 flex-col items-center bg-gradient-to-b from-indigo-950 via-purple-950 to-black px-4 py-12 text-white">
      <h1 className="text-3xl font-black tracking-tight sm:text-4xl">🃏 音樂卡牌抽卡</h1>
      <p className="mt-2 text-white/60">N / R / SR / SSR 四種稀有度，抽到的歌會收進圖鑑</p>
      <Link href="/lottery" className="mt-1 mb-10 text-sm text-white/50 underline hover:text-white/80">
        改玩籤筒抽籤 →
      </Link>
      <CardsClient />
    </main>
  );
}
