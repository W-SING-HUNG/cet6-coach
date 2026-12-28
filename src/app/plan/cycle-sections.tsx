"use client";

import { useState, type ReactNode } from "react";
import { ViewSwitcher } from "@/components/ui/view-switcher";

const sections = [
  ["stages", "阶段进度"], ["mocks", "整卷安排"], ["term", "开学后"],
] as const;

export function CycleSections({ stages, mocks, term }: {
  stages: ReactNode;
  mocks: ReactNode;
  term: ReactNode;
}) {
  const [section, select] = useState<typeof sections[number][0]>("stages");
  const selected = section === "term" && !term ? "stages" : section;

  return (
    <div className="cycle-sections grid min-w-0 items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
      data-section={selected}>
      <ViewSwitcher label="本轮计划详情" options={term ? sections : sections.slice(0, 2)}
        selected={selected} onSelect={select} />
      {stages}
      <div className="contents lg:block lg:min-w-0">
        {mocks}
        {term}
      </div>
    </div>
  );
}
