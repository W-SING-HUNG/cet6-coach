import { z } from "zod";
import { isISODate } from "@/lib/date";
import { RECALL_WORD_LIMIT } from "@/domain/review-deck";

/**
 * 校验 schema。所有用户输入在进入 service 层之前必须经过这里。
 * 不依赖任何框架，因此脚本、测试与 Server Action 共用同一套规则。
 */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式必须是 YYYY-MM-DD")
  .refine(isISODate, "日期无效");

const weeklyRestDay = z.number().int().min(0).max(6).nullable().optional();

export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1, "请填写称呼").max(40, "称呼过长"),
  examName: z.string().trim().min(1).max(60).default("CET-6 2026-12"),
  examDate: isoDate,
  examCountdownPaused: z.boolean().optional(),
  weeklyRestDay,
  targetScore: z.coerce
    .number()
    .int("目标分数必须是整数")
    .min(220, "目标分数请填写 220 到 710 之间的整数。")
    .max(710, "CET-6 总分上限为 710"),
  weekdayMinutes: z.coerce
    .number()
    .int()
    .min(0, "不能为负数")
    .max(600, "单日学习时间上限为 600 分钟"),
  weekendMinutes: z.coerce.number().int().min(0).max(600, "单日学习时间上限为 600 分钟"),
});

export type OnboardingFormValues = z.input<typeof onboardingSchema>;

export const diagnosticAnswerSchema = z.object({
  itemId: z.string().min(1),
  dimension: z.enum(["vocabulary", "listening", "reading", "writing", "translation"]),
  choiceId: z.string().nullable(),
  text: z.string().nullable(),
  skipped: z.boolean(),
});

export const diagnosticSubmissionSchema = z.object({
  answers: z.array(diagnosticAnswerSchema).min(1, "没有任何作答"),
});

export const taskSubmissionSchema = z.object({
  taskId: z.string().min(1),
  /** 客观题作答 */
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        choiceId: z.string().nullable(),
      }),
    )
    .default([]),
  /** 主观题作答 */
  writing: z.string().default(""),
  /** 复习任务勾选 */
  reviewedItemIds: z.array(z.string()).default([]),
  /** 仅用于本次安排下一次复习，不保存填词原文。 */
  recallWords: z.array(z.object({
    id: z.string().min(1),
    dueOn: isoDate,
    word: z.string().max(RECALL_WORD_LIMIT, "请只填写空缺的单词。"),
  })).optional(),
  /** 实际用时（分钟），由前端计时得出；缺失时用估算值 */
  elapsedMinutes: z.coerce.number().int().min(1).max(600).optional(),
});

export type TaskSubmission = z.infer<typeof taskSubmissionSchema>;

export const settingsGoalSchema = z.object({
  examName: z.string().trim().min(1).max(60),
  examDate: isoDate,
  targetScore: z.coerce.number().int().min(220).max(710),
  examCountdownPaused: z.boolean().optional(),
});

export const settingsPreferencesSchema = z.object({
  weekdayMinutes: z.coerce.number().int().min(0).max(600),
  weekendMinutes: z.coerce.number().int().min(0).max(600),
  weeklyRestDay,
  restDates: z.array(isoDate).transform((dates) => [...new Set(dates)].sort()).optional(),
});

export const availableMinutesSchema = z
  .number()
  .int()
  .min(0, "不能为负数")
  .max(600, "单日上限 600 分钟");

/** Only display instructions meant for learners, including when the browser sent the wrong type. */
export function firstIssueMessage(error: z.ZodError): string {
  const first = error.issues[0];
  switch (first?.path[0]) {
    case "displayName": return "请填写称呼，最多 40 个字符。";
    case "examName": return "请填写考试名称，最多 60 个字符。";
    case "examDate": return "请选择有效的考试日期。";
    case "targetScore": return "目标分数请填写 220 到 710 之间的整数。";
    case "weekdayMinutes":
    case "weekendMinutes": return "学习时间请填写 0 到 600 之间的整数。";
    case "restDates": return "请选择有效的休息日期。";
    case "weeklyRestDay": return "请重新选择每周固定休息日。";
    default: return "请核对输入后再试。";
  }
}
