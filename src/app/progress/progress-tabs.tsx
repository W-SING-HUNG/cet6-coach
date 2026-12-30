"use client";

import Link from "@/components/ui/study-link";
import { useSelectionMotion } from "@/components/ui/study-motion";

const tabs = [
  ["summary", "学习概览"],
  ["records", "训练记录"],
  ["analysis", "诊断与错因"],
] as const;

export function ProgressTabs({ selected }: { selected: typeof tabs[number][0] }) {
  const marker = useSelectionMotion();
  return (
    <nav aria-label="进度视图" className="view-switcher sm:w-[25rem]">
      {tabs.map(([key, label]) => (
        <Link key={key} href={key === "summary" ? "/progress" : "/progress?tab=" + key}
          aria-current={key === selected ? "page" : undefined}>
          <span aria-hidden className="selection-mark" ref={selected === key ? marker : undefined} />
          {label}
        </Link>
      ))}
    </nav>
  );
}
