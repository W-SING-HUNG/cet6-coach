"use client";

import { useValueMotion } from "@/components/ui/study-motion";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { mockStandard, SPRINT_TARGET } from "@/domain/full-mock";

export function TargetScoreField({ id, value, onChange, error, compact, disabled }: {
  id: string;
  value: string;
  onChange: (score: string) => void;
  error?: string;
  compact?: boolean;
  disabled?: boolean;
}) {
  const score = Number(value);
  const valid = Number.isInteger(score) && score >= 220 && score <= 710;
  const sprint = valid && score >= SPRINT_TARGET;
  const standard = mockStandard(score);
  const trainingLine = useValueMotion<HTMLParagraphElement>(Number(sprint));
  return (
    <Field label="目标分数" htmlFor={id} error={error} className="min-w-0">
      <div className="flex gap-2">
        <Input id={id} disabled={disabled} type="number" inputMode="numeric" required min={220} max={710} value={value}
          aria-describedby={id + "-hint"} onChange={(event) => onChange(event.target.value)}
          className="tabular min-w-0 scroll-mt-24" />
        <Button type="button" disabled={disabled} aria-pressed={sprint} variant={sprint ? "primary" : "secondary"}
          className="shrink-0 gap-1 px-3 text-[13px]" icon={<Zap aria-hidden className="size-4" />} onClick={() => onChange(String(SPRINT_TARGET))}>
          {SPRINT_TARGET}+ 冲刺
        </Button>
      </div>
      <p ref={trainingLine} id={id + "-hint"} aria-live="polite" className={compact ? "score-hint" : "text-[13px] leading-relaxed text-content-soft"}>
        {!valid ? "六级目标分数可填 220 到 710 之间的整数。" : compact
          ? <>训练线 · 听力 {standard.listening}/25、阅读 {standard.reading}/30</>
          : <>寒假整卷验收每套至少答对听力 {standard.listening}/25、阅读 {standard.reading}/30。保存后按新目标复核，原成绩保留。</>}
      </p>
    </Field>
  );
}
