"use client";

import { sessionArgs } from "@/lib/study-session";
import Link from "@/components/ui/study-link";
import { CalendarDays, ChevronDown, GraduationCap, History, SlidersHorizontal } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { saveMaintenanceAction } from "@/app/plan/maintenance-actions";
import { MockForm } from "@/app/plan/mock-log";
import { StudySlider } from "@/components/ui/study-slider";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { mockStandard } from "@/domain/full-mock";
import type { FullMockResult } from "@/domain/models";
import { addDays, formatDisplayDate } from "@/lib/date";
import type { MaintenanceView } from "@/services/maintenance";

type Props = { view: MaintenanceView };
const summaryClass = "flex min-h-12 cursor-pointer list-none items-center gap-2 font-medium text-content transition-colors hover:text-accent";
const arrow = <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" />;

function useSave(view: MaintenanceView) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  function save(command: unknown) {
    if (pending) return;
    setError("");
    setSaved(false);
    start(async () => {
      try {
        const result = await saveMaintenanceAction(view.cycleId, view.today, command, ...sessionArgs());
        if (result.ok) setSaved(true);
        else setError(result.error);
      } catch {
        setError("暂时无法确认保存结果，请刷新后核对维持计划。");
      }
    });
  }
  return { save, pending, error, saved, clear: () => { setSaved(false); setError(""); } };
}

function Settings({ view }: Props) {
  const id = useId();
  const { save, pending, error, saved, clear } = useSave(view);
  const { preferences, today, examDate } = view;
  const [days, setDays] = useState(preferences.days);
  const [minutes, setMinutes] = useState(preferences.minutes);
  const last = addDays(today, 90);
  const autoDays = view.canReduce ? 2 : 3;
  const autoMinutes = view.canReduce ? 30 : 45;
  return (
    <details className="group border-t border-edge">
      <summary className={summaryClass}><SlidersHorizontal aria-hidden className="size-4 text-accent" />
        调整节奏与预约整卷{arrow}
      </summary>
      <form className="space-y-3 pb-3" onChange={clear} onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        save({ action: "settings", expected: preferences, preferences: {
          days, minutes, paused: data.has("paused"), mockDate: data.get("mockDate") || null,
        } });
      }}>
        <fieldset className="min-w-0 space-y-3" disabled={pending}>
          <Field label="每周目标" suffix={days === null ? "自动 · " + autoDays + " 次" : days + " 次"}>
            <StudySlider label="每周目标" min={1} max={5} ticks={[1, 2, 3, 4, 5]} disabled={pending}
              value={days ?? autoDays} valueText={"每周 " + (days ?? autoDays) + " 次"}
              onChange={value => { setDays(value); clear(); }} />
          </Field>
          <Field label="每次专项" suffix={minutes === null ? "自动 · " + autoMinutes + " 分钟" : minutes + " 分钟"}>
            <StudySlider label="每次专项" min={5} max={90} step={5} disabled={pending}
              value={minutes ?? autoMinutes} valueText={(minutes ?? autoMinutes) + " 分钟"}
              onChange={value => { setMinutes(value); clear(); }} />
          </Field>
          <button type="button" className="min-h-9 font-medium text-accent hover:underline" onClick={() => {
            setDays(null); setMinutes(null); clear();
          }}>恢复自动建议</button>
          {!view.waiting.length ? (
            <Field htmlFor={id + "date"} label="下一次整卷（可选）" hint="选日期即确认那天能单独留出 130 分钟。避开休息日，和上次整卷至少相隔 3 天。清空恢复自动安排。">
              <Input id={id + "date"} name="mockDate" type="date" min={today}
                max={examDate && examDate <= last ? addDays(examDate, -1) : last}
                defaultValue={view.mockDate ?? ""} />
            </Field>
          ) : null}
          <label className="flex min-h-10 cursor-pointer items-center gap-2 font-medium text-content">
            <input type="checkbox" name="paused" className="size-4 accent-accent" defaultChecked={preferences.paused} />
            暂停维持计划，保留记录
          </label>
        </fieldset>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {saved ? <Notice tone="success">已按新设置更新安排。</Notice> : null}
        <Button type="submit" loading={pending} loadingText="正在更新…">保存安排</Button>
      </form>
    </details>
  );
}

