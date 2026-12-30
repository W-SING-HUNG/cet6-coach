import Link from "@/components/ui/study-link";
import { ArrowLeft, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Ridgeline } from "@/components/nav/ridgeline";
import { Brand } from "@/components/nav/brand";
import { Button } from "@/components/ui/button";
import { ProgressFill } from "@/components/ui/progress-fill";
import { cn } from "@/lib/client-utils";
import type { ReactNode } from "react";
import styles from "./workspace.module.css";

export function ExerciseBar({ title, back, children, progress }: {
  title: string;
  back?: { href: string; label: string; onLeave?: () => void };
  children?: ReactNode;
  progress?: Progress;
}) {
  return (
    <header className={styles.bar}>
      <div className={styles.barInner}>
        {back && <Link href={back.href} aria-label={back.label} title={back.label}
          onClick={event => {
            if (event.button === 0 && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey)
              back.onLeave?.();
          }} className={styles.back}>
          <ArrowLeft size={19} aria-hidden />
        </Link>}
        <Brand className={styles.brand} />
        <h1>{title}</h1>
        <div className={cn(styles.tools, "reading-controls")}>{children}</div>
      </div>
      {progress && <ExerciseProgress {...progress} />}
    </header>
  );
}

export function ExerciseLayout({ children, side }: { children: ReactNode; side: ReactNode }) {
  return <div className={styles.layout}>
    <div className={styles.main}>{children}</div>
    <aside className={styles.side}>{side}</aside>
  </div>;
}

export function QuestionSheet({ children, className }: { children: ReactNode; className?: string }) {
  return <section data-question-sheet="" className={cn(styles.sheet, className)}>{children}</section>;
}

export function QuestionHeading({ children, meta }: { children: ReactNode; meta?: ReactNode }) {
  return <div className={styles.heading}>{children}{meta && <div className={styles.meta}>{meta}</div>}</div>;
}

type Progress = { value: number; total: number; compact?: boolean };

/** Keep progress tied to the count of answers even when a learner jumps between questions. */
function ExerciseProgress({ value, total, compact }: Progress) {
  if (total < 1) return null;
  return (
    <div className={cn(styles.track, compact && styles.compactTrack)}
      role="progressbar" aria-label="本组作答进度" aria-valuemin={0}
      aria-valuemax={total} aria-valuenow={value} aria-valuetext={`已完成 ${value} / ${total} 题`}>
      <ProgressFill value={value} total={total} />
    </div>
  );
}

export function SidePanel({ title, status, children, value, total }: {
  title: string; status: ReactNode; children: ReactNode; value: number; total: number;
}) {
  return <section className={styles.panel} aria-label={title}>
    <div className={styles.panelTitle}>
      <h2>{title}</h2>
      <div className="tabular text-sm text-content-soft">{status}</div>
      <Ridgeline className={styles.range} />
      <ExerciseProgress value={value} total={total} />
    </div>
    <div className={styles.panelBody}>{children}</div>
  </section>;
}

export function QuestionFooter({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}

export function QuestionActions({ index, total, go, disabled, children, last }: {
  index: number; total: number; go: (index: number) => void; disabled: boolean; children?: ReactNode; last: ReactNode;
}) {
  return <QuestionFooter>
    <Button variant="secondary" onClick={() => go(index - 1)} disabled={!index || disabled}>
      <ChevronLeft size={16} aria-hidden />上一题
    </Button>
    {children}
    {index + 1 < total ? (
      <Button onClick={() => go(index + 1)} disabled={disabled}>下一题<ChevronRight size={16} aria-hidden /></Button>
    ) : last}
  </QuestionFooter>;
}

export function StepStatus({ active, done, label, number }: {
  active: boolean; done: boolean; label: string; number: number;
}) {
  return <li className={styles.step} aria-current={active ? "step" : undefined} data-done={done}>
    <span aria-hidden>{done ? <Check size={15} /> : number}</span>
    {label}
    <small>{done ? "已完成" : active ? "当前" : "待练"}</small>
  </li>;
}
