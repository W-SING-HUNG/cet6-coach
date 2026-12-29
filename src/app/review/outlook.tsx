"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { CalendarDays, ChevronLeft } from "lucide-react";
import type { ReviewSchedule } from "@/domain/review-outlook";
import { formatDisplayDate, weekdayOf, WEEKDAYS_ZH } from "@/lib/date";
import { formatShortDate } from "@/lib/client-utils";
import { moveCalendarFocus } from "@/components/ui/calendar-navigation";
import { useSelectionMotion, useValueMotion } from "@/components/ui/study-motion";
import { Button } from "@/components/ui/button";

const groups = [
  ["notes", "重点笔记", "笔记", "#notes"],
  ["reading", "阅读错题", "阅读", "#reading-due-heading"],
  ["exercises", "专项复习", "专项", "#other-review-heading"],
  ["lessons", "短课复练", "短课", "#lessons"],
] as const;

type Group = typeof groups[number][0];
type Mode = "available" | "rest" | "locked";
type Day = ReviewSchedule["days"][number];
type Preview = { mode: Mode; examples: Partial<Record<Group, string>> };
const change = "summit-six:review-group";

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);
  window.addEventListener(change, listener);
  return () => {
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
    window.removeEventListener(change, listener);
  };
}

function readSelection() {
  return groups.find(group => group[3] === location.hash)?.[0] ?? null;
}

function PreviewList({ day, preview }: { day: Day; preview: Preview }) {
  return (
    <section className="coach-panel rounded-lg border border-edge bg-surface-raised px-4 py-3 sm:px-6" aria-label="复习预览">
      <h2 className="py-1 font-semibold text-content">到期内容</h2>
      {day.total ? (
        <ul className="mt-1 divide-y divide-edge border-t border-edge">
          {groups.map(([key, label]) => day[key] > 0 && (
            <li key={key} className="flex items-baseline justify-between gap-4 py-3 text-sm">
              <div className="min-w-0">
                <h3 className="font-medium text-content">{label}</h3>
                {preview.examples[key] && <p className="mt-1 text-[13px] leading-relaxed text-content-soft [overflow-wrap:anywhere]">
                  {preview.examples[key]}
                </p>}
              </div>
              <span className="tabular shrink-0 font-medium text-accent">{day[key]} 项</span>
            </li>
          ))}
        </ul>
      ) : <p className="py-3 text-sm text-content-soft">这天还没有排到复习。新的练习记录会更新安排。</p>}
    </section>
  );
}

