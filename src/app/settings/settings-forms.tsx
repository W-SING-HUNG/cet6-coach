"use client";

import { sessionArgs } from "@/lib/study-session";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SavedMark } from "@/components/ui/saved-mark";
import { CalendarClock, Plus, RotateCcw, Save, Target } from "lucide-react";
import { TargetScoreField } from "@/components/target-score-field";
import { Panel } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { updateGoalAction, updatePreferencesAction } from "@/app/actions";
import { settingsGoalSchema, settingsPreferencesSchema } from "@/lib/validation";
import { StudyTimeFields } from "@/components/study-time-fields";
import { formatDisplayDate, isISODate } from "@/lib/date";
import { DEFAULT_WEEKLY_REST_DAY } from "@/domain/study-availability";
import type { ExamGoal, LearnerProfile } from "@/domain/models";

const selectClassName = "h-10 w-full rounded-sm border border-edge-strong bg-surface-raised px-3 text-sm text-content focus:border-accent";
const restWeekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

/**
 * Settings 表单。
 *
 * 两组设置分开保存：改考试目标不该顺带重置学习时间。
 * 每组都有独立的 loading / success / error 状态。
 */
export function SettingsForms({
  profile,
  goal,
  defaults,
  today,
}: {
  profile: LearnerProfile;
  goal: ExamGoal | null;
  today: string;
  defaults: {
    examName: string;
    examDate: string;
    targetScore: number;
    weekdayMinutes: number;
    weekendMinutes: number;
  };
}) {
  return (
    <div className="preference-grid flex flex-col gap-5">
      <GoalForm profile={profile} goal={goal} defaults={defaults} today={today} />
      <PreferencesForm profile={profile} today={today} />
    </div>
  );
}

