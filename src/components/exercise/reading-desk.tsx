"use client";

import { useId, useState, type ReactNode } from "react";
import { BookOpen, PencilLine } from "lucide-react";
import { useSelectionMotion } from "@/components/ui/study-motion";
import styles from "./reading-desk.module.css";

type Pane = "material" | "question";

export function ReadingTabs({ value, select, result, prefix = "pane" }: {
  value: Pane;
  select: (value: Pane) => void;
  result?: boolean;
  prefix?: string;
}) {
  const marker = useSelectionMotion();
  return (
    <div data-testid="mobile-pane-switch" className={styles.switcher}>
      <div role="tablist" aria-label="材料与题目" onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const next = event.key === "Home" ? "material" : event.key === "End" ? "question"
          : event.key === "ArrowLeft" || event.key === "ArrowRight" ? value === "material" ? "question" : "material" : null;
        if (!next) return;
        event.preventDefault();
        select(next);
        event.currentTarget.querySelectorAll("button")[next === "material" ? 0 : 1]?.focus({ preventScroll: true });
      }}>
        {(["material", "question"] as const).map(pane => (
          <button type="button" key={pane} role="tab" aria-selected={value === pane}
            aria-controls={`${prefix}-${pane}`} tabIndex={value === pane ? 0 : -1} onClick={() => select(pane)}>
            <span ref={value === pane ? marker : undefined} aria-hidden className={styles.indicator} />
            {pane === "material" ? <><BookOpen size={16} aria-hidden />查看原文</> :
              <><PencilLine size={16} aria-hidden />{result ? "复做结果" : "作答"}</>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Each pane owns its scroll container, so switching tabs retains both positions. */
export function ReadingDesk({ material, children, result }: { material: ReactNode; children: ReactNode; result?: boolean }) {
  const [pane, setPane] = useState<Pane>("question");
  const prefix = useId();
  return (
    <div className={styles.desk}>
      <ReadingTabs value={pane} select={setPane} prefix={prefix} result={result} />
      <div className={styles.panes}>
        <section id={`${prefix}-material`} aria-label="阅读材料" data-active={pane === "material"} className={styles.material}
          tabIndex={0} data-material-scroll>
          {material}
        </section>
        <section id={`${prefix}-question`} aria-label="作答区" data-active={pane === "question"} className={styles.question}>
          {children}
        </section>
      </div>
    </div>
  );
}
