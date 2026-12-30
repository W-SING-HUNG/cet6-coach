import Link from "@/components/ui/study-link";
import { ArrowRight, CalendarDays, CalendarPlus } from "lucide-react";
import { formatDisplayDate } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { StudyCycleView } from "@/services/study-cycle";

export function StudyCycleSummary({ cycle, resting = false }: {
  cycle: StudyCycleView | null;
  resting?: boolean;
}) {
  if (!cycle) {
    return (
      <Link href="/plan" className="group inline-flex min-h-11 w-fit items-center gap-2 rounded-sm bg-accent-soft px-4 text-sm font-medium text-accent hover:text-accent-hover">
        <CalendarPlus className="size-4" aria-hidden /> 制定阶段计划
        <ArrowRight className="size-4 transition-transform motion-safe:group-hover:translate-x-1" aria-hidden />
      </Link>
    );
  }

  const { calendar, milestones } = cycle;
  const current = calendar.currentPhase;
  const completed = milestones.filter((item) => item.status === "met").length;
  const waiting = calendar.state === "upcoming";
  const title = current
    ? `${cycle.intensive ? "寒假强化 · " : ""}第 ${current.number} ${calendar.shortened || cycle.intensive ? "阶段" : "周"} · ${current.label}`
    : waiting ? `${formatDisplayDate(calendar.startOn)} 开始` : "本轮已结束";
  return (
    <section aria-label="阶段计划" className="flex flex-wrap items-center gap-x-4 rounded-md border border-edge bg-surface-raised px-4 py-3 sm:px-5">
      <span className="hidden size-10 shrink-0 place-items-center rounded-md bg-accent-soft text-accent sm:grid">
        <CalendarDays className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-base font-semibold text-content">{title}</h2>
          <p className="text-[13px] text-content-soft">
            <time dateTime={calendar.endOn}>{formatDisplayDate(calendar.endOn)}</time> 截止
            {!waiting ? ` · 已达成 ${completed}/${milestones.length} 项阶段目标` : ""}
          </p>
        </div>
        {!resting && (!waiting || cycle.risk) ? (
          <p className={cn("mt-1 text-[13px] leading-relaxed", cycle.risk ? "text-warn" : "text-content-soft")}>
            {cycle.message}
          </p>
        ) : null}
      </div>
      <Link href="/plan" className="group inline-flex min-h-11 items-center gap-2 text-sm font-medium text-accent hover:text-accent-hover">
        {waiting ? "调整阶段计划" : "查看阶段计划"}
        <ArrowRight className="size-4 transition-transform motion-safe:group-hover:translate-x-1" aria-hidden />
      </Link>
    </section>
  );
}
