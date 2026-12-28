/**
 * 前後端共用的履歷分析結構。
 * - API 用 AnalysisSchema 要求 OpenAI 以 Structured Outputs 回傳（strict JSON schema）
 * - 前端用同一份型別渲染，結構固定，不需要猜欄位
 */
import { z } from "zod";

/** 職缺類型：前端下拉選單與 API 驗證共用 */
export const JOB_TYPES = [
  { id: "software-engineer", label: "軟體工程師" },
  { id: "data", label: "資料分析 / 資料科學" },
  { id: "product-manager", label: "產品經理" },
  { id: "design", label: "UI / UX 設計" },
  { id: "marketing", label: "行銷" },
  { id: "sales", label: "業務" },
  { id: "hr", label: "人資" },
  { id: "finance", label: "財務 / 會計" },
  { id: "project-manager", label: "專案管理" },
  { id: "other", label: "其他" },
] as const;

export type JobTypeId = (typeof JOB_TYPES)[number]["id"];

export function findJobType(id: string) {
  return JOB_TYPES.find((j) => j.id === id);
}

/** 分析面向：固定五個，順序即前端顯示順序 */
export const CATEGORIES = [
  { id: "impact", label: "成果與量化", hint: "是否寫出具體成果、數字與影響力" },
  { id: "relevance", label: "職缺相關性", hint: "經歷與技能是否貼合目標職缺" },
  { id: "clarity", label: "表達清晰度", hint: "句子是否精簡、主動、易讀" },
  { id: "keywords", label: "關鍵字與技能", hint: "是否涵蓋該職缺常見關鍵字（ATS）" },
  { id: "structure", label: "結構與格式", hint: "段落安排、資訊順序與一致性" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export const SuggestionSchema = z.object({
  /** 履歷中的原句，逐字引用 */
  quote: z.string(),
  /** 這句話的問題 */
  problem: z.string(),
  /** 怎麼改（方向說明） */
  suggestion: z.string(),
  /** 改寫範例（可直接替換原句） */
  rewrite: z.string(),
  severity: z.enum(["high", "medium", "low"]),
});

export const AnalysisSchema = z.object({
  /** 整體評語，2～4 句 */
  summary: z.string(),
  /** 每個面向一個陣列；沒有問題時為空陣列 */
  categories: z.object({
    impact: z.array(SuggestionSchema),
    relevance: z.array(SuggestionSchema),
    clarity: z.array(SuggestionSchema),
    keywords: z.array(SuggestionSchema),
    structure: z.array(SuggestionSchema),
  }),
});

export type Suggestion = z.infer<typeof SuggestionSchema>;
export type Severity = Suggestion["severity"];
export type Analysis = z.infer<typeof AnalysisSchema>;

/** API 錯誤代碼 */
export type AnalyzeErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_API_KEY"
  | "INVALID_REQUEST"
  | "INVALID_FILE"
  | "FILE_TOO_LARGE"
  | "RATE_LIMITED"
  | "MODEL_REFUSED"
  | "UPSTREAM_ERROR";

/** POST /api/analyze 的回應格式（成功與失敗都固定） */
export type AnalyzeResponse =
  | { ok: true; data: Analysis }
  | { ok: false; error: { code: AnalyzeErrorCode; message: string } };

/** 上傳限制 */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

/** 前端把金鑰放在這個 header 送給 API */
export const API_KEY_HEADER = "x-openai-api-key";
