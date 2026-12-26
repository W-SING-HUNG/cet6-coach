"use client";

import { useRef, type KeyboardEvent } from "react";
import { diffDays, formatDisplayDate, weekdayOf } from "@/lib/date";
import { cn, minutesLabel } from "@/lib/utils";
import { useSelectionMotion, useValueMotion } from "@/components/ui/study-motion";

type CalendarCell = {
  date: string;
  availableMinutes: number;
  mock?: string;
  holiday?: boolean;
};

const labels = ["一", "二", "三", "四", "五", "六", "日"];

function dayLabel(day: CalendarCell) {
  const duration = day.availableMinutes ? minutesLabel(day.availableMinutes) : day.holiday ? "大年初一休息" : "休息";
  return `${formatDisplayDate(day.date)} · ${duration}${day.mock ? " · " + day.mock : ""}`;
}

/** 周一为首列。按日历天移动，跨过不可调整的日期也保留原来的星期位置。 */
export function DayGrid({ days, selected, onSelect, lockHolidays = false }: {
  lockHolidays?: boolean;
  days: CalendarCell[];
  selected: CalendarCell;
  onSelect: (date: string) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const marker = useSelectionMotion("grid");
  const detail = useValueMotion<HTMLParagraphElement>(selected.date);
  const offset = (weekdayOf(days[0].date) + 6) % 7;

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!step) return;
    event.preventDefault();
    // 初一在预览里可查看，在编辑区只展示。上下键始终保持同一个星期位置。
    let target = index + step;
    while (lockHolidays && days[target]?.holiday) target += step;
    const next = days[target];
    if (next) {
      grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next.date}"]`)?.focus();
      onSelect(next.date);
    }
  }

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-content-soft" aria-hidden>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-[3px] bg-accent/20" />学习</span>
        <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-[3px] bg-surface-sunken" />休息</span>
        {days.some((day) => day.mock) ? (
          <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-[3px] bg-amber-300" />整卷</span>
        ) : null}
      </div>
      <div ref={grid} role="group" aria-label="学习日历，方向键切换日期" className="grid grid-cols-7 gap-1">
        {labels.map((label) => <span key={label} aria-hidden className="pb-1 text-center text-xs text-content-soft">{label}</span>)}
        {days.map((day, index) => {
          const active = day.date === selected.date;
          const position = offset + diffDays(days[0].date, day.date);
          const monthStart = !index || day.date.endsWith("-01");
          const label = dayLabel(day);
          return (
            <button
              disabled={lockHolidays && day.holiday} type="button" data-day={day.date} key={day.date}
              aria-pressed={active} aria-label={label} title={label}
              style={{ gridColumn: position % 7 + 1, gridRow: Math.floor(position / 7) + 2 }}
              tabIndex={active ? 0 : -1}
              className={cn(
                "tabular min-h-9 cursor-pointer disabled:cursor-not-allowed disabled:text-content-soft rounded-sm font-medium transition-colors hover:ring-1 hover:ring-accent",
                monthStart ? "text-[11px] sm:text-xs" : "text-[13px]",
                active ? "bg-accent-soft font-semibold text-accent" : day.mock ? "bg-amber-100 text-warn"
                  : day.availableMinutes ? "bg-accent/10 text-accent" : "bg-surface-sunken text-content-soft",
                !day.holiday && !day.availableMinutes && "underline decoration-dotted underline-offset-4",
              )}
              onKeyDown={(event) => move(event, index)}
              onClick={() => { if (!active) onSelect(day.date); }}
            >
              <span aria-hidden className="selection-mark" ref={active ? marker : undefined} />
              {day.holiday ? "初一" : (monthStart ? Number(day.date.slice(5, 7)) + "/" : "") + Number(day.date.slice(-2))}
            </button>
          );
        })}
      </div>
      <p ref={detail} className="tabular mt-3 text-sm font-medium text-content" aria-live="polite">{dayLabel(selected)}</p>
    </div>
  );
}
