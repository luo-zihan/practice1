import type { Metadata } from "next";
import Link from "next/link";
import LotteryClient from "./lottery-client";

export const metadata: Metadata = {
  title: "今日歌曲風格抽籤",
  description: "從籤筒抽出今天要聽的音樂風格，附推薦歌單。",
};

export default function LotteryPage() {
  return (
    <main className="flex flex-1 flex-col items-center bg-gradient-to-b from-indigo-950 via-purple-950 to-black px-4 py-12 text-white">
      <h1 className="text-3xl font-black tracking-tight sm:text-4xl">🎶 今日歌曲風格抽籤</h1>
      <p className="mt-2 text-white/60">每次抽籤的動畫都不一樣，抽到的風格附推薦歌單</p>
      <Link href="/cards" className="mt-1 mb-10 text-sm text-white/50 underline hover:text-white/80">
        改玩卡牌抽卡 →
      </Link>
      <LotteryClient />
    </main>
  );
}
