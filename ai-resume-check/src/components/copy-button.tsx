"use client";

import { useState } from "react";

export default function CopyButton({ text, label = "複製" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // 剪貼簿不可用（非 HTTPS 或權限被拒）時靜默失敗
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex h-7 shrink-0 items-center rounded-md border border-indigo-200 bg-bg px-2.5 text-[13px] font-medium text-indigo-hover transition-colors duration-150 hover:bg-indigo-50"
    >
      <span aria-live="polite">{copied ? "已複製" : label}</span>
    </button>
  );
}
