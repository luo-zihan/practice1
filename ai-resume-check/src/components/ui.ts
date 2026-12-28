// 共用樣式：小圓角、清楚的狀態，只有顏色與邊框的過渡

const base =
  "inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed";

export const btnPrimary = `${base} h-10 px-4 bg-indigo text-white hover:bg-indigo-hover disabled:bg-line-strong disabled:text-white`;
export const btnPrimaryLg = `${base} h-11 px-5 bg-indigo text-white hover:bg-indigo-hover disabled:bg-line-strong disabled:text-white`;
export const btnSecondary = `${base} h-9 px-3.5 border border-line-strong bg-bg text-text hover:bg-subtle`;
export const btnGhost = `${base} h-8 px-2.5 text-[13px] text-muted hover:bg-subtle hover:text-text`;

export const input =
  "h-10 w-full rounded-md border border-line-strong bg-bg px-3 text-[15px] text-text outline-none transition-colors duration-150 placeholder:text-faint focus:border-indigo focus:ring-3 focus:ring-indigo-50";

export const fieldLabel = "mb-1.5 block text-[13px] font-medium text-text-2";

export const link = "font-medium text-indigo underline-offset-4 hover:underline";
