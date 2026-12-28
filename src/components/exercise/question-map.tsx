"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Bookmark, Check, Grid2X2, MinusCircle, SkipForward, X } from "lucide-react";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import { cn } from "@/lib/client-utils";
import { SidePanel } from "./workspace";
import styles from "./workspace.module.css";

export type Cell = {
  label: string;
  number: number;
  state: "未作答" | "已作答" | "已跳过" | "正确" | "答错" | "留空" | "已核对" | "待核对";
  marked?: boolean;
};
type MapProps = {
  cells: Cell[];
  index: number;
  go: (index: number) => void;
  disabled?: boolean;
};

function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const grid = event.currentTarget.closest("ul");
  if (!grid) return;
  const cells = grid.querySelectorAll<HTMLButtonElement>("button[data-cell]");
  const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length;
  const moves: Record<string, number> = {
    ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: index - columns,
    ArrowDown: index + columns, Home: 0, End: cells.length - 1,
  };
  if (!Object.hasOwn(moves, event.key)) return;
  event.preventDefault();
  cells[moves[event.key]]?.focus();
}

const icons = {
  已作答: Check, 未作答: null, 已跳过: SkipForward,
  正确: Check, 答错: X, 留空: MinusCircle, 已核对: Check, 待核对: null,
};

export function QuestionGrid({ cells, index, go, disabled, wide }: MapProps & { wide?: boolean }) {
  return (
    <ul className={cn(styles.grid, wide && styles.wide)}>
      {cells.map(({ number, label, state, marked }, i) => {
        const Icon = icons[state];
        return <li key={number}>
          <button type="button" disabled={disabled} data-cell="" data-state={state}
            data-initial-focus={index === i || undefined} aria-current={index === i || undefined}
            aria-label={label} onClick={() => go(i)} onKeyDown={event => moveFocus(event, i)}>
            {number}
            {Icon && <Icon aria-hidden className={styles.state} size={12} strokeWidth={2.7} />}
            {marked && <Bookmark aria-hidden className={styles.pin} size={14} />}
          </button>
        </li>;
      })}
    </ul>
  );
}

export function FlagButton({ marked, onClick, disabled }: { marked: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} aria-pressed={marked} onClick={onClick}
      className="ml-auto inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm px-2 text-[13px] font-medium text-content-soft hover:bg-surface-sunken aria-pressed:bg-warn-soft aria-pressed:text-warn">
      <Bookmark aria-hidden className={cn("size-4", marked && "fill-current")} /><span className="max-[359px]:sr-only">{marked ? "已标记" : "标记"}</span>
    </button>
  );
}

function summary(cells: Cell[]) {
  const available = cells.length;
  const answered = cells.filter(cell => cell.state === "已作答").length;
  const skipped = cells.filter(cell => cell.state === "已跳过").length;
  const marked = cells.filter(cell => cell.marked).length;
  return { available, answered, skipped, marked, remaining: available - answered - skipped };
}

function MapBody({ cells, ...props }: MapProps) {
  const { remaining, skipped, marked } = summary(cells);
  return <>
    <QuestionGrid cells={cells} {...props} />
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-content-soft">
      <span className="flex items-center gap-1"><span className="size-3 rounded-[3px] border border-edge-strong" />未答 {remaining}</span>
      {skipped > 0 && <span className="flex items-center gap-1"><SkipForward size={14} aria-hidden />跳过 {skipped}</span>}
      {marked > 0 && <span className="flex items-center gap-1"><Bookmark className="fill-warn text-warn" size={13} aria-hidden />标记 {marked}</span>}
    </div>
  </>;
}

export function QuestionMap({ children, ...props }: MapProps & { children?: ReactNode }) {
  const { answered, available } = summary(props.cells);
  return (
    <SidePanel title="答题卡" value={answered} total={available} status={<span role="status">已作答 {answered}/{available}</span>}>
      <MapBody {...props} />
      {children}
    </SidePanel>
  );
}

export function QuestionPicker({ always, ...props }: MapProps & { always?: boolean }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { answered, available } = summary(props.cells);
  // 平板转为宽屏后，侧栏接替弹层。阅读双栏仍使用弹层。
  useEffect(() => {
    const button = trigger.current;
    if (!open || always || !button || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!button.getClientRects().length) setOpen(false);
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, [open, always]);

  function focusAfterResize() {
    const button = trigger.current;
    if (always || !button || button.getClientRects().length) return null;
    return button.closest("main")?.querySelector<HTMLButtonElement>('aside button[data-cell][aria-current="true"]');
  }
  return (
    <StudyDialog open={open} onOpenChange={setOpen} returnFocus={focusAfterResize} trigger={
      <button ref={trigger} type="button" disabled={props.disabled} className={cn(styles.picker, !always && styles.compact)} aria-label="答题卡">
        <Grid2X2 size={16} aria-hidden />答题卡
      </button>
    }>
      <div className="flex items-center gap-3 border-b border-edge px-5 py-2">
        <StudyDialogTitle className="text-lg font-semibold">答题卡</StudyDialogTitle>
        <span className="tabular text-sm text-content-soft">已作答 {answered}/{available}</span>
        <button type="button" aria-label="关闭答题卡" className="ml-auto grid size-11 place-items-center rounded-sm hover:bg-surface"
          onClick={() => setOpen(false)}><X size={18} aria-hidden /></button>
      </div>
      <div className="scroll-region overflow-auto p-5">
        <MapBody {...props} go={i => { setOpen(false); props.go(i); }} />
      </div>
    </StudyDialog>
  );
}
