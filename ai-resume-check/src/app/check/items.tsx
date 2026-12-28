import CopyButton from "@/components/copy-button";
import { SEVERITY, type Item } from "@/lib/suggestions";

export function SeverityLabel({ item, withCat = true }: { item: Item; withCat?: boolean }) {
  const sev = SEVERITY[item.severity];
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${sev.dot}`} />
      <span className="font-medium text-text">{sev.label}</span>
      {withCat && <span className="text-muted">· {item.catLabel}</span>}
    </span>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[12px] font-medium text-muted">{label}</div>
      <div className="mt-0.5 text-[14px] leading-relaxed text-text-2">{children}</div>
    </div>
  );
}

function Rewrite({ text }: { text: string }) {
  return (
    <div className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-indigo-hover">改寫</span>
        <CopyButton text={text} />
      </div>
      <p className="mt-1 text-[14px] font-medium leading-relaxed text-text">{text}</p>
    </div>
  );
}

/** 修訂文件旁的註解卡 */
export function NoteCard({
  item,
  selected,
  located,
  onSelect,
  anchor = true,
}: {
  item: Item;
  selected: boolean;
  located: boolean;
  onSelect: () => void;
  /** 只有桌機註解欄那一份帶 id，供捲動定位；手機的副本不帶，避免重複 id */
  anchor?: boolean;
}) {
  return (
    <article
      id={anchor ? `note-${item.id}` : undefined}
      className={`rounded-lg border bg-bg transition-colors duration-150 ${
        selected ? "border-indigo ring-3 ring-indigo-50" : "border-line hover:border-line-strong"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex w-full items-center justify-between gap-2 rounded-t-lg px-3.5 pt-3 text-left"
      >
        <span className="flex items-center gap-2">
          <span className="font-semibold tabular-nums text-indigo">{item.n}</span>
          <SeverityLabel item={item} />
        </span>
        {!located && <span className="text-[12px] text-muted">未在原文定位</span>}
      </button>
      <div className="flex flex-col gap-2 px-3.5 pb-3.5 pt-2">
        {!located && <Field label="原句">{item.quote}</Field>}
        <Field label="問題">{item.problem}</Field>
        <Field label="改法">{item.suggestion}</Field>
        {(selected || !located) && <Rewrite text={item.rewrite} />}
      </div>
    </article>
  );
}

/** 問題清單右側的完整詳情 */
export function ItemDetail({
  item,
  total,
  onPrev,
  onNext,
  onShowInDoc,
}: {
  item: Item;
  total: number;
  onPrev?: () => void;
  onNext?: () => void;
  onShowInDoc?: () => void;
}) {
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <SeverityLabel item={item} />
        <span className="text-[13px] tabular-nums text-muted">
          {item.n} / {total}
        </span>
      </div>
      <div>
        <div className="text-[12px] font-medium text-muted">原句</div>
        <p className="mt-1 rounded-md border border-danger-200 bg-danger-50 px-3 py-2.5 text-[14px] leading-relaxed text-text">
          {item.quote}
        </p>
      </div>
      <Rewrite text={item.rewrite} />
      <Field label="問題">{item.problem}</Field>
      <Field label="改法">{item.suggestion}</Field>
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          onClick={onPrev}
          disabled={!onPrev}
          className="h-8 rounded-md border border-line-strong px-3 text-[13px] font-medium text-text hover:bg-subtle disabled:text-faint disabled:hover:bg-bg"
        >
          上一條
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={!onNext}
          className="h-8 rounded-md border border-line-strong px-3 text-[13px] font-medium text-text hover:bg-subtle disabled:text-faint disabled:hover:bg-bg"
        >
          下一條
        </button>
        {onShowInDoc && (
          <button
            type="button"
            onClick={onShowInDoc}
            className="h-8 rounded-md px-3 text-[13px] font-medium text-indigo hover:bg-indigo-50"
          >
            在原文中查看
          </button>
        )}
      </div>
    </div>
  );
}
