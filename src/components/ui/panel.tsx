import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 内容区块。用留白和一条细线划分层级，而不是靠彩色卡片堆叠。 */
export function Panel({
  className,
  children,
  as: Tag = "section",
  ...props
}: HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "article" }) {
  return (
    <Tag
      className={cn("coach-panel min-w-0 rounded-lg border border-edge bg-surface-raised px-4 py-4 sm:px-6 sm:py-5", className)}
      {...props}
    >
      {children}
    </Tag>
  );
}

export function PanelHeader({
  title,
  hint,
  action,
  className,
}: {
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold tracking-tight text-content">{title}</h2>
        {hint ? <p className="mt-0.5 text-[13px] leading-relaxed text-content-faint">{hint}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

const chapters = new Map([
  ["六级阶段计划", "Study plan"], ["整卷登记与复核", "Exam log"], ["练习", "Practice"],
  ["复习队列", "Review"], ["进度", "Progress"], ["设置", "Preferences"],
  ["课程材料", "Materials"], ["真题库", "Exam papers"], ["三分钟短课", "Lessons"],
  ["你的能力画像", "Assessment"],
]);

/** 页面标题区。用于每个顶层路由的第一屏。 */
export function PageHeader({
  eyebrow,
  title,
  lead,
  aside,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  aside?: ReactNode;
}) {
  const chapter = typeof title === "string" ? chapters.get(title) : undefined;
  return (
    <header className="page-title flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-2 text-[12px] font-semibold tracking-wide text-accent">{eyebrow}</p>
        ) : null}
        <div className="title-line">
          <h1 className="text-2xl font-bold text-content sm:text-[30px]">{title}</h1>
          {chapter && !eyebrow && <span lang="en" aria-hidden className="section-label">{chapter}</span>}
        </div>
        {lead ? <p className="page-lead mt-1.5 text-sm leading-relaxed text-content-soft">{lead}</p> : null}
      </div>
      {aside ? <div className="page-actions min-w-0 max-w-full">{aside}</div> : null}
    </header>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn("border-0 border-t border-edge", className)} />;
}
