"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarDays, ArrowRight } from "lucide-react";
import type { ReviewSchedule } from "@/domain/review-outlook";
import { formatDisplayDate, weekdayOf, WEEKDAYS_ZH } from "@/lib/date";
import { formatShortDate } from "@/lib/client-utils";
import { moveCalendarFocus } from "@/components/ui/calendar-navigation";
import { useSelectionMotion, useValueMotion } from "@/components/ui/study-motion";

const groups = [
  ["notes", "重点笔记", "#notes"], ["reading", "阅读错题", "#reading-due-heading"],
  ["lessons", "短课复练", "/practice/coach"], ["exercises", "专项复习", "#other-review-heading"],
] as const;

export function Outlook({ schedule, mode }: { schedule: ReviewSchedule; mode: "available" | "rest" | "locked" }) {
  const { days, nextDate, overdue } = schedule;
  const [selectedDate, selectDate] = useState(days[0].date);
  const active = days.find((day) => day.date === selectedDate) ?? days[0];
  const today = active === days[0];
  const hasItems = days.some((day) => day.total > 0);
  const marker = useSelectionMotion();
  const detail = useValueMotion<HTMLDivElement>(active.date);
  const resting = mode !== "available";
  return (
    <section className="review-outlook" aria-label="七天复习安排">
      <div className="outlook-summary">
        <p><CalendarDays size={16} aria-hidden />{resting ? "今天休息" : "截至今天"}</p>
        <h2>{resting ? (mode === "locked" ? "初一，安心过年" : "休息日")
          : days[0].total ? <>待复习 <strong>{days[0].total}</strong> 项</> : "暂无到期复习"}</h2>
        <p>{resting ? "保留复习记录，今天不用补进度。"
          : overdue ? `含此前到期的 ${overdue} 项。按今天的时间分批完成。`
          : nextDate ? `下一批将于 ${formatDisplayDate(nextDate)} 到期。`
          : "练习后，有到期日的内容会自动排进来。"}</p>
      </div>
      <div className="outlook-days">
        <div role="group" aria-label="按日期查看复习量">
          {days.map((day, index) => {
            const selected = day === active;
            return (
              <button key={day.date} type="button" data-day={day.date} aria-pressed={selected}
                aria-current={index === 0 ? "date" : undefined} tabIndex={selected ? 0 : -1}
                aria-label={`${index === 0 ? "截至今天" : formatDisplayDate(day.date)}，${day.total} 项`}
                onKeyDown={(event) => moveCalendarFocus(event, selectDate, "strip")}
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
          <span className={active.total > 0 ? "sr-only" : undefined}>{formatDisplayDate(active.date)}</span>
          {active.total === 0 ? <span>暂无到期项</span>
            : groups.map(([kind, label, href]) => active[kind] > 0 && (
              !today || resting ? <span key={kind}>{label} {active[kind]} 项</span>
                : <Link key={kind} href={href}>{label} {active[kind]} 项 <ArrowRight size={14} aria-hidden /></Link>
            ))}
        </div>
      </div>
    </section>
  );
}
