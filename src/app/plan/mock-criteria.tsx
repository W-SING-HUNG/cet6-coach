import { mockStandard } from "@/domain/full-mock";
import { formatDisplayDate } from "@/lib/date";

export function MockCriteria({ targetScore, period }: {
  targetScore?: number;
  period?: { start: string; end: string };
}) {
  const standard = mockStandard(targetScore);
  return (
    <div id="mock-comparison" tabIndex={-1} className="scroll-mt-24 space-y-3 text-sm leading-relaxed text-content-soft">
      <dl className="mock-criteria tabular">
        <div><dt>听力至少答对</dt><dd>{standard.listening}<span> / 25</span></dd></div>
        <div><dt>阅读至少答对</dt><dd>{standard.reading}<span> / 30</span></dd></div>
        <div><dt>用时（分钟）</dt><dd>{standard.minMinutes}–{standard.maxMinutes}</dd></div>
      </dl>
      <p>
        {period && <>取 {formatDisplayDate(period.start)} 至 {formatDisplayDate(period.end)} 的最后两次记录。</>}
        两套不同的新卷至少间隔 {standard.gapDays} 天，均须独立限时做完四部分，写作和翻译都通过复核。
      </p>
      <p className="text-[13px]">
        {targetScore ? <strong className="font-medium text-accent">目标 {targetScore} 分 · </strong> : null}
        由你登记成绩，答对题数不能直接换算为六级分数。
      </p>
    </div>
  );
}
