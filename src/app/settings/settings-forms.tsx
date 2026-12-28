"use client";

import { sessionArgs } from "@/lib/study-session";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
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
  const [goalEdited, setGoalEdited] = useState(false);
  const [timeEdited, setTimeEdited] = useState(false);
  useDraftGuard(goalEdited || timeEdited, "设置尚未保存。离开会放弃本页修改，确定离开吗？");
  return (
    <div className="preference-grid flex flex-col gap-5">
      <GoalForm profile={profile} goal={goal} defaults={defaults} today={today} onEdit={setGoalEdited} />
      <PreferencesForm profile={profile} today={today} onEdit={setTimeEdited} />
    </div>
  );
}

function GoalForm({
  profile,
  goal,
  defaults,
  today,
  onEdit,
}: {
  profile: LearnerProfile;
  goal: ExamGoal | null;
  onEdit: (dirty: boolean) => void;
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
      <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field label="备考方式" htmlFor="study-goal-mode" hint="考试日期待定时，选择长期备考。">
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
      </fieldset>

      <PreferenceActions label="保存目标" onEdit={onEdit} submit={submit}
        dirty={dirty} pending={pending} status={status} undo={() => {
          setStatus(null);
          setExamName(goal?.examName ?? defaults.examName);
          setExamDate(activeDate);
          setExamCountdownPaused(savedModePaused);
          setTargetScore(String(goal?.targetScore ?? defaults.targetScore));
        }} />
    </Panel>
  );
}

function PreferencesForm({ profile, today, onEdit }: {
  profile: LearnerProfile; today: string; onEdit: (dirty: boolean) => void;
}) {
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

  const duplicate = restDates.includes(newRestDate);
  const invalid = !!newRestDate && (!isISODate(newRestDate) || newRestDate < today);
  const canAdd = !!newRestDate && !invalid && !duplicate;
  const datesToSave = canAdd ? [...restDates, newRestDate].sort() : restDates;
  const dateHint = duplicate ? "这一天已在休息安排中。" : invalid ? "请选择今天或以后的日期。"
    : canAdd ? "保存时间会包含这一天。想继续选日期，先点添加。" : "选好日期可直接保存时间，安排多天可逐个添加。";

  const dirty = invalid || canAdd ||
    weekday !== profile.preferences.weekdayMinutes || weekend !== profile.preferences.weekendMinutes ||
    weeklyRestDay !== savedWeeklyRestDay || restDates.join(",") !== savedRestDates.join(",");

  function addRestDate() {
    if (!canAdd) return;
    setRestDates(datesToSave);
    setNewRestDate("");
    setStatus(null);
  }

  function submit() {
    setStatus(null);
    if (invalid) {
      setStatus({ type: "err", message: "请调整休息日期，或清空日期后再保存。" });
      return;
    }
    const parsed = settingsPreferencesSchema.safeParse({
      weekdayMinutes: weekday,
      weekendMinutes: weekend,
      weeklyRestDay,
      restDates: datesToSave,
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
        setRestDates(datesToSave);
        setNewRestDate("");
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
        点时长可输入分钟数。周合计已扣除固定休息日，临时调整和寒假计划另算。
      </p>

      <fieldset disabled={pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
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
        <Field label="提前安排休息日期" htmlFor="study-rest-date" hint={dateHint}>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="study-rest-date" type="date" min={today} value={newRestDate} className="min-w-40 flex-1" onChange={(event) => setNewRestDate(event.target.value)} />
            <Button variant="secondary" disabled={!canAdd} icon={<Plus className="size-4" />} onClick={addRestDate}>
              添加
            </Button>
          </div>
        </Field>
      </fieldset>
      {restDates.length > 0 ? (
        <ul aria-label="已添加的休息日期" className="mt-3 flex flex-wrap gap-2">
          {restDates.map((date) => (
            <li key={date} className="reveal flex items-center gap-2 rounded-sm border border-edge bg-surface py-0.5 pl-3 text-[13px] text-content-soft">
              <time dateTime={date}>{date.slice(0, 4)} 年 {formatDisplayDate(date)}</time>
              <Button variant="ghost" size="sm" disabled={pending} aria-label={`移除 ${date} 的休息安排`} onClick={() => {
                setStatus(null);
                if (newRestDate === date) setNewRestDate("");
                setRestDates(restDates.filter((day) => day !== date));
              }}>
                移除
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <PreferenceActions label="保存时间" onEdit={onEdit} submit={submit}
        dirty={dirty} pending={pending} status={status} undo={() => {
          setStatus(null);
          setWeekday(profile.preferences.weekdayMinutes);
          setWeekend(profile.preferences.weekendMinutes);
          setWeeklyRestDay(savedWeeklyRestDay);
          setRestDates([...savedRestDates]);
          setNewRestDate("");
        }} />
    </Panel>
  );
}

function PreferenceActions({ label, dirty, pending, status, submit, undo, onEdit }: {
  label: string;
  submit: () => void;
  onEdit: (dirty: boolean) => void;
  dirty: boolean;
  pending: boolean;
  status: { type: "ok" | "err"; message: string } | null;
  undo: () => void;
}) {
  useEffect(() => { onEdit(dirty); }, [dirty, onEdit]);
  return (
    <div className="preference-actions" data-dirty={dirty}>
      <Button onClick={submit} loading={pending} loadingText="保存中…" disabled={!dirty} icon={<Save className="size-4" />}>
        {label}
      </Button>
      {!pending && dirty && (
        <Button variant="ghost" icon={<RotateCcw className="size-4" aria-hidden />} onClick={undo}>
          撤销修改
        </Button>
      )}
      {pending ? null : status?.type === "err" ? (
        <span className="text-sm text-danger" role="alert">{status.message}</span>
      ) : dirty ? (
        <span className="text-[13px] text-warn" role="status">尚未保存</span>
      ) : status ? (
        <span className="reveal inline-flex items-center gap-1.5 text-[13px] text-succ" role="status">
          <SavedMark />{status.message}
        </span>
      ) : <span className="text-[13px] text-content-faint">没有修改</span>}
    </div>
  );
}