export function Outlook({ schedule, mode, panels = {}, previews }: {
  schedule: ReviewSchedule;
  mode: Mode;
  panels?: Partial<Record<Group, ReactNode>>;
  previews?: Record<string, Preview>;
}) {
  const { days, nextDate, overdue } = schedule;
  const [selectedDate, selectDate] = useState(days[0].date);
  const active = days.find(day => day.date === selectedDate) ?? days[0];
  const today = active === days[0];
  const hasItems = days.some(day => day.total > 0);
  const marker = useSelectionMotion();
  const detail = useValueMotion<HTMLDivElement>(active.date);
  const resting = mode !== "available";
  const choices = groups.filter(([key]) => panels[key]);
  const fromLink = useSyncExternalStore(subscribe, readSelection, () => null);
  const current = choices.find(([key]) => key === fromLink) ?? choices.find(([key]) => days[0][key]) ?? choices[0];
  const preview = previews?.[active.date];
  const panelMotion = useValueMotion<HTMLDivElement>(today ? current?.[0] ?? "" : active.date);
  const onBreak = preview && preview.mode !== "available";

  function back() {
    selectDate(days[0].date);
    document.querySelector<HTMLButtonElement>(".outlook-days [aria-current=date]")?.focus();
  }

  return (
    <>
      <section className="review-outlook" aria-label="七天复习安排">
        <div className="outlook-summary" aria-live="polite" aria-atomic="true">
          {today ? <>
            <p><CalendarDays size={16} aria-hidden />{resting ? "今天休息" : "截至今天"}</p>
            <h2>{resting ? (mode === "locked" ? "初一，安心过年" : "休息日")
              : active.total ? <>待复习 <strong>{active.total}</strong> 项</> : "暂无到期复习"}</h2>
            <p>{resting ? "保留复习记录，今天不用补进度。"
              : overdue ? `含此前到期的 ${overdue} 项。按今天的时间分批完成。`
              : active.total ? "按今天的时间分批完成，其余保留在队列里。"
              : nextDate ? `下一批将于 ${formatDisplayDate(nextDate)} 到期。`
              : "有了练习记录，复习内容会按日期排进来。"}</p>
          </> : <>
            <p><CalendarDays size={16} aria-hidden />{formatDisplayDate(active.date)}</p>
            <h2>{onBreak ? preview.mode === "locked" ? "初一，安心过年" : "休息日" : active.total ? `预计到期 ${active.total} 项` : "暂时没有复习"}</h2>
            <p>{onBreak ? "这里只显示原到期日。休息不加练，下个学习日再处理。" : "到期内容会随你的作答结果更新。"}</p>
          </>}
        </div>
        <div className="outlook-days">
          <div role="group" aria-label="按日期查看复习量">
            {days.map((day, index) => {
              const selected = day === active;
              return (
                <button key={day.date} type="button" data-day={day.date} aria-pressed={selected}
                  aria-current={index === 0 ? "date" : undefined} tabIndex={selected ? 0 : -1}
                  aria-label={`${index === 0 ? "截至今天" : formatDisplayDate(day.date)}，${day.total} 项`}
                  onKeyDown={event => moveCalendarFocus(event, selectDate, "strip")}
                  onClick={() => selectDate(day.date)}>
                  <span aria-hidden className="selection-mark" ref={selected ? marker : undefined} />
                  <span>{index === 0 ? "今天" : index === 1 ? "明天" : WEEKDAYS_ZH[weekdayOf(day.date)]}</span>
                  <time dateTime={day.date}>{formatShortDate(day.date)}</time>
                  {hasItems && <strong>{day.total} 项</strong>}
                </button>
              );
            })}
          </div>
          <div ref={detail} className="outlook-detail" aria-live="polite" aria-atomic="true">
            {!today && preview ? (
              <div className="flex w-full flex-wrap items-center justify-between gap-x-2 border-t border-edge">
                <span>{active.total ? `共 ${groups.filter(([key]) => active[key]).length} 类复习` : "暂无到期项"}</span>
                <Button variant="ghost" className="min-h-11" size="sm" onClick={back}><ChevronLeft size={16} aria-hidden />回到今天</Button>
              </div>
            ) : today && current ? (
              <nav aria-label="复习内容" className="review-categories">
                {choices.map(([key, label, short, hash]) => (
                  <a key={key} href={hash} aria-label={`${label}，待复习 ${active[key]} 项`}
                    aria-current={key === current[0] ? "true" : undefined} onClick={event => {
                      if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                      event.preventDefault();
                      window.history.replaceState(null, "", hash);
                      window.dispatchEvent(new Event(change));
                    }}>
                    {short}<span className="tabular">{active[key]}</span>
                  </a>
                ))}
              </nav>
            ) : active.total === 0 ? <span>暂无到期项</span>
              : groups.map(([kind, label, , href]) => active[kind] > 0 && (
                !today || resting ? <span key={kind}>{label} {active[kind]} 项</span>
                  : <a key={kind} href={href}>{label} {active[kind]} 项</a>
              ))}
          </div>
        </div>
      </section>
      <div ref={panelMotion} className="review-board empty:hidden">
        {!today && preview && <PreviewList day={active} preview={preview} />}
        {choices.map(([key]) => (
          <div key={key} hidden={!today || key !== current[0]}>{panels[key]}</div>
        ))}
      </div>
    </>
  );
}
