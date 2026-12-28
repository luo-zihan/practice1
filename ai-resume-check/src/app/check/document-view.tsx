"use client";

import { useMemo } from "react";
import type { PdfPage } from "@/lib/pdf-text";
import { cmp, type Item, type Range } from "@/lib/suggestions";
import { NoteCard } from "./items";

export type TextState =
  | { status: "loading" }
  | { status: "ready"; pages: PdfPage[] }
  | { status: "failed" };

type Props = {
  text: TextState;
  items: Item[];
  ranges: Map<string, Range>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  analyzing: boolean;
  onSwitchToList: () => void;
};

/** 修訂模式：原句加刪除線，改寫插在下方，右側是對應的註解 */
export default function DocumentView({ text, items, ranges, selectedId, onSelect, analyzing, onSwitchToList }: Props) {
  const located = useMemo(() => items.filter((i) => ranges.has(i.id)), [items, ranges]);
  const unlocated = useMemo(() => items.filter((i) => !ranges.has(i.id)), [items, ranges]);

  function selectFromDoc(id: string) {
    onSelect(id);
    // 桌機：讓右側註解欄捲到對應卡片
    document.getElementById(`note-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function selectFromNote(id: string) {
    onSelect(id);
    document.getElementById(`ins-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      {/* 原文 */}
      <div className="min-w-0 flex-1 rounded-lg bg-canvas p-3 sm:p-5">
        <div className="mx-auto max-w-[760px] rounded border border-line bg-bg px-5 py-6 shadow-panel sm:px-10 sm:py-9">
          {text.status === "loading" && <DocSkeleton />}
          {text.status === "failed" && (
            <div className="py-10 text-center">
              <p className="font-medium text-text">無法讀取這份 PDF 的文字</p>
              <p className="mt-1 text-[14px] text-muted">檔案可能是掃描圖片或已加密。建議仍可在問題清單中查看。</p>
              <button
                type="button"
                onClick={onSwitchToList}
                className="mt-4 h-9 rounded-md border border-line-strong px-3.5 text-[14px] font-medium hover:bg-subtle"
              >
                改用問題清單
              </button>
            </div>
          )}
          {text.status === "ready" &&
            text.pages.map((lines, p) => (
              <div key={p}>
                {p > 0 && (
                  <div className="my-6 flex items-center gap-3 text-[12px] text-muted" role="separator">
                    <span className="h-px flex-1 bg-line" />第 {p + 1} 頁<span className="h-px flex-1 bg-line" />
                  </div>
                )}
                {lines.map((line, l) => (
                  <Line
                    key={l}
                    page={p}
                    index={l}
                    text={line.text}
                    gapBefore={line.gapBefore}
                    emphasis={line.emphasis}
                    items={located}
                    ranges={ranges}
                    selectedId={selectedId}
                    onSelect={selectFromDoc}
                  />
                ))}
              </div>
            ))}

          {/* 手機沒有註解欄：未定位的建議接在文件最後 */}
          {text.status === "ready" && unlocated.length > 0 && (
            <div className="mt-8 border-t border-line pt-5 lg:hidden">
              <p className="mb-3 text-[13px] font-medium text-muted">以下建議未在原文中找到完全相符的句子</p>
              <div className="flex flex-col gap-2.5">
                {unlocated.map((i) => (
                  <NoteCard key={i.id} item={i} located={false} anchor={false} selected={selectedId === i.id} onSelect={() => onSelect(i.id)} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 桌機註解欄 */}
      <aside
        aria-label="修訂註解"
        className="hidden w-[360px] shrink-0 flex-col gap-2.5 lg:sticky lg:top-[72px] lg:flex lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto lg:pr-1"
      >
        {analyzing ? (
          <p className="rounded-lg border border-line bg-subtle px-4 py-3 text-[14px] text-muted">
            AI 正在逐句分析，完成後會在原文上標出問題，並在這裡列出說明。
          </p>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-line bg-subtle px-4 py-3 text-[14px] text-muted">這個面向沒有發現明顯問題。</p>
        ) : (
          [...located, ...unlocated].map((i) => (
            <NoteCard
              key={i.id}
              item={i}
              located={ranges.has(i.id)}
              selected={selectedId === i.id}
              onSelect={() => selectFromNote(i.id)}
            />
          ))
        )}
      </aside>
    </div>
  );
}

function Line({
  page,
  index,
  text,
  gapBefore,
  emphasis,
  items,
  ranges,
  selectedId,
  onSelect,
}: {
  page: number;
  index: number;
  text: string;
  gapBefore: boolean;
  emphasis: boolean;
  items: Item[];
  ranges: Map<string, Range>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  // 這一行裡被引用的字元：同一組建議的連續字元合成一段
  const chars = [...text];
  const segments: { text: string; ids: string[] }[] = [];
  chars.forEach((c, ch) => {
    const pos = { page, line: index, ch };
    const ids = items
      .filter((i) => {
        const r = ranges.get(i.id)!;
        return cmp(r.start, pos) <= 0 && cmp(pos, r.end) <= 0;
      })
      .map((i) => i.id);
    const last = segments[segments.length - 1];
    if (last && last.ids.join() === ids.join()) last.text += c;
    else segments.push({ text: c, ids });
  });

  const endingHere = items.filter((i) => {
    const r = ranges.get(i.id)!;
    return r.end.page === page && r.end.line === index;
  });

  return (
    <>
      <p
        className={`m-0 break-words ${gapBefore ? "mt-4" : ""} ${
          emphasis ? "text-[17px] font-semibold leading-relaxed text-text" : "text-[15px] leading-[2] text-text-2"
        }`}
      >
        {segments.map((s, k) =>
          s.ids.length ? (
            <del
              key={k}
              className={`decoration-[1.5px] ${
                s.ids.includes(selectedId ?? "") ? "bg-danger-50 text-danger" : "text-danger/90"
              }`}
            >
              {s.text}
            </del>
          ) : (
            <span key={k}>{s.text}</span>
          ),
        )}
      </p>
      {endingHere.map((i) => {
        const selected = selectedId === i.id;
        return (
          <div key={i.id} className="my-1">
            <button
              id={`ins-${i.id}`}
              type="button"
              onClick={() => onSelect(i.id)}
              aria-pressed={selected}
              aria-label={`第 ${i.n} 條建議的改寫：${i.rewrite}`}
              className={`block w-full scroll-mt-40 rounded-sm px-1.5 py-0.5 text-left text-[15px] leading-[1.9] transition-colors duration-150 ${
                selected ? "bg-indigo-50 ring-2 ring-indigo" : "hover:bg-indigo-50/60"
              }`}
            >
              <ins className="border-b-2 border-indigo bg-indigo-50 text-indigo-hover no-underline">{i.rewrite}</ins>
              <sup className="ml-0.5 font-semibold text-indigo">{i.n}</sup>
            </button>
            {/* 手機：選中的註解直接接在改寫下方 */}
            {selected && (
              <div className="mt-2 lg:hidden">
                <NoteCard item={i} located selected anchor={false} onSelect={() => onSelect(i.id)} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function DocSkeleton() {
  return (
    <div aria-label="正在讀取履歷文字" role="status" className="flex flex-col gap-3">
      <div className="h-5 w-40 rounded bg-canvas" />
      <div className="h-3.5 w-56 rounded bg-canvas" />
      {[92, 80, 88, 64, 90, 76, 84, 58, 86, 70].map((w, i) => (
        <div key={i} className={`h-3.5 rounded bg-canvas ${i === 3 ? "mt-4" : ""}`} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
