import type { ReactNode } from 'react';
import './components.css';

/**
 * 首頁快速紀錄入口。summary 是「今日摘要」的輔助文字,不能取代按鈕名稱——
 * accessible name 一律是「名稱, 摘要」(名稱在前),不會只剩摘要。summary 沒有值時
 * accessible name 就只有名稱,不會念出空字串或 undefined。
 */
export function QuickRecordButton({
  icon, label, summary, onClick,
}: { icon: ReactNode; label: string; summary?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="quick-record-btn"
      onClick={onClick}
      aria-label={summary ? `${label}, ${summary}` : label}
    >
      <span className="quick-record-btn__icon" aria-hidden="true">{icon}</span>
      <span className="quick-record-btn__label" aria-hidden="true">{label}</span>
      {summary && <span className="quick-record-btn__summary" aria-hidden="true">{summary}</span>}
    </button>
  );
}
