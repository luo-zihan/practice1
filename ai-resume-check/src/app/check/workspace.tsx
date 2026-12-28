"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AppHeader, SiteFooter } from "@/components/site-chrome";
import StartPanel from "@/components/start-panel";
import { btnSecondary } from "@/components/ui";
import { resetAnalysis, useCheckStore } from "@/lib/check-store";
import { extractPdfText } from "@/lib/pdf-text";
import { CATEGORIES, findJobType, type CategoryId, type Severity } from "@/lib/resume-analysis";
import { flattenAnalysis, locateQuotes, SEVERITY } from "@/lib/suggestions";
import DocumentView, { type TextState } from "./document-view";
import ListView from "./list-view";

export default function CheckApp() {
  const store = useCheckStore();

  if (store.status === "idle" || store.status === "error" || !store.file) {
    return (
      <>
        <AppHeader />
        <main className="flex-1 bg-subtle">
          <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:py-14">
            <div className="lg:pt-6">
              <h1 className="text-2xl font-semibold">履歷健檢</h1>
              <p className="mt-2 max-w-md text-text-2">
                設定金鑰、上傳履歷 PDF 並選擇目標職缺。分析完成後，問題會直接標在原文上，並附上可替換的改寫。
              </p>
            </div>
            <StartPanel />
          </div>
        </main>
        <SiteFooter />
      </>
    );
  }

  // 換檔案時重新掛載工作台，重新讀取 PDF 文字
  return <Workspace key={`${store.file.name}-${store.file.lastModified}-${store.file.size}`} />;
}

type View = "doc" | "list";
type Filter = "all" | CategoryId;

function Workspace() {
  const store = useCheckStore();
  const file = store.file!;
  const analyzing = store.status === "analyzing";
  const jobLabel = findJobType(store.jobType)?.label ?? "";

  const [text, setText] = useState<TextState>({ status: "loading" });
  const [view, setView] = useState<View>("doc");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pendingScroll = useRef<string | null>(null);

  // 讀取 PDF 文字（只在瀏覽器端，結果不會送出）
  useEffect(() => {
    let cancelled = false;
    extractPdfText(file)
      .then((pages) => {
        if (cancelled) return;
        const hasText = pages.some((p) => p.length > 0);
        setText(hasText ? { status: "ready", pages } : { status: "failed" });
      })
      .catch(() => !cancelled && setText({ status: "failed" }));
    return () => {
      cancelled = true;
    };
  }, [file]);

  // 從清單跳到原文後，捲到對應位置
  useEffect(() => {
    if (view === "doc" && pendingScroll.current) {
      document.getElementById(`ins-${pendingScroll.current}`)?.scrollIntoView({ block: "center" });
      pendingScroll.current = null;
    }
  }, [view]);

  const allItems = useMemo(() => (store.result ? flattenAnalysis(store.result) : []), [store.result]);
  const items = useMemo(() => (filter === "all" ? allItems : allItems.filter((i) => i.cat === filter)), [allItems, filter]);
  const ranges = useMemo(
    () => (text.status === "ready" ? locateQuotes(text.pages, allItems) : new Map()),
    [text, allItems],
  );

  const counts = (["high", "medium", "low"] as Severity[]).map((s) => ({
    s,
    n: allItems.filter((i) => i.severity === s).length,
  }));

  return (
    <>
      <AppHeader>
        <span className="hidden max-w-[260px] truncate text-[14px] text-text-2 md:inline" title={file.name}>
          {file.name}
        </span>
        <span className="hidden text-[14px] text-muted md:inline">· {jobLabel}</span>
        <div role="group" aria-label="檢視方式" className="ml-0 flex rounded-md border border-line-strong p-0.5 md:ml-3">
          {(
            [
              ["doc", "修訂文件"],
              ["list", "問題清單"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`h-8 rounded px-3 text-[13px] font-medium transition-colors duration-150 ${
                view === v ? "bg-graphite text-white" : "text-text-2 hover:bg-subtle"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={resetAnalysis} className={btnSecondary}>
          換一份履歷
        </button>
      </AppHeader>

      {analyzing && (
        <div className="relative h-0.5 overflow-hidden bg-indigo-50" role="progressbar" aria-label="分析中">
          <div className="absolute inset-y-0 w-1/3 animate-progress bg-indigo" />
        </div>
      )}

      <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-5 sm:px-6">
        {/* 摘要與篩選 */}
        <div className="flex flex-col gap-3 border-b border-line pb-4">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <h1 className="text-xl font-semibold">
              {analyzing ? "正在分析…" : `共 ${allItems.length} 項建議`}
              <span className="ml-2 text-[15px] font-normal text-muted">應徵 {jobLabel}</span>
            </h1>
            {!analyzing && (
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-text-2">
                {counts.map(({ s, n }) => (
                  <li key={s} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className={`size-2 rounded-full ${SEVERITY[s].dot}`} />
                    {SEVERITY[s].label} <span className="font-medium tabular-nums text-text">{n}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {analyzing ? (
            <p className="text-[14px] text-muted">通常一分鐘內完成。你可以先檢視左側讀取到的履歷原文，請不要關閉頁面。</p>
          ) : (
            <>
              {store.result && <p className="max-w-[72em] text-[15px] text-text-2">{store.result.summary}</p>}
              <div role="group" aria-label="依面向篩選" className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                {[{ id: "all" as Filter, label: "全部", n: allItems.length }, ...CATEGORIES.map((c) => ({ id: c.id as Filter, label: c.label, n: allItems.filter((i) => i.cat === c.id).length }))].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className={`h-8 shrink-0 rounded-md px-3 text-[13px] font-medium transition-colors duration-150 ${
                      filter === f.id ? "bg-indigo-50 text-indigo-hover" : "text-text-2 hover:bg-subtle"
                    }`}
                  >
                    {f.label} <span className="tabular-nums text-muted">{f.n}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="pt-4">
          {view === "doc" || analyzing ? (
            <DocumentView
              text={text}
              items={analyzing ? [] : items}
              ranges={ranges}
              selectedId={selectedId}
              onSelect={setSelectedId}
              analyzing={analyzing}
              onSwitchToList={() => setView("list")}
            />
          ) : (
            <ListView
              items={items}
              total={allItems.length}
              selectedId={selectedId}
              onSelect={setSelectedId}
              canShowInDoc={(id) => ranges.has(id)}
              onShowInDoc={(id) => {
                setSelectedId(id);
                pendingScroll.current = id;
                setView("doc");
              }}
            />
          )}
        </div>
      </main>
    </>
  );
}
