"use client";

/**
 * 健檢流程的前端狀態：讓首頁的「開始健檢」面板與 /check 工作台共用同一份檔案與結果。
 * 呼叫 /api/analyze 的方式（FormData、金鑰 header、回應處理）與原本完全相同，只是搬到這裡。
 * 狀態只存在記憶體：重新整理頁面就會清空，履歷不會被寫進任何儲存空間。
 */
import { useSyncExternalStore } from "react";
import { API_KEY_HEADER, type Analysis, type AnalyzeResponse } from "./resume-analysis";

export type CheckStatus = "idle" | "analyzing" | "done" | "error";

export type CheckState = {
  status: CheckStatus;
  file: File | null;
  jobType: string;
  result: Analysis | null;
  error: string;
};

const INITIAL: CheckState = { status: "idle", file: null, jobType: "", result: null, error: "" };

let state: CheckState = INITIAL;
const listeners = new Set<() => void>();

function set(next: Partial<CheckState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCheckStore() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  );
}

export async function startAnalysis(apiKey: string, file: File, jobType: string) {
  set({ status: "analyzing", file, jobType, result: null, error: "" });

  const body = new FormData();
  body.append("file", file);
  body.append("jobType", jobType);

  try {
    const res = await fetch("/api/analyze", {
      method: "POST",
      headers: { [API_KEY_HEADER]: apiKey },
      body,
    });
    const json = (await res.json()) as AnalyzeResponse;
    if (json.ok) {
      set({ status: "done", result: json.data });
    } else {
      set({ status: "error", error: json.error.message });
    }
  } catch {
    set({ status: "error", error: "無法連線到伺服器，請稍後再試" });
  }
}

/** 換一份履歷：清掉檔案與結果，保留上次選的職缺 */
export function resetAnalysis() {
  set({ ...INITIAL, jobType: state.jobType });
}
