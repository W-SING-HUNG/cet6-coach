"use client";

import { sessionArgs } from "@/lib/study-session";
import Link from "next/link";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { ArrowRight, BookOpen, CalendarDays, Check, ChevronDown, Route, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useSelectionMotion } from "@/components/ui/study-motion";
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

const previewViews = [
  ["calendar", "学习日历"],
  ["stages", "阶段目标"],
  ["mocks", "整卷安排"],
] as const;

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
  const [previewView, setPreviewView] = useState<typeof previewViews[number][0]>("calendar");
  const previewMark = useSelectionMotion();
  const previewControl = useRef<HTMLButtonElement>(null);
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

  const currentPhase = selected && preview?.phases.find((phase) =>
    phase.startOn <= selected.date && selected.date <= phase.endOn);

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
    <form onSubmit={submit}
      className="cycle-builder grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
      <Panel className="cycle-setup pb-2 sm:pb-3" aria-labelledby="cycle-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-2">
          <h2 id="cycle-heading" className="flex items-center gap-2 text-lg font-semibold">
            <SlidersHorizontal aria-hidden className="size-5 text-accent" /> 设置本轮计划
          </h2>
          {preview && (
            <button type="button" className="-my-2 flex min-h-11 items-center gap-1 text-sm font-medium text-accent lg:hidden"
              onClick={() => {
                previewControl.current?.focus({ preventScroll: true });
                previewControl.current?.scrollIntoView({ block: "start" });
              }}>
              预览安排 <ChevronDown size={16} aria-hidden />
            </button>
          )}
        </div>
        <fieldset disabled={pending} className="mb-4 min-w-0">
          <legend className="sr-only">备考计划</legend>
          <div className="program-options">
            {["寒假强化", "四周阅读"].map((name, index) => {
              const checked = intensive === (index === 0);
              const Icon = checked ? Check : index === 0 ? CalendarDays : BookOpen;
              return (
                <label key={name}>
                  <input type="radio" name="program" checked={checked} className="absolute inset-0 size-full opacity-0"
                    onChange={() => { setIntensive(index === 0); setPreviewView("calendar"); resetReservation(); }} />
                  <Icon aria-hidden size={17} />{name}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="cycle-dates">
          <Field label="开始日期" htmlFor="cycle-start">
            <Input id="cycle-start" type="date" required min={today} max={lastStart} value={startOn}
              disabled={pending} aria-describedby="cycle-date-hint"
              onChange={(event) => {
                setStartOn(event.target.value);
                if (customEnd && event.target.value > customEnd) setCustomEnd(null);
                resetReservation();
              }}
            />
          </Field>
          {intensive && (
            <Field label="寒假最后一天" htmlFor="cycle-end">
              <Input id="cycle-end" type="date" min={startOn} required disabled={pending} aria-describedby="cycle-date-hint"
                max={isISODate(startOn) ? addDays(startOn, MAX_INTENSIVE_DAYS - 1) : undefined}
                value={requestedEnd} onChange={(event) => { setCustomEnd(event.target.value); resetReservation(); }} />
            </Field>
          )}
        </div>
        <p id="cycle-date-hint" className="mt-2 text-[13px] leading-relaxed text-content-soft">
          {intensive ? "默认六周，按返校日期调整，最长 12 周。" : "从所选日期开始，按每周的学习时间安排阅读。"}
        </p>
        {intensive ? (
          <div className="mt-4 space-y-4">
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
              <p>保留固定休息日，除夕和初一默认休息。</p>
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
        <div aria-live="polite" aria-atomic="true" className="cycle-estimate tabular">
          {preview ? (
            <>
              <p>
                <strong><time dateTime={preview.endOn}>{preview.endOn}</time> 截止</strong>
                <span>共 {preview.days.length} 天</span>
              </p>
              <dl>
                <div><dt>学习</dt><dd>{studyDays} 天</dd></div>
                <div><dt>休息</dt><dd>{preview.days.length - studyDays} 天</dd></div>
                <div><dt>可用时间</dt><dd>{minutesLabel(preview.totalAvailableMinutes)}</dd></div>
              </dl>
              {lastStudyDay && lastStudyDay.date !== preview.endOn ? (
                <p className="mt-2 text-sm text-content-soft">最后学习日为 {formatDisplayDate(lastStudyDay.date)}。</p>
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
        >
          {expectedStartOn ? "保存新日期" : "开始本轮计划"} <ArrowRight aria-hidden size={17} />
        </Button>
        <Link href="/settings#study-weekly-rest" className="mt-1 flex min-h-11 items-center justify-center text-sm text-accent hover:underline">
          调整学习时间和休息日
        </Link>
      </Panel>

      {preview ? (
        <div className="grid min-w-0 gap-4 sm:gap-5">
          <div role="group" aria-label="计划预览" className="view-switcher">
            {previewViews.map(([key, label]) => (key !== "mocks" || intensive) && (
              <button key={key} type="button" ref={previewView === key ? previewControl : undefined}
                aria-pressed={previewView === key} onClick={() => setPreviewView(key)}>
                <span className="selection-mark" aria-hidden ref={previewView === key ? previewMark : undefined} />
                {label}
              </button>
            ))}
          </div>
          {selected && (
            <Panel hidden={previewView !== "calendar"} aria-labelledby="preview-heading">
              <h2 id="preview-heading" className="mb-3 flex items-center gap-2 text-lg font-semibold">
                <CalendarDays aria-hidden className="size-5 text-accent" /> 学习日历预览
              </h2>
              <DayGrid days={cells} selected={selected} onSelect={setPreviewDate} />
              {currentPhase && (
                <p className="mt-2 text-sm leading-relaxed text-content-soft">
                  {selected.availableMinutes ? (
                    <><strong className="mr-2 font-medium text-accent">{currentPhase.label}</strong>{currentPhase.goal}</>
                  ) : "当天不安排训练。休息后从下个学习日继续，截止日不变。"}
                </p>
              )}
            </Panel>
          )}
          <Panel className="cycle-guide" hidden={previewView !== "stages"} aria-labelledby="phase-guide-title">
            <h2 id="phase-guide-title" className="flex items-center gap-2 text-lg font-semibold text-content">
              <Route className="size-5 text-accent" aria-hidden /> 本轮怎么练
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-content-soft">
              {intensive ? "自备六级真题、配套录音和答案。平时用训练卷，另留未见过的卷子做整卷模考。"
                : preview.phases.length > 1
                ? "请为摸底和复测准备两份不同试卷的同类阅读题，另留一组新题练习。"
                : "请准备一组从没做过的阅读题，答完后核对正确率和用时。"}
              到期会列出未达成的目标，下一轮由你决定何时开始。
            </p>
            <ol className="mt-3 divide-y divide-edge border-t border-edge">
              {preview.phases.map((phase) => (
                <li key={phase.kind}>
                  <details>
                    <summary>
                      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-accent">
                        {phase.number}
                      </span>
                      <span className="grid flex-1 gap-1">
                        <span className="text-[15px] font-semibold text-content">{phase.label}</span>
                        <span className="tabular text-[13px] text-content-soft">
                          {formatDisplayDate(phase.startOn)}
                          {phase.startOn !== phase.endOn && " 至 " + formatDisplayDate(phase.endOn)}
                        </span>
                      </span>
                      <span className="tabular text-sm font-medium">{minutesLabel(phase.availableMinutes)}</span>
                      <ChevronDown size={16} aria-hidden />
                    </summary>
                    <p className="pb-3 pl-11 text-sm leading-relaxed text-content-soft">{phase.goal}</p>
                  </details>
                </li>
              ))}
            </ol>
          </Panel>
          {intensive && previewView === "mocks" ? <MockSchedule slots={schedule} targetScore={targetScore} calendar={preview} today={today} results={[]} /> : null}
        </div>
      ) : null}
    </form>
  );
}
