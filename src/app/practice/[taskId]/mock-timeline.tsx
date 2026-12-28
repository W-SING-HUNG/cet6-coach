import { Timer } from "lucide-react";
import { WRITTEN_EXAM_DURATION_MINUTES } from "@/domain/paper";
import { clockText, MOCK_LIMIT_SECONDS } from "@/domain/study-clock";

const stages = [
  { label: "写作", end: 30 },
  { label: "听力", end: 60 },
  { label: "阅读", end: 100 },
  { label: "翻译", end: WRITTEN_EXAM_DURATION_MINUTES },
];

function currentStage(seconds: number) {
  return stages.findIndex(({ end }) => seconds < end * 60);
}

export function mockStage(seconds: number) {
  const index = currentStage(seconds);
  if (index < 0) return "已到整卷时限，请停笔并记录用时。";
  const { label, end } = stages[index];
  const next = stages[index + 1];
  return `${label} · 第 ${end} 分钟${next ? "转" + next.label : "停笔"}`;
}

export function MockTimeline({ seconds, started }: { seconds: number; started: boolean }) {
  const current = started ? currentStage(seconds) : -1;
  const stage = stages[current];

  return (
    <div className={started ? undefined : "mt-4 border-t border-edge pt-4"}>
      {started ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="font-semibold text-content">
            {stage ? (
              <>{stage.label}剩余 <span className="tabular text-xl text-accent">{clockText(stage.end * 60 - seconds)}</span></>
            ) : "已到停笔时间"}
          </h2>
          {stage && <span className="tabular text-sm text-content-soft">整卷剩余 {clockText(MOCK_LIMIT_SECONDS - seconds)}</span>}
        </div>
      ) : (
        <h3 className="flex items-center gap-2 text-sm font-semibold text-content">
          <Timer className="size-4 text-accent" aria-hidden /> 作答顺序
        </h3>
      )}
      <ol aria-label="整卷作答顺序" className="mock-timeline tabular">
        {stages.map(({ label, end }, i) => {
          const start = stages[i - 1]?.end ?? 0;
          return (
            <li key={label} aria-current={i === current ? "step" : undefined}
              data-elapsed={started && seconds >= end * 60 || undefined}>
              <span className="font-semibold">{label}</span>
              <span>{started ? `${start}–${end} 分` : `${end - start} 分钟`}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