function PaperEntry({ view, result }: Props & { result?: FullMockResult }) {
  return <MockForm today={view.today} cycleId={view.cycleId} startOn={view.startOn} endOn={view.today}
    maintenanceDate={view.today} results={result ? [result] : []} initialDate={result?.date ?? view.today} />;
}

function Today({ view }: Props) {
  const { todayTask: task, doneToday: done } = view;
  const [confirmRest, setConfirmRest] = useState(false);
  const id = useId();
  const { save, pending, error } = useSave(view);
  if (!task) {
    const next = view.slots[0];
    const status = view.ended ? "已到考期，维持安排结束。" : view.paused ? "维持计划已暂停，记录已保留。" :
      done && done.kind !== "rest" ? `已记录「${done.title}」 · ${done.minutes} 分钟。` : "今天休息，不累积补课。";
    return <div className="space-y-1 rounded-md bg-accent-soft/70 p-3">
      <p className="font-medium text-content" role="status">{status}</p>
      {next ? <p>下次 · {formatDisplayDate(next.date)} · {next.title}</p> : null}
    </div>;
  }
  return (
    <section className="space-y-2 rounded-md bg-accent-soft/70 p-3" aria-label="今日维持练习">
      <div className="flex flex-wrap items-baseline justify-between gap-1 font-semibold text-content">
        <h4>{task.title}</h4><span className="tabular text-accent">{task.minutes} 分钟</span>
      </div>
      <p>{task.instructions}</p>
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-sm bg-accent px-4 font-semibold text-white transition-colors hover:bg-accent-hover group-open:mb-3">
          {task.kind === "mock" ? "登记整卷成绩" : "记录练习"}{arrow}
        </summary>
        {task.kind === "mock" ? <PaperEntry view={view} /> :
          <form className="space-y-3" onSubmit={event => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            save({ action: "complete", kind: task.kind, minutes: Number(fields.get("minutes")), note: fields.get("note") });
          }}>
            <Field htmlFor={id + "minutes"} label="实际用时（分钟）">
              <Input type="number" id={id + "minutes"} name="minutes" inputMode="numeric" min={1} max={600} required defaultValue={task.minutes} />
            </Field>
            <Field htmlFor={id + "note"} label="核对结果" hint="只记录本次练习，不据此推断能力或分数。">
              <Textarea id={id + "note"} name="note" required minLength={2} maxLength={160}
                rows={2} placeholder="哪一题错了？下次怎么判断？" />
            </Field>
            <Button type="submit" loading={pending} loadingText="正在保存…">保存练习</Button>
          </form>}
      </details>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {confirmRest ? (
        <div className="space-y-2" role="group" aria-label="确认休息">
          <p>今天的安排将取消，未保存的表单会清空。下次学习时按可用时间重新安排。</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={pending} onClick={() => setConfirmRest(false)}>继续练习</Button>
            <Button loading={pending} onClick={() => save({ action: "rest", kind: task.kind })}>确认今天休息</Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" block disabled={pending} onClick={() => setConfirmRest(true)}>今天想休息</Button>
      )}
    </section>
  );
}

