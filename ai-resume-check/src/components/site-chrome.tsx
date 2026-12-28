import Link from "next/link";

function Mark({ dark }: { dark: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid size-6 place-items-center rounded-[5px] text-[12px] font-semibold ${
        dark ? "border-[1.5px] border-indigo-300 text-indigo-200" : "bg-indigo text-white"
      }`}
    >
      履
    </span>
  );
}

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="履歷健檢 首頁">
      <Mark dark={dark} />
      <span className={`font-semibold ${dark ? "text-white" : "text-text"}`}>履歷健檢</span>
    </Link>
  );
}

/** 首頁：石墨深色頁首 */
export function LandingHeader() {
  return (
    <header className="border-b border-graphite-2 bg-graphite text-on-graphite">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo dark />
        <nav aria-label="主選單" className="flex items-center gap-5 text-sm">
          <a href="#sample" className="hidden text-on-graphite-muted hover:text-white sm:block">
            報告範例
          </a>
          <a href="#privacy" className="hidden text-on-graphite-muted hover:text-white sm:block">
            資料與隱私
          </a>
          <a href="#faq" className="text-on-graphite-muted hover:text-white">
            常見問題
          </a>
        </nav>
      </div>
    </header>
  );
}

/** 健檢頁：白色工具列式頁首 */
export function AppHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg">
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
        <Logo />
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <span>履歷健檢</span>
        <span>以你自己的 OpenAI API Key 運作，金鑰與履歷不會被保存。</span>
      </div>
    </footer>
  );
}
