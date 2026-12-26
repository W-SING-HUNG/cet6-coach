"use client";

import Link from "next/link";
import { useSelectionMotion } from "@/components/ui/study-motion";

const tabs = [
  ["summary", "学习概览"],
  ["records", "训练记录"],
  ["analysis", "诊断与错因"],
] as const;

export function ProgressTabs({ selected }: { selected: typeof tabs[number][0] }) {
  const marker = useSelectionMotion();
  return (
    <nav aria-label="进度视图" className="progress-tabs grid grid-cols-3 gap-1 rounded-2xl bg-surface-inset/65 p-1 sm:w-[25rem]">
      {tabs.map(([key, label]) => (
        <Link key={key} href={key === "summary" ? "/progress" : "/progress?tab=" + key}
          aria-current={key === selected ? "page" : undefined}
          className="relative inline-flex min-h-11 items-center justify-center rounded-xl text-[13px] font-semibold text-content-soft transition-colors hover:text-accent aria-[current=page]:text-accent sm:text-sm">
          <span aria-hidden className="selection-mark bg-white shadow-sm" ref={selected === key ? marker : undefined} />
          {label}
        </Link>
      ))}
    </nav>
  );
}
