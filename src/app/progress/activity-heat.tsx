"use client";

import { useState } from "react";
import { formatDisplayDate, weekdayOf } from "@/lib/date";
import { moveCalendarFocus } from "@/components/ui/calendar-navigation";
import type { Activity } from "@/services/learning-activity";
import { cn, formatShortDate } from "@/lib/client-utils";
import { useSelectionMotion, useValueMotion } from "@/components/ui/study-motion";

const levelClass = [
  "bg-surface text-content-soft",
  "bg-accent/10 text-content",
  "bg-accent/25 text-content",
  "bg-[#38816e] text-white",
  "bg-accent text-white",
];

function level(day: Activity, max: number) {
  if (!day.minutes) return day.sessions > 0 || day.tasksCompleted > 0 ? 1 : 0;
  const ratio = day.minutes / max;
  return ratio < .25 ? 1 : ratio < .5 ? 2 : ratio < .8 ? 3 : 4;
}

function detail(day: Activity) {
  if (!day.sessions && !day.minutes && !day.tasksCompleted) return `${formatDisplayDate(day.date)} · 暂无训练记录`;
  return `${formatDisplayDate(day.date)} · ${day.sessions} 次训练 · ${day.minutes} 分钟 · 完成 ${day.tasksCompleted} 项任务`;
}

/** 热图始终按周对齐。触屏可点选，键盘按上下键可对照不同周的同一天。 */
export function ActivityHeat({ activity }: { activity: Activity[] }) {
  const [date, setDate] = useState("");
  const marker = useSelectionMotion("grid");
  const details = useValueMotion<HTMLParagraphElement>(date);
  if (!activity.length) return null;
  const selected = activity.find((day) => day.date === date) ?? activity.at(-1)!;
  const max = Math.max(...activity.map((a) => a.minutes), 60);
  const offset = (weekdayOf(activity[0].date) + 6) % 7;

  const hasRecords = activity.some((day) => day.sessions || day.minutes || day.tasksCompleted);

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="activity-heading" className="text-base font-semibold">训练量分布</h2>
        {hasRecords && (
          <div className="flex items-center gap-1.5 text-xs text-content-soft" aria-hidden>
            少
            {levelClass.map((shade) => (
              <span key={shade} className={cn("size-2.5 rounded-[3px]", shade)} />
            ))}
            多
          </div>
        )}
      </div>
      <div role="group" aria-label="每日训练活动，按方向键切换日期" className="calendar-days grid grid-cols-7 gap-1 sm:gap-1.5">
        {["一", "二", "三", "四", "五", "六", "日"].map((day) =>
          <span key={day} aria-hidden className="text-center text-xs text-content-soft">{day}</span>
        )}
        {activity.map((day, index) => {
          const active = day.date === selected.date;
          const start = !index || day.date.endsWith("-01");
          return (
            <button
              type="button" key={day.date} data-day={day.date}
              aria-label={detail(day)} aria-pressed={active} aria-current={index === activity.length - 1 ? "date" : undefined}
              tabIndex={active ? 0 : -1}
              style={!index ? { gridColumnStart: offset + 1 } : undefined}
              onClick={() => setDate(day.date)} onKeyDown={(event) => moveCalendarFocus(event, setDate)}
              className={cn(
                "tabular min-h-10 cursor-pointer rounded-sm text-[13px] transition-colors hover:ring-1 hover:ring-accent motion-safe:hover:-translate-y-px",
                levelClass[level(day, max)], start && "text-xs", active && "font-semibold",
              )}>
              <span aria-hidden className="selection-mark" ref={active ? marker : undefined} />
              <time dateTime={day.date}>{start ? formatShortDate(day.date) : Number(day.date.slice(-2))}</time>
            </button>
          );
        })}
      </div>
      <p ref={details} aria-live="polite" className="tabular mt-4 border-t border-edge pt-3 text-[13px] leading-relaxed text-content-soft">{detail(selected)}</p>
    </div>
  );
}
