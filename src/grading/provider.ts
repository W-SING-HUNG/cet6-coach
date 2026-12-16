import type { DiagnosticDimension } from "@/domain/types";

export type GradingStatus = "ok" | "unavailable" | "error";

export interface GradingResult<T> {
  status: GradingStatus;
  /** 结果来源，UI 必须据此如实标注 */
  source: "local-stub" | "none";
  providerId: string;
  data: T | null;
  /** 面向用户的可读说明 */
  message: string;
}

export interface WritingGradingInput {
  prompt: string;
  essay: string;
  /** 字数要求，CET-6 作文通常 150–200 词 */
  minWords?: number;
  maxWords?: number;
}

export interface TranslationGradingInput {
  sourceText: string;
  referenceTranslation: string;
  userTranslation: string;
}

export interface DimensionFeedback {
  /** 0-1 */
  score: number;
  summary: string;
  /** 具体问题，每条对应一个可训练的点 */
  issues: Array<{
    label: string;
    detail: string;
    errorTag: string;
    severity: 1 | 2 | 3;
  }>;
  /** 可复用的改进建议 */
  suggestions: string[];
  /** 若由本地 stub 生成，UI 必须显示这个标记 */
  disclaimer?: string;
}

export interface ErrorExplanationInput {
  question: string;
  userAnswer: string;
  correctAnswer: string;
  dimension: DiagnosticDimension;
}

export interface GradingProvider {
  readonly id: string;
  /** 该 provider 当前是否可用（例如是否配置了 key）。 */
  isAvailable(): boolean;
  gradeWriting(input: WritingGradingInput): Promise<GradingResult<DimensionFeedback>>;
  gradeTranslation(input: TranslationGradingInput): Promise<GradingResult<DimensionFeedback>>;
  explainError(input: ErrorExplanationInput): Promise<GradingResult<string>>;
}

export const GRADING_METHOD = "根据本地规则检查结构和用词。";
export const LOCAL_SOURCE_LABEL = "本地规则自查";
