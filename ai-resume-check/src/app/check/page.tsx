import type { Metadata } from "next";
import { Suspense } from "react";
import { AppHeader } from "@/components/site-chrome";
import { StartPanelSkeleton } from "@/components/start-panel";
import CheckApp from "./workspace";

export const metadata: Metadata = {
  title: "健檢工作台 — 履歷健檢",
};

export default function CheckPage() {
  return (
    <Suspense
      fallback={
        <>
          <AppHeader />
          <main className="flex-1 bg-subtle">
            <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:py-14">
              <div />
              <StartPanelSkeleton />
            </div>
          </main>
        </>
      }
    >
      <CheckApp />
    </Suspense>
  );
}
