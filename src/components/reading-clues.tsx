"use client";

import { Fragment, useMemo, useState } from "react";
import { readingGuide } from "@/domain/reading-clues";
import type { TrainingGroupView, TrainingQuestionView } from "@/services/reading-training-view";

export function ReadingClues({ group, question, answer, chosen }: {
  group: TrainingGroupView;
  question: TrainingQuestionView;
  answer: string;
  chosen: string | null;
}) {
  const [opened, setOpened] = useState(false);
  // 只有主动展开当前题才做定位，收起再展开也不用重扫。
  const guide = useMemo(() => opened ? readingGuide(group, question, answer, chosen) : null,
    [opened, group, question, answer, chosen]);
  return (
    <details onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}
      className="mt-3 rounded-sm border border-edge bg-surface px-3 text-[13px] leading-relaxed text-content">
      <summary className="cursor-pointer py-3 font-medium text-accent">回原文找依据</summary>
      {guide ? <p className="pb-3 text-content-soft">{guide.instruction}</p> : null}
      {guide?.excerpts.map(({ title, text, marks }) => (
        <figure className="pb-3" key={title}>
          <figcaption className="mb-1 text-xs font-medium text-content-soft">{title}</figcaption>
          <blockquote lang="en" className="whitespace-pre-wrap border-l-2 border-accent/40 pl-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
            {marks.map(({ start, end }, index) => (
              <Fragment key={start}>
                {text.slice(marks[index - 1]?.end ?? 0, start)}
                <mark className="rounded-sm bg-accent-soft font-semibold text-accent">{text.slice(start, end)}</mark>
              </Fragment>
            ))}
            {text.slice(marks.at(-1)?.end ?? 0)}
          </blockquote>
        </figure>
      ))}
    </details>
  );
}
