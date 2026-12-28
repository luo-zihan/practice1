"use client";

import { use, useState } from "react";
import { browser } from "react-dom";
import { useRouter } from "next/navigation";
import { clearStoredKey, readStoredKey, writeStoredKey } from "@/lib/api-key-storage";
import { startAnalysis, useCheckStore } from "@/lib/check-store";
import { JOB_TYPES, MAX_PDF_BYTES } from "@/lib/resume-analysis";
import { btnGhost, btnPrimaryLg, btnSecondary, fieldLabel, input, link } from "./ui";

function maskKey(key: string): string {
  if (key.length <= 10) return "•".repeat(key.length);
  return `${key.slice(0, 5)}…${key.slice(-4)}`;
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 開始健檢：金鑰、履歷 PDF、目標職缺。首頁與 /check 共用。 */
export default function StartPanel({ navigate = false }: { navigate?: boolean }) {
  // 金鑰從 localStorage 讀取，伺服器上無法取得，所以只在瀏覽器端渲染
  use(browser("The OpenAI API key is read from localStorage."));

  const router = useRouter();
  const store = useCheckStore();
  const [apiKey, setApiKey] = useState(readStoredKey);
  const [draftKey, setDraftKey] = useState("");
  const [keyError, setKeyError] = useState("");
  const [file, setFile] = useState<File | null>(store.file);
  const [jobType, setJobType] = useState(store.jobType);
  const [error, setError] = useState(store.status === "error" ? store.error : "");

  function handleSaveKey() {
    const key = draftKey.trim();
    if (!key) return setKeyError("請先貼上金鑰");
    if (!key.startsWith("sk-")) return setKeyError("OpenAI 金鑰通常以 sk- 開頭，請確認是否貼對");
    setApiKey(key);
    setDraftKey("");
    setKeyError(
      writeStoredKey(key)
        ? ""
        : "瀏覽器無法儲存（可能是無痕模式或封鎖了網站資料），這次仍可使用，但下次需要重貼",
    );
  }

  function handleClearKey() {
    clearStoredKey();
    setApiKey("");
    setKeyError("");
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null;
    setError("");
    if (picked && picked.size > MAX_PDF_BYTES) {
      setError(`檔案超過 ${MAX_PDF_BYTES / 1024 / 1024} MB 上限`);
      setFile(null);
      event.target.value = "";
      return;
    }
    setFile(picked);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiKey) return setError("請先設定 OpenAI API Key");
    if (!file) return setError("請上傳履歷 PDF");
    if (!jobType) return setError("請選擇職缺類型");
    setError("");
    void startAnalysis(apiKey, file, jobType);
    if (navigate) router.push("/check");
  }

  const canSubmit = Boolean(apiKey && file && jobType);

  return (
    <div className="rounded-lg border border-line bg-bg p-5 text-text shadow-raised sm:p-6">
      <h2 className="text-base font-semibold">開始健檢</h2>

      {/* 金鑰：獨立於表單，避免 Enter 誤送出分析 */}
      <div className="mt-4">
        <span className={fieldLabel} id="key-label">
          OpenAI API Key
        </span>
        {apiKey ? (
          <div className="flex h-10 items-center justify-between gap-3 rounded-md border border-line bg-subtle px-3">
            <code className="truncate font-mono text-[13px] text-text-2" aria-labelledby="key-label">
              {maskKey(apiKey)}
            </code>
            <button type="button" onClick={handleClearKey} className={btnGhost}>
              清除
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              type="password"
              value={draftKey}
              onChange={(e) => {
                setDraftKey(e.target.value);
                setKeyError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSaveKey();
                }
              }}
              placeholder="sk-..."
              autoComplete="off"
              spellCheck={false}
              aria-labelledby="key-label"
              aria-invalid={Boolean(keyError)}
              aria-describedby="key-note"
              className={`${input} min-w-0 font-mono text-[14px]`}
            />
            <button type="button" onClick={handleSaveKey} className={`${btnSecondary} h-10`}>
              儲存
            </button>
          </div>
        )}
        {keyError && (
          <p role="alert" className="mt-1.5 text-[13px] text-danger">
            {keyError}
          </p>
        )}
        <p id="key-note" className="mt-1.5 text-[13px] text-muted">
          只存在你的瀏覽器，分析時經伺服器轉交 OpenAI，不保存也不記錄。
          <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className={link}>
            申請金鑰
          </a>
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
        <div>
          <span className={fieldLabel} id="file-label">
            履歷 PDF
          </span>
          <label className="flex h-11 cursor-pointer items-center gap-3 rounded-md border border-dashed border-line-strong px-3 transition-colors duration-150 hover:border-indigo hover:bg-indigo-50/40 has-focus-visible:border-indigo has-focus-visible:outline-2 has-focus-visible:outline-indigo">
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              aria-labelledby="file-label"
              className="sr-only"
            />
            <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] shrink-0 text-indigo" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {file ? (
              <span className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                <span className="truncate text-text">{file.name}</span>
                <span className="shrink-0 text-[13px] text-muted">{formatSize(file.size)}</span>
              </span>
            ) : (
              <span className="text-text-2">
                選擇檔案<span className="text-muted">（最大 {MAX_PDF_BYTES / 1024 / 1024} MB）</span>
              </span>
            )}
          </label>
        </div>

        <div>
          <label htmlFor="job-type" className={fieldLabel}>
            目標職缺
          </label>
          <select
            id="job-type"
            value={jobType}
            onChange={(e) => {
              setJobType(e.target.value);
              setError("");
            }}
            className={`${input} appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='%235d6675'%3E%3Cpath d='M5.5 7.5 10 12l4.5-4.5'/%3E%3C/svg%3E")] bg-[length:18px] bg-[right_10px_center] bg-no-repeat pr-9`}
          >
            <option value="" disabled>
              請選擇職缺類型
            </option>
            {JOB_TYPES.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-danger-200 bg-danger-50 px-3 py-2 text-[14px] text-danger">
            {error}
          </p>
        )}

        <button type="submit" disabled={!canSubmit} className={`${btnPrimaryLg} w-full`}>
          分析履歷
        </button>
        {!canSubmit && <p className="-mt-2 text-center text-[13px] text-muted">設定金鑰、選擇 PDF 與職缺後即可分析</p>}
      </form>
    </div>
  );
}

export function StartPanelSkeleton() {
  return (
    <div className="rounded-lg border border-line bg-bg p-5 shadow-raised sm:p-6" aria-hidden>
      <div className="h-5 w-24 rounded bg-canvas" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="mt-5">
          <div className="h-3.5 w-28 rounded bg-canvas" />
          <div className="mt-2 h-10 rounded-md bg-canvas" />
        </div>
      ))}
      <div className="mt-6 h-11 rounded-md bg-canvas" />
    </div>
  );
}
