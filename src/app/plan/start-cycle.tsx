"use client";

import { sessionArgs } from "@/lib/study-session";
import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { ArrowRight, CalendarDays, Route, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudySlider } from "@/components/ui/study-slider";
import { Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import type { StudyPreferences } from "@/domain/models";
import { MIN_TASK_MINUTES } from "@/domain/planner";
import { buildStudyCycleCalendar, examGapLabel, getStudyCycleEndDate, INTENSIVE_DAYS, MAX_INTENSIVE_DAYS } from "@/domain/study-cycle";
import { mockSchedule, RESERVED_MOCK_MINUTES, suggestMockDates } from "@/domain/intensive-plan";
import { addDays, formatDisplayDate, isISODate } from "@/lib/date";
import { minutesLabel } from "@/lib/utils";
import { startStudyCycleAction } from "./actions";
import { DayGrid } from "./day-grid";
import { MockSchedule } from "./mock-schedule";

export function StartCycle({
  today,
  targetScore,
  examDate,
  preferences,
  todayOverride,
  expectedStartOn,
  expectedCycleId,
  savedMinutes,
  savedEndOn,
  savedOverrides,
}: {
  today: string;
  targetScore?: number;
  examDate: string | null;
  preferences: StudyPreferences;
  todayOverride: number | null;
  expectedStartOn?: string;
  expectedCycleId?: string;
  savedMinutes?: number | null;
  savedEndOn?: string;
  savedOverrides?: ReadonlyMap<string, number>;
}) {
  const [startOn, setStartOn] = useState(expectedStartOn ?? today);
  const [intensive, setIntensive] = useState(!expectedStartOn || Boolean(savedMinutes));
  const [minutes, setMinutes] = useState(savedMinutes ?? 180);
  const [approvedDates, setApprovedDates] = useState<string[]>([]);
  const [previewDate, setPreviewDate] = useState("");
  const [customEnd, setCustomEnd] = useState<string | null>(savedMinutes ? savedEndOn ?? null : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (examDate === today) {
    return (
      <Notice>
        今天是你设定的考试日。准备下一场时，先到
        <Link href="/settings#study-goal-mode" className="mx-1 text-accent underline underline-offset-2">设置</Link>
        选择长期备考或填入新的考试日期。
      </Notice>
    );
  }

  const lastStart = examDate ? addDays(examDate, -1) : undefined;
  const defaultEnd = isISODate(startOn) ? addDays(startOn, INTENSIVE_DAYS - 1) : "";
  const requestedEnd = customEnd ?? defaultEnd;
  const options = intensive ? { minutes, endOn: requestedEnd } : undefined;
  const endOn = startOn >= today ? getStudyCycleEndDate(startOn, examDate, options) : null;
  const unchanged = startOn === expectedStartOn && (options?.minutes ?? null) === (savedMinutes ?? null) && endOn === savedEndOn;
  const overrides = new Map(unchanged ? savedOverrides : undefined);
  if (todayOverride !== null) overrides.set(today, todayOverride);
  const calendarInput = endOn ? { today, startOn, endOn, preferences, intensiveMinutes: options?.minutes, overrides } : null;
  const baseline = calendarInput ? buildStudyCycleCalendar(calendarInput) : null;
  const suggestedDates = baseline && !unchanged ? suggestMockDates(baseline, today) : [];
  const reserve = suggestedDates.length > 0 && suggestedDates.length === approvedDates.length &&
    suggestedDates.every((date, index) => date === approvedDates[index]);
  const preview = reserve && calendarInput ? buildStudyCycleCalendar({
    ...calendarInput,
    overrides: new Map([...overrides, ...suggestedDates.map((date) => [date, RESERVED_MOCK_MINUTES] as const)]),
  }) : baseline;
  const studyDays = preview?.days.filter((day) => day.availableMinutes > 0).length ?? 0;
  const canSchedule = preview?.days.some((day) => day.availableMinutes >= MIN_TASK_MINUTES);
  const lastStudyDay = preview?.days.findLast((day) => day.availableMinutes > 0);
  const examGap = endOn && examGapLabel(endOn, examDate);
  const schedule = preview && intensive ? mockSchedule(preview, today, []) : [];
  const cells = preview?.days.map((day) => ({
    ...day, holiday: day.restReason === "lunar-new-year", mock: schedule.find((slot) => slot.date === day.date)?.label,
  })) ?? [];
  const selected = cells.find((cell) => cell.date === previewDate) ?? cells[0];

  function resetReservation() {
    setApprovedDates([]);
    setError(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !preview || !canSchedule || unchanged) return;
    setError(null);
    startTransition(async () => {
      try {
        const confirmed = options && reserve ? { ...options, reservedMockDates: approvedDates } : options;
        const result = await startStudyCycleAction(startOn, expectedStartOn, confirmed, expectedCycleId, ...sessionArgs());
        if (!result.ok) setError(result.error);
      } catch {
        setError("暂时无法确认是否已保存。请刷新页面查看本轮安排。");
      }
    });
  }

  return (
    <form onSubmit={submit} className="cycle-builder grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.16fr)]">
      <div className="grid min-w-0 gap-5">
        <section className="min-w-0 rounded-md border border-edge bg-surface-raised p-4 sm:p-6">
          <h2 className="mb-5 flex items-center gap-2 text-lg font-semibold">
            <SlidersHorizontal aria-hidden className="size-5 text-accent" /> 设置本轮计划
          </h2>
          <fieldset disabled={pending} className="mb-5">
            <legend className="mb-2 text-sm font-medium text-content">备考计划</legend>
            <div className="grid grid-cols-2 gap-2">
              {["寒假强化", "四周阅读"].map((name, index) => (
                <label key={name} className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-sm border text-sm font-medium transition-colors hover:border-accent ${intensive === (index === 0)
                  ? "border-accent bg-accent-soft text-accent" : "border-edge-strong text-content-soft"}`}>
                  <input type="radio" className="accent-accent" name="program" checked={intensive === (index === 0)}
                    onChange={() => { setIntensive(index === 0); resetReservation(); }} />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="开始日期" htmlFor="cycle-start" hint="可以今天开始，也可以选放假的第一天。">
            <Input
              id="cycle-start"
              type="date"
              required
              min={today}
              max={lastStart}
              value={startOn}
              onChange={(event) => {
                setStartOn(event.target.value);
                if (customEnd && event.target.value > customEnd) setCustomEnd(null);
                resetReservation();
              }}
              disabled={pending}
            />
          </Field>
          {intensive ? (
            <div className="mt-4 space-y-4">
              <Field label="寒假最后一天" htmlFor="cycle-end" hint="默认六周，可以按返校时间调整，最长 12 周。">
                <Input id="cycle-end" type="date" min={startOn} required disabled={pending}
                  max={isISODate(startOn) ? addDays(startOn, MAX_INTENSIVE_DAYS - 1) : undefined}
                  value={requestedEnd} onChange={(event) => { setCustomEnd(event.target.value); resetReservation(); }} />
              </Field>
              <div className="cycle-duration">
                <div>
                  <label htmlFor="cycle-minutes">每日学习时间</label>
                  <select id="cycle-minutes" disabled={pending} value={minutes}
                    onChange={(event) => { setMinutes(Number(event.target.value)); resetReservation(); }}>
                    {[60, 90, 120, 150, 180, 210, 240, 270, 300].map(value =>
                      <option key={value} value={value}>{minutesLabel(value)}</option>)}
                  </select>
                </div>
                <StudySlider label="调整强化计划每日时长" min={60} max={300} step={30}
                  value={minutes} valueText={minutesLabel(minutes)} ticks={[60, 120, 180, 240, 300]} showLabels
                  disabled={pending} onChange={value => { setMinutes(value); resetReservation(); }} />
                <p>只调整本轮学习日。固定休息日保留，除夕和初一默认休息。</p>
              </div>
              {suggestedDates.length > 0 ? (
                <div className={`rounded-md border p-3 ${reserve ? "border-accent bg-accent-soft" : "border-edge"}`}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-content">
                    <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={reserve} disabled={pending}
                      aria-describedby="mock-reservation-dates"
                      onChange={(event) => { setApprovedDates(event.target.checked ? suggestedDates : []); setError(null); }} />
                    仅在建议的整卷日预留 {RESERVED_MOCK_MINUTES} 分钟
                  </label>
                  <div className="mt-2 ml-6 text-[13px] leading-relaxed text-content-soft" id="mock-reservation-dates">
                    <p>每场连续做题 130 分钟，剩余时间复盘。共增加 {minutesLabel((RESERVED_MOCK_MINUTES - minutes) * suggestedDates.length)}，保存后可逐日调整。</p>
                    <ul className="mt-1 grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-x-2 tabular">
                      {suggestedDates.map((date) => (
                        <li key={date}><time dateTime={date}>{formatDisplayDate(date)}</time></li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          <div aria-live="polite" className="my-5 rounded-md bg-accent-soft p-4">
            {preview ? (
              <>
                <p className="tabular text-base font-semibold text-accent">
                  <time dateTime={preview.endOn}>{preview.endOn}</time> 截止
                </p>
                <p className="mt-1 text-sm leading-relaxed text-content-soft">
                  共 {preview.days.length} 天，安排学习 {studyDays} 天，休息 {preview.days.length - studyDays} 天。
                  按现在的设置，可用 {minutesLabel(preview.totalAvailableMinutes)}。
                </p>
                {lastStudyDay && lastStudyDay.date !== preview.endOn ? (
                  <p className="mt-2 text-sm text-content-soft">最后一个学习日是 {formatDisplayDate(lastStudyDay.date)}。</p>
                ) : null}
                {preview.shortened || (intensive && requestedEnd > preview.endOn) ? (
                  <p className="mt-2 text-sm text-content-soft">
                    考试定在 {examDate}，本轮提前到考前一天结束。
                    {preview.phases.length === 1 ? "时间较短，直接做复测。" : "最后一段留给复测。"}
                  </p>
                ) : examGap ? <p className="mt-2 text-sm text-content-soft">{examGap}</p> : null}
                {!canSchedule ? (
                  <Notice className="mt-3" tone="warn">没有一天能排下练习。请换个开始日或修改学习时间。</Notice>
                ) : schedule.some((item) => item.phase === "checkpoint" && !item.date) ? (
                  <Notice className="mt-3" tone="warn">暂时放不下两场验收。每场要连续 130 分钟，日期至少相隔 3 天。可以调整时长或休息日。</Notice>
                ) : preview.phases.at(-1)?.availableMinutes === 0 ? (
                  <Notice className="mt-3" tone="warn">复测阶段每天都在休息。请提前留出一天做新题。</Notice>
                ) : startOn > today ? (
                  <p className="mt-2 text-sm text-content-soft">保存后，开始日期前只做自选练习。已完成的记录会保留。</p>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-danger">
                {intensive && startOn >= today && (!lastStart || startOn <= lastStart)
                  ? "请检查寒假最后一天，应在开始日起 12 周内。"
                  : lastStart ? `请选择 ${today} 至 ${lastStart} 之间的日期。` : "请选择今天或之后的有效日期。"}
              </p>
            )}
          </div>
          {error ? <Notice className="mb-3" tone="danger">{error}</Notice> : null}
          <Button
            size="lg"
            type="submit"
            block
            disabled={!canSchedule || unchanged}
            loading={pending}
            loadingText="正在保存…"
            icon={<ArrowRight className="size-4" />}
          >
            {expectedStartOn ? "保存新日期" : "开始本轮计划"}
          </Button>
          <Link href="/settings#study-weekly-rest" className="mt-2 flex min-h-10 items-center justify-center text-sm text-accent hover:underline">
            调整学习时间和休息日
          </Link>
        </section>
      </div>

      {preview ? (
        <section aria-labelledby="preview-heading" className="grid min-w-0 gap-5">
          {selected ? (
            <section className="min-w-0 rounded-md border border-edge bg-surface-raised p-4 sm:p-6">
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <CalendarDays aria-hidden className="size-5 text-accent" /> 学习日历预览
              </h2>
              <p className="mt-1 mb-4 text-[13px] leading-relaxed text-content-soft">点日期看每天的安排。调整时间后，日历会一起更新。</p>
              <DayGrid days={cells} selected={selected} onSelect={setPreviewDate} />
            </section>
          ) : null}
          <div className="rounded-md border border-edge bg-surface-raised p-4 sm:p-6">
            <h2 id="preview-heading" className="flex items-center gap-2 text-lg font-semibold text-content">
              <Route className="size-5 text-accent" aria-hidden /> 本轮怎么练
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-content-soft">
              {intensive ? "自备六级真题、配套录音和答案。平时用训练卷，另留未见过的卷子做整卷模考。"
                : preview.phases.length > 1
                ? "请为摸底和复测准备两份不同试卷的同类阅读题，另留一组新题练习。"
                : "请准备一组从没做过的阅读题，答完后核对正确率和用时。"}
              到期会列出未达成的目标，下一轮由你决定何时开始。
            </p>
            <details className="mt-3 border-t border-edge">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-accent">查看 {preview.phases.length} 个阶段的目标与时长</summary>
            <ol className="mt-2">
              {preview.phases.map((phase) => (
                <li key={phase.kind} className="relative pb-5 pl-11 last:pb-0 not-last:before:absolute not-last:before:inset-y-0 not-last:before:left-4 not-last:before:border-l not-last:before:border-edge">
                  <span className="absolute top-0 left-0 grid size-8 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent" aria-hidden>
                    {phase.number}
                  </span>
                  <h3 className="text-[15px] font-semibold text-content">{phase.label}</h3>
                  <p className="mt-1 text-[13px] text-content-soft">
                    {formatDisplayDate(phase.startOn)}
                    {phase.startOn !== phase.endOn ? ` 至 ${formatDisplayDate(phase.endOn)}` : null}
                    {" · "}{minutesLabel(phase.availableMinutes)}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-content-soft">{phase.goal}</p>
                </li>
              ))}
            </ol>
            </details>
          </div>
          {intensive ? <MockSchedule slots={schedule} targetScore={targetScore} calendar={preview} today={today} results={[]} /> : null}
        </section>
      ) : null}
    </form>
  );
}