function HistoryList({ view }: Props) {
  if (!view.logs.length) return null;
  const completed = view.logs.filter(log => log.kind !== "rest");
  const total = completed.reduce((sum, log) => sum + log.minutes, 0);
  return (
    <details id="maintenance-history" className="group scroll-mt-24 border-t border-edge"
      open={view.waiting.some(row => !row.winter) || undefined}>
      <summary className={summaryClass}>
        <History aria-hidden className="size-4 text-accent" />维持记录 · {completed.length} 次 · {total} 分钟{arrow}
      </summary>
      <ul className="divide-y divide-edge">
        {[...view.logs].reverse().map(log => <li key={log.date} className="space-y-1 py-3 [overflow-wrap:anywhere]">
          <p className="tabular text-[13px]">{log.date}{log.minutes ? ` · ${log.minutes} 分钟` : ""}</p>
          <p className="font-medium text-content">{log.title}</p>
          {log.note && <p>{log.note}</p>}
          {log.mock && <>
            <p>听力 {log.mock.listening}/25 · 阅读 {log.mock.reading}/30 · {log.mock.reviewFailed ? "写译有未通过项" :
              log.mock.writingPassed && log.mock.translationPassed ? "写译通过" : "写译待复核"}</p>
            <details>
              <summary className="min-h-10 cursor-pointer py-2 font-medium text-accent">订正本卷</summary>
              <PaperEntry view={view} result={log.mock} />
            </details>
          </>}
        </li>)}
      </ul>
    </details>
  );
}

export function MaintenancePanel({ view, compact }: { view: MaintenanceView | null; compact?: boolean }) {
  if (!view) return null;
  const standard = mockStandard(view.targetScore);
  const active = !view.ended && !view.paused;
  return (
    <Panel id="maintenance" aria-label="开学维持计划" className="scroll-mt-24 space-y-3 text-sm leading-relaxed text-content-soft">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-content">
          <GraduationCap className="size-5 text-accent" aria-hidden />开学维持计划
        </h3>
        {compact ? <Link href="/plan#maintenance" className="font-medium text-accent hover:underline">查看与调整</Link> : null}
      </header>
      {active && <div className="space-y-1">
        <p className="tabular font-medium text-content">{view.preferences.days || view.preferences.minutes ? "当前设置" : "自动建议"} · 每周 {view.days} 次 · 专项每次 {view.minutes} 分钟</p>
        <p>{view.reason}</p>
        {view.due > 0 && !view.todayTask && <p>到期的笔记会保留，下一个学习日再分批复习。</p>}
      </div>}
      <Today key={view.today + view.todayTask?.kind} view={view} />
      {active && view.due > 0 && view.todayTask && view.todayTask.kind !== "mock" ? <Link className="block font-medium text-accent hover:underline" href="/review#notes">
        {view.due > 6 ? `到期 ${view.due} 条，先复习 6 条 →` : `去复习 ${view.due} 条到期笔记 →`}
      </Link> : null}
      {view.waiting.map(row => <Link key={row.date} className="block break-words font-medium text-accent hover:underline"
        href={row.winter ? "/plan/mocks" : "/plan#maintenance-history"}>补填批改结果 · {row.date} · {row.paper}</Link>)}
      {!compact && <>
        {active && <div className="space-y-2">
          {view.nextMockOn ? <p className="font-medium text-content">下次整卷 · {formatDisplayDate(view.nextMockOn)}</p> :
            view.mockDue && <p>建议自 {formatDisplayDate(view.mockDue)} 起复测。遇到有 130 分钟的学习日会自动排入，也可以自行预约。</p>}
          <p className="text-[13px]">整卷按最近两份自报新卷判断，听力至少 {standard.listening}/25、阅读至少 {standard.reading}/30，写译均需复核。训练线无法预测实考分数。</p>
        </div>}
        {!view.ended && <Settings key={view.today + view.cycleId} view={view} />}
        {active && <details className="group border-t border-edge">
          <summary className={summaryClass}><CalendarDays aria-hidden className="size-4 text-accent" />未来两周 · {view.slots.length} 次{arrow}</summary>
          <p className="mb-2 text-[13px]">按可用时间安排，避开休息日。漏练后重新排课，每天至多一项。整卷需连续 130 分钟。</p>
          <ol className="divide-y divide-edge">
            {view.slots.map(slot => <li key={slot.date} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div><p className="tabular text-[13px]">{formatDisplayDate(slot.date)}</p>
                <p className="font-medium text-content">{slot.title}</p></div>
              <span className="tabular">{slot.minutes} 分钟</span>
            </li>)}
          </ol>
        </details>}
        <HistoryList view={view} />
      </>}
    </Panel>
  );
}
