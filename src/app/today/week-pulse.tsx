"use client";

import { useState } from "react";
import Link from "@/components/ui/study-link";
import { ArrowUpRight, ChartNoAxesColumn } from "lucide-react";
import { cn, formatShortDate } from "@/lib/client-utils";
import { moveCalendarFocus } from "@/components/ui/calendar-navigation";
import { Panel } from "@/components/ui/panel";

export function WeekPulse({
  activity,
}: {
  activity: Array<{ date: string; minutes: number; tasksCompleted: number }>;
}) {
  const [selectedDate, selectDate] = useState<string | null>(null);
  const selected = activity.find((day) => day.date === selectedDate);
  const max = Math.max(...activity.map((a) => a.minutes), 1);
  const totalMinutes = activity.reduce((sum, a) => sum + a.minutes, 0);
  const activeDays = activity.filter((a) => a.minutes > 0 || a.tasksCompleted > 0).length;

  return (
    <Panel as="div" className="sm:p-5">
      <div className="-my-2 flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold text-content">
          <ChartNoAxesColumn className="size-5 text-accent" aria-hidden />近 7 天
        </h2>
        <Link href="/progress" className="inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-accent hover:underline">
          查看进度 <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      </div>
      {activeDays > 0 && <p className="mt-3 text-[13px] text-content-soft">
        共记录 <strong className="tabular text-base text-content">{totalMinutes}</strong> 分钟，
        <strong className="tabular text-base text-content">{activeDays}</strong> 天有学习记录
      </p>}

      <div role="group" aria-label="最近七天的学习记录" className="-mx-1 mt-3 grid grid-cols-7 gap-0.5">
        {activity.map((day, index) => {
          const height = day.minutes === 0 ? 0 : Math.max(5, Math.round((day.minutes / max) * 100));
          const today = index === activity.length - 1;
          const active = selectedDate === day.date;
          return (
            <button
              key={day.date}
              type="button"
              aria-label={`${day.date}，${day.minutes} 分钟，完成 ${day.tasksCompleted} 项任务`}
              aria-current={today ? "date" : undefined}
              data-day={day.date}
              tabIndex={(selected ? active : today) ? 0 : -1}
              onKeyDown={event => moveCalendarFocus(event, selectDate, "strip")}
              aria-pressed={active}
              onClick={() => selectDate(active ? null : day.date)}
              className="group flex min-h-11 min-w-0 flex-col items-center justify-center gap-2 rounded-sm py-1.5 text-content-soft transition-colors hover:bg-surface aria-pressed:bg-accent-soft aria-pressed:text-accent"
            >
              {totalMinutes > 0 ? (
                <>
                  <span className="tabular text-xs">{day.minutes || "–"}</span>
                  <span className="flex h-14 w-3.5 items-end overflow-hidden rounded-full bg-surface-sunken group-hover:bg-accent/15">
                    <span
                      className={cn("block w-full rounded-full motion-safe:transition-[height] motion-safe:duration-300", active ? "bg-accent" : "bg-[#498673]")}
                      style={{ height: height + "%" }}
                    />
                  </span>
                </>
              ) : (
                <span className={cn("size-2.5 rounded-full border", day.tasksCompleted > 0 ? "border-accent bg-accent" : "border-edge-strong", today && "border-accent ring-3 ring-accent-soft")} />
              )}
              <time dateTime={day.date} className={cn("tabular text-xs", today && "font-semibold text-accent")}>
                {today ? "今天" : formatShortDate(day.date)}
              </time>
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-3 border-t border-edge pt-3 text-[13px] leading-relaxed text-content-soft">
        {selected
          ? `${formatShortDate(selected.date)} · ${selected.minutes} 分钟，完成 ${selected.tasksCompleted} 项任务`
          : activeDays ? "选择日期，查看当天的训练记录。" : "近 7 天还没有训练记录。"}
      </p>
    </Panel>
  );
}
