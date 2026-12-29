import { Check, Circle, CircleDot } from "lucide-react";
import { drillSplit } from "@/domain/drill-work";
import { clockText } from "@/domain/study-clock";
import { ProgressFill } from "@/components/ui/progress-fill";
import styles from "@/app/practice/exercise.module.css";

/** Suggested boundaries only. The learner can move to reflection early or keep practising. */
export function DrillPace({ total, reviewOnly, seconds, reviewing, running }: {
  total: number; reviewOnly: boolean; seconds: number; reviewing: boolean; running: boolean;
}) {
  const { practice, rest, review } = drillSplit(total, reviewOnly);
  const parts = [
    { label: "练习", minutes: practice, start: 0 },
    { label: "休息", minutes: rest, start: practice },
    { label: "复盘", minutes: review, start: practice + rest },
  ].filter(part => part.minutes > 0);
  const current = parts.find(part => (part.start + part.minutes) * 60 > seconds);
  const remaining = (reviewing ? total : current ? current.start + current.minutes : total) * 60 - seconds;
  const label = !current ? "超出建议时长" : reviewing ? "距建议结束" : current.label + "还剩";
  return (
    <div className="drill-pace">
      <div className="drill-pace-label">
        <span>{running || seconds ? label : "建议分配"}</span>
        {(running || seconds > 0) && <span className="tabular">{remaining < 0 && "+"}{clockText(Math.abs(remaining))}</span>}
      </div>
      <div aria-hidden className="flex gap-1">
        {parts.map(part =>
          <div key={part.label} className={styles.track} style={{ flex: part.minutes }}>
            <ProgressFill value={seconds - part.start * 60} total={part.minutes * 60} />
          </div>)}
      </div>
      <ol aria-label="建议用时" className="drill-pace-parts">
        {parts.map(part => {
          const active = running || seconds > 0;
          const reached = active && (reviewing ? part.label === "复盘" : part === current);
          const past = (part.start + part.minutes) * 60 <= seconds;
          const Icon = past ? Check : reached ? CircleDot : Circle;
          return (
            <li key={part.label} aria-current={reached ? "step" : undefined}>
              <Icon size={15} aria-hidden /> {part.label}
              <span className="tabular">{part.minutes} 分钟</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