function GoalForm({
  profile,
  goal,
  defaults,
  today,
}: {
  profile: LearnerProfile;
  goal: ExamGoal | null;
  defaults: { examName: string; examDate: string; targetScore: number };
  today: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<{ type: "ok" | "err"; message: string } | null>(null);

  const savedDate = goal?.examDate ?? defaults.examDate;
  const savedModePaused = profile.preferences.examCountdownPaused || savedDate < today;
  const activeDate = savedDate >= today ? savedDate : "";
  const [examName, setExamName] = useState(goal?.examName ?? defaults.examName);
  const [examDate, setExamDate] = useState(activeDate);
  const [examCountdownPaused, setExamCountdownPaused] = useState(savedModePaused);
  const [targetScore, setTargetScore] = useState(String(goal?.targetScore ?? defaults.targetScore));

  const dirty =
    examName !== (goal?.examName ?? defaults.examName) ||
    (!examCountdownPaused && examDate !== activeDate) ||
    examCountdownPaused !== savedModePaused ||
    Number(targetScore) !== (goal?.targetScore ?? defaults.targetScore);

  function submit() {
    setStatus(null);
    if (!examCountdownPaused && (!isISODate(examDate) || examDate < today)) {
      setStatus({ type: "err", message: "请选择今天或未来的考试日期。" });
      return;
    }
    const parsed = settingsGoalSchema.safeParse({
      examName,
      examDate: examCountdownPaused ? savedDate : examDate,
      targetScore,
      examCountdownPaused,
    });
    if (!parsed.success) {
      setStatus({ type: "err", message: parsed.error.issues[0]?.message ?? "输入无效" });
      return;
    }
    startTransition(async () => {
      try {
        const result = await updateGoalAction(parsed.data, ...sessionArgs());
        if (!result.ok) {
          setStatus({ type: "err", message: result.error });
          return;
        }
        setStatus({ type: "ok", message: "考试目标已保存，今日计划已按新目标重建。" });
        router.refresh();
      } catch {
        setStatus({ type: "err", message: "暂时无法确认保存结果，当前修改仍在本页。请检查连接后再试。" });
      }
    });
  }

  return (
    <Panel className="preference-card" onChangeCapture={() => setStatus(null)}>
      <h2 className="mb-4 flex items-center gap-2.5 text-lg font-semibold">
        <Target className="size-5 text-accent" aria-hidden /> 考试目标
      </h2>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="备考方式" htmlFor="study-goal-mode" hint="暂不参加当次考试，或下一次日期未定时，选择长期备考。">
          <select
            id="study-goal-mode"
            className={selectClassName}
            value={examCountdownPaused ? "ongoing" : "exam"}
            onChange={(event) => setExamCountdownPaused(event.target.value === "ongoing")}
          >
            <option value="ongoing">长期备考</option>
            <option value="exam">按考试日期备考</option>
          </select>
        </Field>
        {!examCountdownPaused ? (
          <Field label="考试日期" htmlFor="study-goal-date" hint="选择你准备参加的那场考试。">
            <Input id="study-goal-date" type="date" min={today} value={examDate} onChange={(e) => setExamDate(e.target.value)} />
          </Field>
        ) : null}
        <Field label="考试名称" htmlFor="study-goal-name">
          <Input id="study-goal-name" value={examName} onChange={(e) => setExamName(e.target.value)} />
        </Field>
        <TargetScoreField id="study-goal-score" value={targetScore} onChange={(score) => { setTargetScore(score); setStatus(null); }} />
      </div>

      <div className={"mt-5 flex flex-wrap items-center gap-3 border-t border-edge py-3" + (dirty ? " sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 bg-surface-raised sm:bottom-0" : "")}>
        <Button
          onClick={submit}
          loading={pending}
          loadingText="保存中…"
          disabled={!dirty}
          icon={<Save className="size-4" />}
        >
          保存目标
        </Button>
        <EditStatus dirty={dirty} pending={pending} status={status} undo={() => {
          setStatus(null);
          setExamName(goal?.examName ?? defaults.examName);
          setExamDate(activeDate);
          setExamCountdownPaused(savedModePaused);
          setTargetScore(String(goal?.targetScore ?? defaults.targetScore));
        }} />
      </div>
    </Panel>
  );
}

function PreferencesForm({ profile, today }: { profile: LearnerProfile; today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<{ type: "ok" | "err"; message: string } | null>(null);

  const [weekday, setWeekday] = useState(profile.preferences.weekdayMinutes);
  const [weekend, setWeekend] = useState(profile.preferences.weekendMinutes);
  const savedWeeklyRestDay = profile.preferences.weeklyRestDay === undefined
    ? DEFAULT_WEEKLY_REST_DAY
    : profile.preferences.weeklyRestDay;
  const savedRestDates = profile.preferences.restDates ?? [];
  const [weeklyRestDay, setWeeklyRestDay] = useState(savedWeeklyRestDay);
  const [restDates, setRestDates] = useState([...savedRestDates]);
  const [newRestDate, setNewRestDate] = useState("");

  const dirty =
    weekday !== profile.preferences.weekdayMinutes || weekend !== profile.preferences.weekendMinutes ||
    weeklyRestDay !== savedWeeklyRestDay || restDates.join(",") !== savedRestDates.join(",");

  function addRestDate() {
    if (!isISODate(newRestDate) || newRestDate < today) return;
    setRestDates([...new Set([...restDates, newRestDate])].sort());
    setNewRestDate("");
    setStatus(null);
  }

  function submit() {
    setStatus(null);
    const parsed = settingsPreferencesSchema.safeParse({
      weekdayMinutes: weekday,
      weekendMinutes: weekend,
      weeklyRestDay,
      restDates,
    });
    if (!parsed.success) {
      setStatus({ type: "err", message: parsed.error.issues[0]?.message ?? "输入无效" });
      return;
    }
    startTransition(async () => {
      try {
        const result = await updatePreferencesAction(parsed.data, ...sessionArgs());
        if (!result.ok) {
          setStatus({ type: "err", message: result.error });
          return;
        }
        setStatus({ type: "ok", message: "常规时间已保存，今日计划已重建。" });
        router.refresh();
      } catch {
        setStatus({ type: "err", message: "暂时无法确认保存结果，当前修改仍在本页。请检查连接后再试。" });
      }
    });
  }

  return (
    <Panel id="time-preferences" className="preference-card scroll-mt-24" onChangeCapture={() => setStatus(null)}>
      <h2 className="mb-4 flex items-center gap-2.5 text-lg font-semibold">
        <CalendarClock className="size-5 text-accent" aria-hidden /> 常规可投入时间
      </h2>
      <p className="mb-4 text-[13px] leading-relaxed text-content-soft">
        点时长数字可输入分钟数。每周合计已扣除固定休息日，不含临时调休和寒假强化安排。
      </p>

      <div className="grid gap-5 sm:grid-cols-2">
        <StudyTimeFields weekday={weekday} weekend={weekend} disabled={pending}
          weeklyRestDay={weeklyRestDay} onWeekdayChange={setWeekday} onWeekendChange={setWeekend} />
        <Field label="每周固定休息" htmlFor="study-weekly-rest" hint="春节初一会自动安排休息。">
          <select
            id="study-weekly-rest"
            className={selectClassName}
            value={weeklyRestDay ?? ""}
            onChange={(event) => setWeeklyRestDay(event.target.value === "" ? null : Number(event.target.value))}
          >
            {restWeekdays.map((label, index) => <option key={label} value={index}>{label}</option>)}
            <option value="">不设固定日期</option>
          </select>
        </Field>
        <Field label="提前安排休息日期" htmlFor="study-rest-date" hint={restDates.includes(newRestDate) ? "这一天已在休息安排中。" : newRestDate && newRestDate < today ? "请选择今天或以后的日期。" : "选好日期，点击添加，再保存时间。"}>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="study-rest-date" type="date" min={today} value={newRestDate} className="min-w-40 flex-1" onChange={(event) => setNewRestDate(event.target.value)} />
            <Button variant="secondary" disabled={!isISODate(newRestDate) || newRestDate < today || restDates.includes(newRestDate)} icon={<Plus className="size-4" />} onClick={addRestDate}>
              添加
            </Button>
          </div>
        </Field>
      </div>
      {restDates.length > 0 ? (
        <ul aria-label="已添加的休息日期" className="mt-3 flex flex-wrap gap-2">
          {restDates.map((date) => (
            <li key={date} className="reveal flex items-center gap-2 rounded-sm border border-edge bg-surface py-0.5 pl-3 text-[13px] text-content-soft">
              <time dateTime={date}>{date.slice(0, 4)} 年 {formatDisplayDate(date)}</time>
              <Button variant="ghost" size="sm" aria-label={`移除 ${date} 的休息安排`} onClick={() => { setStatus(null); setRestDates(restDates.filter((day) => day !== date)); }}>
                移除
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className={"mt-5 flex flex-wrap items-center gap-3 border-t border-edge py-3" + (dirty ? " sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 bg-surface-raised sm:bottom-0" : "")}>
        <Button
          onClick={submit}
          loading={pending}
          loadingText="保存中…"
          disabled={!dirty}
          icon={<Save className="size-4" />}
        >
          保存时间
        </Button>
        <EditStatus dirty={dirty} pending={pending} status={status} undo={() => {
          setStatus(null);
          setWeekday(profile.preferences.weekdayMinutes);
          setWeekend(profile.preferences.weekendMinutes);
          setWeeklyRestDay(savedWeeklyRestDay);
          setRestDates([...savedRestDates]);
          setNewRestDate("");
        }} />
      </div>

    </Panel>
  );
}

function EditStatus({ dirty, pending, status, undo }: {
  dirty: boolean;
  pending: boolean;
  status: { type: "ok" | "err"; message: string } | null;
  undo: () => void;
}) {
  if (pending) return null;
  return (
    <>
      {dirty && (
        <Button variant="ghost" icon={<RotateCcw className="size-4" aria-hidden />} onClick={undo}>
          撤销修改
        </Button>
      )}
      {status?.type === "err" ? (
        <span className="text-sm text-danger" role="alert">{status.message}</span>
      ) : dirty ? (
        <span className="text-[13px] text-warn" role="status">尚未保存</span>
      ) : status ? (
        <span className="reveal inline-flex items-center gap-1.5 text-[13px] text-succ" role="status">
          <SavedMark />{status.message}
        </span>
      ) : <span className="text-[13px] text-content-faint">没有修改</span>}
    </>
  );
}
