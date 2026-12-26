"use client";

import Link from "next/link";
import { useState } from "react";
import { CalendarDays, ArrowRight } from "lucide-react";
import type { ReviewSchedule } from "@/domain/review-outlook";
import { formatDisplayDate } from "@/lib/date";
import { formatShortDate } from "@/lib/client-utils";
import { useSelectionMotion, useValueMotion } from "@/components/ui/study-motion";

const groups = [
  ["notes", "重点笔记", "#notes"], ["reading", "阅读错题", "#reading-due-heading"],
  ["lessons", "短课复练", "/practice/coach"], ["exercises", "专项复习", "#other-review-heading"],
] as const;

export function Outlook({ schedule, mode }: { schedule: ReviewSchedule; mode: "available" | "rest" | "locked" }) {
  const { days, nextDate, overdue } = schedule;
  const [selected, setSelected] = useState(0);
  const active = days[selected];
  const marker = useSelectionMotion();
  const detail = useValueMotion<HTMLDivElement>(selected);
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
          : "完成练习后，有到期日的内容会自动排进来。"}</p>
      </div>
      <div className="outlook-days">
        <div role="group" aria-label="按日期查看复习量">
          {days.map((day, index) => <button key={day.date} type="button" aria-pressed={selected === index}
            aria-label={`${index === 0 ? "截至今天" : formatDisplayDate(day.date)}，${day.total} 项`}
            onClick={() => setSelected(index)}>
            <span aria-hidden className="selection-mark" ref={selected === index ? marker : undefined} />
            <span>{index === 0 ? "今天" : index === 1 ? "明天" : formatShortDate(day.date)}</span>
            <strong>{day.total || "–"}</strong>
          </button>)}
        </div>
        <div ref={detail} className="outlook-detail" aria-live="polite" aria-atomic="true">
          <span className="sr-only">{formatDisplayDate(active.date)}</span>
          {active.total === 0 ? <span>{selected ? "这一天暂时没有到期项。" : "选择日期，查看已安排的复习。"}</span>
            : groups.map(([kind, label, href]) => active[kind] > 0 && (
              selected || resting ? <span key={kind}>{label} {active[kind]} 项</span>
                : <Link key={kind} href={href}>{label} {active[kind]} 项 <ArrowRight size={14} aria-hidden /></Link>
            ))}
        </div>
      </div>
    </section>
  );
}
