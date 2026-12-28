"use client";

import { sessionArgs } from "@/lib/study-session";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock3, UserRound } from "lucide-react";
import { TargetScoreField } from "@/components/target-score-field";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { submitOnboardingAction } from "@/app/actions";
import { onboardingSchema, type OnboardingFormValues } from "@/lib/validation";
import { DEFAULT_ONBOARDING } from "@/services/onboarding";
import { DEFAULT_WEEKLY_REST_DAY } from "@/domain/study-availability";
import type { ExamGoal, LearnerProfile } from "@/domain/models";
import { StudyTimeFields } from "@/components/study-time-fields";
import styles from "./welcome.module.css";

export function OnboardingForm({
  existing,
  existingGoal,
  today,
  diagnosticMinutes,
  includesListening,
  itemCount,
}: {
  existing: LearnerProfile | null;
  existingGoal: ExamGoal | null;
  today: string;
  diagnosticMinutes: number;
  includesListening: boolean;
  itemCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [displayName, setDisplayName] = useState(existing?.displayName ?? DEFAULT_ONBOARDING.displayName);
  const upcomingDate = existingGoal && !existing?.preferences.examCountdownPaused && existingGoal.examDate >= today
    ? existingGoal.examDate
    : "";
  const [examDate, setExamDate] = useState(upcomingDate);
  const [dateScheduled, setDateScheduled] = useState(upcomingDate !== "");
  const [targetScore, setTargetScore] = useState(
    String(existingGoal?.targetScore ?? DEFAULT_ONBOARDING.targetScore),
  );
  const [weekday, setWeekday] = useState(
    existing?.preferences.weekdayMinutes ?? DEFAULT_ONBOARDING.weekdayMinutes,
  );
  const [weekend, setWeekend] = useState(
    existing?.preferences.weekendMinutes ?? DEFAULT_ONBOARDING.weekendMinutes,
  );

  const [weeklyRestDay, setWeeklyRestDay] = useState(existing?.preferences.weeklyRestDay === undefined
    ? DEFAULT_WEEKLY_REST_DAY : existing.preferences.weeklyRestDay);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setServerError(null);
    setFieldErrors({});

    const values: OnboardingFormValues = {
      displayName,
      examName: existingGoal?.examName ?? "大学英语六级（CET-6）",
      // 旧版目标记录要求保留一个日期，长期备考时不以它排冲刺计划。
      examDate: dateScheduled ? examDate : existingGoal?.examDate ?? DEFAULT_ONBOARDING.examDate,
      examCountdownPaused: !dateScheduled,
      targetScore,
      weekdayMinutes: weekday,
      weekendMinutes: weekend,
      weeklyRestDay,
    };

    const parsed = onboardingSchema.safeParse(values);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      const first = String(parsed.error.issues[0].path[0]);
      const target = event.currentTarget.querySelector<HTMLInputElement>("#" + first);
      if (target) target.focus();
      else setServerError(parsed.error.issues[0].message);
      return;
    }

    startTransition(async () => {
      try {
        const result = await submitOnboardingAction(values, ...sessionArgs());
        if (!result.ok) {
          setServerError(result.error);
          return;
        }
        router.push("/diagnostic");
      } catch {
        setServerError("暂时无法确认保存结果。请确认程序仍在运行后再试。");
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className={styles.form}>
      <fieldset disabled={pending} className="min-w-0">
        <legend className={styles.legend}>下一场考试</legend>
        <div className={styles.dates}>
          {[false, true].map((scheduled) => (
            <label key={String(scheduled)}>
              <input
                type="radio"
                name="examSchedule"
                checked={scheduled === dateScheduled}
                onChange={() => setDateScheduled(scheduled)}
              />
              {scheduled ? "已确定考试日期" : "先学习，日期待定"}
            </label>
          ))}
        </div>
        {dateScheduled && (
          <Field className="reveal mt-3" label="考试日期" htmlFor="examDate" error={fieldErrors.examDate}>
            <Input
              id="examDate"
              type="date"
              min={today}
              required
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
            />
          </Field>
        )}
      </fieldset>

      <div className={styles.identity}>
        <Field label="称呼" htmlFor="displayName" error={fieldErrors.displayName}>
          <div className="relative">
            <UserRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-content-faint" aria-hidden />
            <Input
              className="pl-9"
              id="displayName"
              required
              maxLength={40}
              disabled={pending}
              aria-invalid={!!fieldErrors.displayName}
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (fieldErrors.displayName) setFieldErrors(prev => ({ ...prev, displayName: "" }));
              }}
              autoComplete="nickname"
            />
          </div>
        </Field>
        <TargetScoreField disabled={pending} id="targetScore" value={targetScore} compact onChange={setTargetScore} error={fieldErrors.targetScore} />
      </div>

      <StudyTimeFields weekday={weekday} weekend={weekend} disabled={pending}
        weeklyRestDay={weeklyRestDay} onWeeklyRestDayChange={setWeeklyRestDay}
        onWeekdayChange={setWeekday} onWeekendChange={setWeekend} />

      {serverError && <Notice tone="danger" title="无法保存">{serverError}</Notice>}
      <div className={styles.submit}>
        <Button type="submit" size="lg" block loading={pending} loadingText="保存中…">
          开始诊断 <ArrowRight className="size-5" aria-hidden />
        </Button>
        <p className={styles.hint}>
          <Clock3 aria-hidden /> 共 {itemCount} 题，约 {diagnosticMinutes} 分钟，可跳过{!includesListening && "。听力另练"}
        </p>
      </div>
    </form>
  );
}
