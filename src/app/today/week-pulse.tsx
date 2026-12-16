"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChartNoAxesColumn } from "lucide-react";
import { cn, formatShortDate } from "@/lib/client-utils";
import { Panel } from "@/components/ui/panel";

export function WeekPulse({
  activity,
}: {
  activity: Array<{ date: string; minutes: number; tasksCompleted: number }>;
}) {
  const [selectedDate, selectDate] = useState<string | null>(null);
  const selected = activity.find((day) => day.date === selectedDate);
  const max = Math.max(...activity.map((a) => a.minutes), 60);
  const totalMinutes = activity.reduce((sum, a) => sum + a.minutes, 0);
  const activeDays = activity.filter((a) => a.minutes > 0 || a.tasksCompleted > 0).length;

  return (
    <Panel as="div">
      <div className="flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold text-content">
          <ChartNoAxesColumn className="size-5 text-accent" aria-hidden />近 7 天
        </h2>
        <Link href="/progress" className="inline-flex min-h-9 items-center gap-1 text-[13px] font-medium text-accent hover:underline">
          查看进度 <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      </div>
      <p className="mt-1 text-[13px] text-content-soft">
        共记录 <strong className="tabular text-base text-content">{totalMinutes}</strong> 分钟，
        <strong className="tabular text-base text-content">{activeDays}</strong> 天有学习记录
      </p>

      <div className="mt-4 grid grid-cols-7 gap-0.5">
        {activity.map((day, index) => {
          const height = day.minutes === 0 ? 0 : Math.max(5, Math.round((day.minutes / max) * 100));
          const active = selectedDate === day.date;
          return (
            <button
              key={day.date}
              type="button"
              aria-label={`${day.date}，${day.minutes} 分钟，完成 ${day.tasksCompleted} 项任务`}
              aria-pressed={active}
              onClick={() => selectDate(active ? null : day.date)}
              className="group flex min-w-0 flex-col items-center gap-2 rounded-sm py-2 text-content-soft transition-colors hover:bg-surface aria-pressed:bg-accent-soft aria-pressed:text-accent"
            >
              <span className="tabular text-xs">{day.minutes || "–"}</span>
              <span className="flex h-16 w-4 items-end overflow-hidden rounded-full bg-surface-sunken group-hover:bg-accent/15">
                <span
                  className={cn("block w-full rounded-full transition-[height] duration-500", active ? "bg-accent" : "bg-accent/75")}
                  style={{ height: `${height}%` }}
                />
              </span>
              <span className="tabular text-[11px]">
                {index === activity.length - 1 ? "今天" : formatShortDate(day.date)}
              </span>
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-2 border-t border-edge pt-3 text-xs leading-relaxed text-content-faint">
        {selected
          ? `${formatShortDate(selected.date)} · ${selected.minutes} 分钟，完成 ${selected.tasksCompleted} 项任务`
          : "点选日期，查看当天的时长和任务完成情况。"}
      </p>
    </Panel>
  );
}
