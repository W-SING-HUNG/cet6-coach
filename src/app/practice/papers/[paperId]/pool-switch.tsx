"use client";

import { sessionArgs } from "@/lib/study-session";
import { useState, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { Notice } from "@/components/ui/states";
import { PAPER_POOLS, PAPER_POOL_LABELS, type PaperPool } from "@/domain/paper";
import { cn } from "@/lib/utils";
import { setPaperPoolAction } from "../actions";

/**
 * 训练池 / 模考保留的切换。
 *
 * 为什么做成显式按钮而不是自动判断：这是**用户的备考策略**，
 * 不是系统能从进度推断出来的结论。把"我打算留到模考"这种意图
 * 交给算法猜，就会出现"系统擅自把卷子算成已练习"的错误。
 */
export function PoolSwitch({ paperId, pool }: { paperId: string; pool: PaperPool }) {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function choose(next: PaperPool) {
    if (next === pool || pending) return;
    setError(null);
    setSaved(false);
    // 与服务端刷新后的训练入口同步显示，避免网络失败时先标成已保留。
    startTransition(async () => {
      try {
        const result = await setPaperPoolAction({ paperId, pool: next }, ...sessionArgs());
        if (result.ok) setSaved(true);
        else setError(result.error);
      } catch {
        setError("暂时无法确认变更是否保存，请刷新页面检查试卷归属。");
      }
    });
  }

  return (
    <div>
      <div
        role="group"
        aria-label="试卷归属"
        className="inline-flex max-w-full flex-wrap gap-1 rounded-md bg-surface p-1"
      >
        {PAPER_POOLS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={pool === value}
            disabled={pending}
            onClick={() => choose(value)}
            className={cn(
              "inline-flex min-h-10 items-center gap-1 rounded-sm px-3 text-sm font-medium transition-colors disabled:opacity-60",
              pool === value ? "bg-surface-raised text-accent shadow-sm" : "text-content-soft hover:text-content",
            )}
          >
            {pool === value ? <Check className="size-4" aria-hidden /> : null}
            {PAPER_POOL_LABELS[value]}
          </button>
        ))}
      </div>
      <span role="status" className="ml-2 inline-flex items-center gap-1 text-[13px] text-content-soft">
        {pending ? <><Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />保存中…</> : saved ? "已保存" : null}
      </span>
      {error ? (
        <Notice tone="danger" className="mt-2">
          {error}
        </Notice>
      ) : null}
    </div>
  );
}
