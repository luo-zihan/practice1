import { Suspense } from "react";
import { LandingHeader, SiteFooter } from "@/components/site-chrome";
import StartPanel, { StartPanelSkeleton } from "@/components/start-panel";
import { CATEGORIES, JOB_TYPES, MAX_PDF_BYTES } from "@/lib/resume-analysis";

// 報告範例（示意資料，頁面上會標明）
const SAMPLE = [
  {
    n: 1,
    dot: "bg-danger-dot",
    sev: "優先修改",
    cat: "成果與量化",
    quote: "負責公司官網的日常維護與功能更新。",
    rewrite: "主導官網前端重構，導入圖片延遲載入與快取，首頁載入時間縮短 [X]%。",
    problem: "只寫了職責，看不出成果與影響。",
  },
  {
    n: 2,
    dot: "bg-warn-dot",
    sev: "建議修改",
    cat: "表達清晰度",
    quote: "協助團隊完成多項專案，表現良好，獲得主管肯定。",
    rewrite: "參與 [X] 項跨部門專案，負責 [具體職責]，均於期限內交付。",
    problem: "「表現良好」是主觀評價，改寫成具體的職責與交付結果。",
  },
];

const FAQ = [
  { q: "要付費嗎？", a: "我們不收費，但分析會使用你的 OpenAI API 額度，費用由 OpenAI 依實際用量計算。" },
  { q: "需要註冊嗎？", a: "不需要。貼上 OpenAI API Key 即可開始，金鑰只存在你的瀏覽器。" },
  {
    q: "支援什麼檔案？",
    a: `PDF，最大 ${MAX_PDF_BYTES / 1024 / 1024} MB。文字可選取的 PDF 能在原文上標出問題；掃描圖片仍可用問題清單檢視。`,
  },
  { q: "會捏造經歷或數字嗎？", a: "不會。改寫只使用履歷裡已有的事實，需要補的數字會以 [X] 等佔位符標示。" },
];

export default function Home() {
  return (
    <>
      <LandingHeader />
      <main className="flex-1">
        {/* 石墨深色區：價值主張＋操作入口 */}
        <div className="bg-graphite text-on-graphite">
          <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-14 lg:pb-16 lg:pt-14">
            <div className="min-w-0">
              <h1 className="text-[30px] font-semibold leading-[1.3] text-white sm:text-[38px]">
                履歷的每一個問題，
                <br />
                都有對應的改寫
              </h1>
              <p className="mt-4 max-w-[30em] text-[16px] text-on-graphite-muted sm:text-[17px]">
                上傳履歷 PDF、選擇目標職缺。AI 會直接在原文上標出問題句，說明原因，並提供可複製替換的改寫。
              </p>
              <dl className="mt-8 grid max-w-md grid-cols-3 gap-4">
                <div>
                  <dt className="text-[13px] text-on-graphite-muted">檢查面向</dt>
                  <dd className="text-[22px] font-semibold text-white">{CATEGORIES.length}</dd>
                </div>
                <div>
                  <dt className="text-[13px] text-on-graphite-muted">職缺類型</dt>
                  <dd className="text-[22px] font-semibold text-white">{JOB_TYPES.length}</dd>
                </div>
                <div>
                  <dt className="text-[13px] text-on-graphite-muted">檔案上限</dt>
                  <dd className="text-[22px] font-semibold text-white">{MAX_PDF_BYTES / 1024 / 1024} MB</dd>
                </div>
              </dl>
            </div>
            <Suspense fallback={<StartPanelSkeleton />}>
              <StartPanel navigate />
            </Suspense>
          </section>
        </div>

        {/* 報告範例：修訂文件＋註解 */}
        <section id="sample" className="scroll-mt-4 border-b border-line">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-semibold">報告會直接標在你的履歷上</h2>
              <span className="text-[13px] text-muted">示意範例 · 應徵前端工程師</span>
            </div>
            <div className="mt-5 flex flex-col gap-4 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1 rounded-lg bg-canvas p-3 sm:p-5">
                <div className="rounded border border-line bg-bg px-5 py-6 shadow-panel sm:px-8">
                  <p className="text-[13px] font-semibold text-text-2">工作經歷 · ABC 科技｜前端工程師</p>
                  {SAMPLE.map((s) => (
                    <div key={s.n} className="mt-3 text-[15px] leading-[2]">
                      <del className="text-danger decoration-[1.5px]">{s.quote}</del>
                      <div>
                        <ins className="border-b-2 border-indigo bg-indigo-50 text-indigo-hover no-underline">
                          {s.rewrite}
                        </ins>
                        <sup className="ml-0.5 font-semibold text-indigo">{s.n}</sup>
                      </div>
                    </div>
                  ))}
                  <p className="mt-3 text-[15px] leading-[2] text-text-2">參與團隊 Code Review 與技術分享。</p>
                </div>
              </div>
              <div className="flex flex-col gap-2.5 lg:w-[360px]">
                {SAMPLE.map((s) => (
                  <div key={s.n} className="rounded-lg border border-line px-3.5 py-3">
                    <div className="flex items-center gap-2 text-[13px]">
                      <span className="font-semibold text-indigo">{s.n}</span>
                      <span aria-hidden className={`size-2 rounded-full ${s.dot}`} />
                      <span className="font-medium">{s.sev}</span>
                      <span className="text-muted">· {s.cat}</span>
                    </div>
                    <p className="mt-1.5 text-[14px] text-text-2">{s.problem}</p>
                  </div>
                ))}
                <p className="text-[13px] text-muted">也可以切換成問題清單，逐條檢視原句、改寫、問題與改法。</p>
              </div>
            </div>
          </div>
        </section>

        {/* 五個面向 */}
        <section className="border-b border-line bg-subtle">
          <div className="mx-auto grid max-w-6xl gap-x-8 gap-y-4 px-4 py-8 sm:grid-cols-2 sm:px-6 lg:grid-cols-5">
            {CATEGORIES.map((c) => (
              <div key={c.id}>
                <h3 className="text-[15px] font-semibold">{c.label}</h3>
                <p className="text-[14px] text-muted">{c.hint}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 資料與隱私 */}
        <section id="privacy" className="scroll-mt-4 border-b border-line">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-center">
            <div>
              <h2 className="text-xl font-semibold">金鑰與履歷不會被保存</h2>
              <p className="mt-2 text-text-2">
                金鑰只存在你的瀏覽器；履歷文字在你的瀏覽器中讀取，分析時由伺服器轉交 OpenAI，不寫入資料庫或紀錄，並要求
                OpenAI 不保存回應。
              </p>
            </div>
            <ol className="flex flex-col gap-2 text-[14px] sm:flex-row sm:items-center">
              {["你的瀏覽器", "我們的伺服器（只轉交）", "OpenAI"].map((s, i) => (
                <li key={s} className="flex items-center gap-2">
                  {i > 0 && (
                    <svg
                      aria-hidden
                      viewBox="0 0 16 16"
                      className="size-4 rotate-90 text-faint sm:rotate-0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <path d="M3 8h10m-4-4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                  <span className="rounded-md border border-line px-3 py-2">{s}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 常見問題 */}
        <section id="faq" className="scroll-mt-4">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <h2 className="text-xl font-semibold">常見問題</h2>
            <dl className="mt-5 grid gap-x-10 gap-y-5 md:grid-cols-2">
              {FAQ.map((f) => (
                <div key={f.q}>
                  <dt className="font-medium">{f.q}</dt>
                  <dd className="mt-1 text-[14px] text-text-2">{f.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
