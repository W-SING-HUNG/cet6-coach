import Link from "next/link";
import { ArrowLeft, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Brand } from "@/components/nav/brand";
import { Button } from "@/components/ui/button";
import { ProgressFill } from "@/components/ui/progress-fill";
import { cn } from "@/lib/client-utils";
import type { ReactNode } from "react";
import styles from "./workspace.module.css";

export function ExerciseBar({ title, back, children, status }: {
  title: string;
  back?: { href: string; label: string; onLeave?: () => void };
  children?: ReactNode;
  status?: ReactNode;
}) {
  return (
    <header className={styles.bar}>
      <div className={styles.barInner}>
        {back && <Link href={back.href} prefetch={false} aria-label={back.label} title={back.label}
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
      {status}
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

/** Visual identity stays in the margin, away from the material and controls. */
function SummitRange() {
  return (
    <svg aria-hidden className={styles.range} viewBox="0 0 180 95" fill="none">
      <circle cx="123" cy="33" r="18" fill="#ffcf8b" />
      <path fill="#ccdfd5" d="m6 95 48-45 23 8 24-16 22 10 26-20 31 11v52Z" />
      <path fill="#99bdac" d="m9 95 52-44 11-3 23-27 13 16 7 2 38 37 27-17v36Z" />
      <path fill="#f6fbf5" d="m49 62 13-11 10-3 23-27-7 17-6 3-9 15-7-3Zm46-41 13 16 7 2 22 21-22-13-6-3 2 9-12-16Z" />
      <path fill="#629783" d="m53 95 30-25 10-1 11-17 13 15 10 3 20-3 33-23v51Z" />
      <path fill="#306a5b" d="m97 95 14-16 8-3 12-10 13 6 12-6 24-10v39Z" />
      <path fill="#164e43" d="m117 95 13-10 20 1 14-9 16-5v23Z" />
      <path d="m55 18 5 2 5-5m-23 9 5 2 3-3m19 8 4 1 3-3" stroke="#709683" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function SidePanel({ title, status, children, value, total }: {
  title: string; status: ReactNode; children: ReactNode; value: number; total: number;
}) {
  return <section className={styles.panel} aria-label={title}>
    <div className={styles.panelTitle}>
      <h2>{title}</h2>
      <div className="tabular text-sm text-content-soft">{status}</div>
      <SummitRange />
      <div aria-hidden className={styles.track}><ProgressFill value={value} total={total} /></div>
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
