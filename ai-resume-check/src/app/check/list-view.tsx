"use client";

import type { Item } from "@/lib/suggestions";
import { ItemDetail, SeverityLabel } from "./items";

type Props = {
  items: Item[];
  total: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  canShowInDoc: (id: string) => boolean;
  onShowInDoc: (id: string) => void;
};

/** 問題清單：左側清單，右側詳情（手機上詳情展開在選中那一列下方） */
export default function ListView({ items, total, selectedId, onSelect, canShowInDoc, onShowInDoc }: Props) {
  if (items.length === 0) {
    return <p className="rounded-lg border border-line bg-subtle px-4 py-3 text-[14px] text-muted">這個面向沒有發現明顯問題。</p>;
  }

  const index = Math.max(0, items.findIndex((i) => i.id === selectedId));
  const current = items[index];
  const detail = (
    <ItemDetail
      item={current}
      total={total}
      onPrev={index > 0 ? () => onSelect(items[index - 1].id) : undefined}
      onNext={index < items.length - 1 ? () => onSelect(items[index + 1].id) : undefined}
      onShowInDoc={canShowInDoc(current.id) ? () => onShowInDoc(current.id) : undefined}
    />
  );

  return (
    <div className="overflow-hidden rounded-lg border border-line lg:flex">
      <div className="min-w-0 lg:flex-[1.2] lg:border-r lg:border-line">
        <div className="hidden grid-cols-[104px_120px_minmax(0,1fr)] gap-3 border-b border-line bg-subtle px-4 py-2 text-[12px] font-medium text-muted sm:grid">
          <span>嚴重度</span>
          <span>面向</span>
          <span>原句</span>
        </div>
        <ul>
          {items.map((i) => {
            const selected = i.id === current.id;
            return (
              <li key={i.id} className="border-b border-line last:border-b-0">
                <button
                  type="button"
                  onClick={() => onSelect(i.id)}
                  aria-pressed={selected}
                  className={`grid w-full gap-x-3 gap-y-0.5 px-4 py-3 text-left transition-colors duration-150 sm:grid-cols-[104px_120px_minmax(0,1fr)] ${
                    selected ? "bg-indigo-50 shadow-[inset_2px_0_0_var(--indigo)]" : "hover:bg-subtle"
                  }`}
                >
                  <SeverityLabel item={i} withCat={false} />
                  <span className="text-[13px] text-muted sm:text-[14px]">{i.catLabel}</span>
                  <span className="truncate text-[14px] text-text-2">{i.quote}</span>
                </button>
                {selected && <div className="border-t border-line bg-bg p-4 lg:hidden">{detail}</div>}
              </li>
            );
          })}
        </ul>
      </div>
      <section aria-label="建議詳情" className="hidden min-w-0 p-5 lg:block lg:flex-1">
        {detail}
      </section>
    </div>
  );
}
