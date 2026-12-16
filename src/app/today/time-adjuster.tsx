"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clock, Minus, Moon, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { Notice } from "@/components/ui/states";
import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { setTodayMinutesAction, regeneratePlanAction } from "@/app/actions";
import { cn, minutesLabel } from "@/lib/utils";

const PRESETS = [10, 20, 30, 45, 60, 90] as const;
const INTENSIVE_PRESETS = [20, 45, 60, 90, 130, 150, 180, 210] as const;

export function TimeAdjuster({
  date,
  intensive = false,
  embedded = false,
  availableMinutes,
  regularMinutes,
  isShortDay,
  plannedMinutes,
  completedMinutes,
}: {
  date: string;
  intensive?: boolean;
  embedded?: boolean;
  availableMinutes: number;
  regularMinutes: number;
  isShortDay: boolean;
  plannedMinutes: number;
  completedMinutes: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [shown, setShown] = useOptimistic(availableMinutes);
  const [draft, setDraft] = useState<string | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const remaining = Math.max(0, plannedMinutes - completedMinutes);
  const valid = draft !== "" && Number.isInteger(Number(draft)) && Number(draft) >= 0 && Number(draft) <= 600;

  function closeEditor() {
    setDraft(null);
    editButton.current?.focus();
  }

  // null 恢复常规时间，undefined 只重排，显式 0 表示结束今天。
  function apply(minutes?: number | null) {
    if (pending) return;
    setError(null);
    setNotice("");
    if (draft !== null) closeEditor();
    startTransition(async () => {
      if (minutes !== undefined) setShown(minutes ?? regularMinutes);
      try {
        const result = minutes === undefined
          ? await regeneratePlanAction(date)
          : await setTodayMinutesAction(minutes, { date, minutes: availableMinutes });
        if (!result.ok) {
          setError(result.error);
        } else {
          setNotice(minutes === undefined ? "已重新安排今天的任务。" : "已更新今天的计划。");
        }
      } catch {
        setError("暂时无法确认是否保存成功，请刷新后核对今天的安排。");
      }
      router.refresh();
    });
  }

  return (
    <div className={embedded ? "pt-3" : "coach-panel rounded-lg border border-edge bg-surface-raised p-4 sm:p-5"}>
      <h2 className="flex items-center gap-2 text-base font-semibold text-content">
        <Clock className="size-5 text-accent" aria-hidden />
        今天有多少时间
      </h2>
      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={pending || draft !== null || shown === 0}
          onClick={() => apply(Math.max(0, shown - 10))}
          aria-label="减少 10 分钟"
          className="grid size-10 place-items-center rounded-full bg-surface text-content-soft transition-colors hover:bg-accent-soft hover:text-accent disabled:opacity-50"
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <button
          ref={editButton}
          type="button"
          aria-label={`当前 ${shown} 分钟，手动输入时间`}
          aria-expanded={draft !== null}
          disabled={pending}
          onClick={() => {
            setNotice("");
            setError(null);
            setDraft(draft === null ? String(availableMinutes) : null);
          }}
          className="group inline-flex min-h-11 items-baseline gap-1.5 rounded-sm px-2 transition-colors hover:bg-accent-soft"
        >
          <span key={shown} className="reveal tabular text-3xl leading-none font-semibold text-content">{shown}</span>
          <span className="text-[13px] text-content-soft">分钟</span>
          <Pencil className="size-3.5 text-content-faint group-hover:text-accent" aria-hidden />
        </button>
        <button
          type="button"
          disabled={pending || draft !== null || shown >= 600}
          onClick={() => apply(Math.min(600, shown + 10))}
          aria-label="增加 10 分钟"
          className="grid size-10 place-items-center rounded-full bg-surface text-content-soft transition-colors hover:bg-accent-soft hover:text-accent disabled:opacity-50"
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </div>

      {draft !== null ? (
        <form
          className="mt-3 rounded-sm bg-surface p-3"
          onKeyDown={(event) => {
            if (event.key === "Escape") closeEditor();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) apply(Number(draft));
          }}
        >
          <label className="text-[13px] text-content-soft" htmlFor="today-minutes">今天可用的总时间（分钟）</label>
          <div className="mt-2 flex items-center gap-2">
            <Input
              id="today-minutes"
              className="min-w-0 text-base"
              type="number" min={0} max={600} step={1} required inputMode="numeric"
              autoFocus onFocus={(event) => event.target.select()}
              value={draft} onChange={(event) => setDraft(event.target.value)}
              aria-invalid={!valid} aria-describedby="time-limit"
            />
            <Button type="submit" className="shrink-0 px-3" disabled={!valid} icon={<Check className="size-4" aria-hidden />}>应用</Button>
            <Button variant="ghost" className="size-10 shrink-0 px-0" aria-label="取消修改时间" onClick={closeEditor}>
              <X className="size-4" aria-hidden />
            </Button>
          </div>
          <p id="time-limit" className={cn("mt-2 text-xs", valid ? "text-content-soft" : "text-danger")}>
            请输入 0 到 600 之间的整数，0 表示今天休息。
          </p>
        </form>
      ) : (
        <div className={cn("mt-3 grid gap-1.5", intensive ? "grid-cols-4" : "grid-cols-3")}>
          {(intensive ? INTENSIVE_PRESETS : PRESETS).map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={pending}
              aria-pressed={shown === preset}
              onClick={() => apply(preset)}
              className={cn(
                "tabular min-h-10 rounded-sm border text-xs font-medium transition-colors",
                shown === preset
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-edge text-content-soft hover:border-accent/60 hover:text-accent",
                pending && "cursor-not-allowed opacity-55",
              )}
            >
              {preset} 分钟
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2">
        <button
          type="button"
          disabled={pending || draft !== null || shown === 0}
          aria-pressed={shown === 0}
          onClick={() => apply(0)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-sm bg-surface px-3 text-[13px] font-medium text-content transition-colors hover:bg-accent-soft hover:text-accent aria-pressed:bg-accent-soft aria-pressed:text-accent"
        >
          <Moon className="size-4" aria-hidden />
          {completedMinutes > 0 ? "今天就到这里" : "今天没时间"}
        </button>
        {shown !== regularMinutes ? (
          <button
            type="button"
            disabled={pending || draft !== null}
            onClick={() => apply(null)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-sm text-[13px] font-medium text-accent hover:underline disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            {regularMinutes === 0 ? "恢复今天休息" : "恢复常规时间"}
          </button>
        ) : null}
      </div>

      <p className="mt-2 text-[13px] leading-relaxed text-content-soft">
        {isShortDay && shown > 0
          ? "今天时间少，先做排得下的重点任务。"
          : completedMinutes > 0
            ? "今天的总时间包含已经完成的练习。"
            : "选择时长或点击数字输入，只会调整今天。"}
        {shown !== regularMinutes && regularMinutes > 0 ? `常规 ${regularMinutes} 分钟。` : null}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-edge pt-3 text-[13px]">
        <div>
          <dt className="text-content-faint">计划占用</dt>
          <dd className="tabular mt-1 font-medium text-content">{minutesLabel(plannedMinutes)}</dd>
        </div>
        <div className="border-l border-edge pl-3">
          <dt className="text-content-faint">剩余任务预计</dt>
          <dd className="tabular mt-1 font-medium text-content">{minutesLabel(remaining)}</dd>
        </div>
      </dl>
      <p role="status" className="mt-3 text-[13px] text-accent empty:hidden">
        {pending ? "正在更新今天的计划…" : notice}
      </p>
      {error ? <Notice tone="danger" className="mt-3">{error}</Notice> : null}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <Link href="/settings#study-weekly-rest" className="inline-flex min-h-9 items-center text-xs font-medium text-accent hover:underline">
          {intensive ? "调整每周休息日" : "设置常规时间和休息日"}
        </Link>
        {availableMinutes > 0 ? (
          <button
            type="button"
            disabled={pending || draft !== null}
            onClick={() => apply()}
            className="min-h-9 text-xs text-content-soft hover:underline disabled:opacity-50"
          >
            重新生成计划
          </button>
        ) : null}
      </div>
    </div>
  );
}
