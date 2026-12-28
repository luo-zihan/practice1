"use client";

/**
 * 在瀏覽器端用 pdf.js 取出履歷文字，只用來在畫面上顯示原文與標記問題句。
 * 文字不會送到任何地方；pdf.js 只在工作台需要時才載入。
 */

export type PdfLine = {
  text: string;
  /** 與上一行的距離明顯較大（段落之間） */
  gapBefore: boolean;
  /** 字級明顯大於內文（姓名、段落標題） */
  emphasis: boolean;
};

export type PdfPage = PdfLine[];

type RawLine = { text: string; y: number; size: number };

export async function extractPdfText(file: File): Promise<PdfPage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, cMapUrl: "/pdfjs/cmaps/", cMapPacked: true });
  const doc = await task.promise;

  const pages: RawLine[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const lines: RawLine[] = [];
    let current: RawLine | null = null;

    for (const item of content.items) {
      if (!("str" in item)) continue;
      const y = item.transform[5];
      const size = Math.abs(item.transform[3]) || item.height || 0;
      const sameLine = current && Math.abs(current.y - y) < Math.max(2, size * 0.5);

      if (!current || !sameLine) {
        if (current && current.text.trim()) lines.push(current);
        current = { text: "", y, size };
      }
      current.text += item.str;
      current.size = Math.max(current.size, size);

      if (item.hasEOL) {
        if (current.text.trim()) lines.push(current);
        current = null;
      }
    }
    if (current && current.text.trim()) lines.push(current);
    pages.push(lines);
    page.cleanup();
  }
  await task.destroy();

  // 以中位數字級判斷哪些行是標題，以行距判斷段落間隔
  const sizes = pages.flat().map((l) => l.size).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] || 10;

  return pages.map((lines) =>
    lines.map((l, i) => {
      const prev = lines[i - 1];
      const gap = prev ? Math.abs(prev.y - l.y) : 0;
      return {
        // 許多中文 PDF 會把「工、小、用」等字存成長得一樣的康熙部首相容字元（U+2E80–U+2FDF），
        // 逐字轉回標準漢字（一對一，不影響字元位置，也不會動到全形標點）
        text: l.text.replace(/\s+$/, "").replace(/[⺀-⿟]/g, (c) => c.normalize("NFKC")),
        gapBefore: i > 0 && gap > median * 2.6,
        emphasis: l.size > median * 1.25,
      };
    }),
  );
}
