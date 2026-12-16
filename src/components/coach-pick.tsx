import Link from "next/link";
import { ArrowRight, BookOpenCheck, Clock3, MoveRight, RotateCcw } from "lucide-react";
import { TRACK_LABELS } from "@/domain/coach";
import type { CoachHome } from "@/services/coach";
import { cn } from "@/lib/utils";

export function CoachPick({ home, source }: { home: CoachHome; source: "today" | "practice" | "coach" | "review" }) {
  const { pick, reason } = home;
  const review = source === "review";
  if (source === "today" && (!home.answered || !pick || (home.practicedToday && !home.openCount))) return null;
  if (review && !(home.dueCount || home.openCount)) return null;

  const resume = pick?.phase === "open";
  const due = pick?.phase === "due";
  const spotlight = source === "practice" || source === "coach";
  const Icon = due ? RotateCcw : BookOpenCheck;
  return (
    <section
      aria-label="三分钟短课"
      className={cn("flex min-w-0 flex-wrap items-center gap-x-6 gap-y-4 rounded-lg border p-5 sm:px-6",
        spotlight ? "border-accent/15 bg-accent-soft sm:py-6" : "border-edge bg-surface-raised")}
    >
      <div className="flex min-w-0 flex-[1_1_24rem] items-center gap-5">
        {spotlight ? (
          <span aria-hidden className="hidden size-16 shrink-0 -rotate-6 place-items-center rounded-lg bg-surface-raised text-accent shadow-[4px_5px_0_var(--color-accent)] sm:grid">
            <Icon className="size-8" strokeWidth={1.8} />
          </span>
        ) : null}
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-accent">
            {!spotlight ? <Icon aria-hidden className="size-4" /> : null}
            {review ? "短课复习" : "原创短课"}{pick ? " · " + TRACK_LABELS[pick.track] : ""}{source === "today" ? " · 自选" : ""}
            {pick ? (
              <span className="inline-flex items-center gap-1 text-xs text-content-soft">
                <Clock3 aria-hidden className="size-3.5" />{resume ? "还剩 1 题" : "约 3 分钟"}
              </span>
            ) : null}
          </p>
          <h2 className={cn("mt-1.5 font-semibold text-content", spotlight && "text-xl sm:text-[22px]")}>
            {pick?.title ?? "今天的短课已经练完"}
          </h2>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-content-soft">
            {reason || "可以回看已经学过的方法，到期再独立复练。"}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {pick ? (
          <Link prefetch={false} href={`/practice/coach/${pick.id}`}
            className={cn("group inline-flex min-h-11 items-center gap-2 rounded-sm px-4 font-medium transition-colors",
              spotlight ? "bg-accent text-surface-raised hover:bg-accent-hover" : "bg-accent-soft text-accent hover:bg-accent/15")}>
            {resume ? "继续上次短课" : due ? "开始间隔复练" : "跟我练两题"}
            <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
          </Link>
        ) : null}
        {source !== "coach" ? (
          <Link href="/practice/coach" className="group inline-flex min-h-11 items-center gap-1.5 font-medium text-accent hover:underline">
            全部短课 <MoveRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
          </Link>
        ) : null}
      </div>
    </section>
  );
}
