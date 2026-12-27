"use client";

import { CompletedSentence } from "./completed-sentence";
import { useRef, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { QuestionGrid } from "@/components/exercise/question-map";
import { QuestionHeading, QuestionSheet } from "@/components/exercise/workspace";
import { Button } from "@/components/ui/button";
import type { SubmissionFeedback } from "@/services/practice";
import { cn } from "@/lib/client-utils";

/** Partial submissions include only graded entries. Keep the original question numbers. */
export function VocabularyReview({ details, answers }: {
  details: SubmissionFeedback["details"];
  answers: { id: string; number: number; chosen?: string }[];
}) {
  const [index, setIndex] = useState(() => Math.max(0, details.findIndex(detail => !detail.correct)));
  const sheet = useRef<HTMLDivElement>(null);
  const current = details[index];
  const answer = answers.find(entry => entry.id === current.questionId);
  const cells = details.map((item, i) => {
    const number = answers.find(entry => entry.id === item.questionId)?.number ?? i + 1;
    const state = item.correct ? "正确" : "答错";
    return { number, state, label: `第 ${number} 题，${state}` } as const;
  });
  const nextWrong = details.findIndex((detail, i) => i > index && !detail.correct);
  const firstWrong = details.findIndex(detail => !detail.correct);
  const Icon = current.correct ? CheckCircle2 : XCircle;

  function go(next: number) {
    setIndex(next);
    const node = sheet.current;
    if (node && node.getBoundingClientRect().top < 56) node.scrollIntoView?.({ block: "start" });
  }

  return (
    <div ref={sheet} className="scroll-mt-20">
      <QuestionSheet>
        <QuestionHeading meta={
          nextWrong >= 0 ? <Button className="min-h-11" variant="ghost" onClick={() => go(nextWrong)}>下一道错题</Button>
            : firstWrong >= 0 && index !== firstWrong ? (
              <Button className="min-h-11" variant="ghost" onClick={() => go(firstWrong)}>回到首道错题</Button>
            ) : undefined
        }>
          <h2>逐题结果</h2>
        </QuestionHeading>
        <QuestionGrid cells={cells} index={index} go={go} />
        <div aria-live="polite" aria-atomic="true">
          <article key={current.questionId} className="question-body mt-5 [overflow-wrap:anywhere]">
            <h3 className={cn("flex items-center gap-2 text-sm font-semibold", current.correct ? "text-succ" : "text-danger")}>
              <Icon size={17} aria-hidden />第 {cells[index].number} 题 · {current.correct ? "答对" : "答错"}
            </h3>
            <p lang="en" className="exercise-prompt mt-3">
              <CompletedSentence prompt={current.prompt} word={current.correctAnswer} />
            </p>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[15px] text-content-soft">
              {answer?.chosen && <p>你选了 <strong lang="en" className={current.correct ? "text-accent" : "text-danger"}>{answer.chosen}</strong></p>}
              {(!current.correct || !answer?.chosen) && <p>正确答案 <strong lang="en" className="text-accent">{current.correctAnswer}</strong></p>}
            </div>
            {current.explanation && <p className="mt-4 border-t border-edge pt-4 text-[15px] leading-relaxed text-content">{current.explanation}</p>}
          </article>
        </div>
      </QuestionSheet>
    </div>
  );
}
