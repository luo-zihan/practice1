import { CATEGORIES, type Analysis, type CategoryId, type Severity, type Suggestion } from "./resume-analysis";
import type { PdfPage } from "./pdf-text";

/** 畫面用的建議：加上流水號與所屬面向 */
export type Item = Suggestion & { id: string; n: number; cat: CategoryId; catLabel: string };

export function flattenAnalysis(analysis: Analysis): Item[] {
  let n = 0;
  return CATEGORIES.flatMap((c) =>
    analysis.categories[c.id].map((s, i) => ({
      ...s,
      id: `${c.id}-${i}`,
      n: ++n,
      cat: c.id,
      catLabel: c.label,
    })),
  );
}

export const SEVERITY: Record<Severity, { label: string; dot: string; text: string }> = {
  high: { label: "優先修改", dot: "bg-danger-dot", text: "text-danger" },
  medium: { label: "建議修改", dot: "bg-warn-dot", text: "text-warn" },
  low: { label: "細節優化", dot: "bg-low-dot", text: "text-muted" },
};

/* ── 在原文中定位引用句 ──────────────────────────────────── */

/** 原文中一個字元的位置 */
type Pos = { page: number; line: number; ch: number };

/** 一條建議在原文中的範圍（含頭含尾） */
export type Range = { start: Pos; end: Pos };

/**
 * 正規化：全形半形統一（NFKC）、去掉所有空白。
 * PDF 抽出的文字常有多餘空白或全形標點，不正規化就比對不到。
 */
function buildIndex(pages: PdfPage[]) {
  let norm = "";
  const map: Pos[] = [];
  pages.forEach((lines, page) =>
    lines.forEach((l, line) => {
      [...l.text].forEach((c, ch) => {
        for (const nc of c.normalize("NFKC").replace(/\s/g, "")) {
          norm += nc;
          map.push({ page, line, ch });
        }
      });
    }),
  );
  return { norm, map };
}

const normalize = (s: string) => s.normalize("NFKC").replace(/\s/g, "");

export function locateQuotes(pages: PdfPage[], items: Item[]): Map<string, Range> {
  const { norm, map } = buildIndex(pages);
  const found = new Map<string, Range>();

  for (const item of items) {
    const q = normalize(item.quote);
    if (q.length < 2) continue;

    let s = norm.indexOf(q);
    let e = s >= 0 ? s + q.length - 1 : -1;

    // 模型偶爾會微調中間幾個字：改用頭尾各一段來定位
    if (s < 0 && q.length >= 16) {
      const head = q.slice(0, 10);
      const tail = q.slice(-8);
      const hs = norm.indexOf(head);
      if (hs >= 0) {
        const te = norm.indexOf(tail, hs + head.length);
        if (te >= 0 && te - hs < q.length * 1.6) {
          s = hs;
          e = te + tail.length - 1;
        }
      }
    }

    if (s >= 0 && e >= s) found.set(item.id, { start: map[s], end: map[e] });
  }
  return found;
}

/** 比較兩個位置的先後 */
export function cmp(a: Pos, b: Pos) {
  return a.page - b.page || a.line - b.line || a.ch - b.ch;
}
