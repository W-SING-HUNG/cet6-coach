import type { ReactNode } from "react";
import { Check, Eraser, Undo2 } from "lucide-react";
import { Spinner } from "@/components/ui/button";
import styles from "./answer-choice.module.css";

type Radio = {
  name: string;
  value: string;
  selected: boolean;
  required?: boolean;
};
type Choice = {
  letter: string;
  text: string;
  lang?: string;
  disabled?: boolean;
  onChoose: () => void;
} & (
  | { radio: Radio; elimination?: { active: boolean; toggle: () => void }; busy?: never }
  | { radio?: never; elimination?: never; busy: boolean }
);

/** A tap either selects an editable answer or sends a short-lesson response. */
export function AnswerChoice({ letter, text, lang, disabled, onChoose, radio, elimination, busy }: Choice) {
  const selected = radio?.selected || busy;
  const crossed = elimination?.active && !selected;
  const name = `${letter} ${text}` + (elimination?.active ? selected ? "，已划掉，仍是当前答案" : "，已划掉" : "");
  const body = <>
    <span className={styles.letter} lang="en">{letter}</span>
    <span className={crossed ? "line-through" : undefined} lang={lang}>{text}</span>
    {busy ? <Spinner className={styles.check} /> : radio?.selected ? (
      <Check aria-hidden className={styles.check} size={17} strokeWidth={2.5} />
    ) : null}
  </>;

  return (
    <div className={styles.row} data-choice="" data-chosen={!!selected} data-crossed={!!crossed}>
      {radio ? (
        <label className={styles.option}>
          <input type="radio" name={radio.name} value={radio.value} checked={radio.selected} aria-label={name}
            required={radio.required} disabled={disabled} onChange={onChoose} />
          {body}
        </label>
      ) : (
        <button type="button" className={styles.option} aria-label={name} disabled={disabled} aria-busy={busy || undefined} onClick={onChoose}>
          {body}
        </button>
      )}
      {/* Keep strike-out outside the label. It must never select an answer. */}
      {elimination && (
        <button type="button" className={styles.erase} onClick={elimination.toggle} disabled={disabled}
          aria-pressed={elimination.active} aria-label={`${elimination.active ? "恢复" : "排除"}选项 ${letter}`}
          title={elimination.active ? "恢复这个选项" : "划掉这个选项，保留原有答案"}>
          {elimination.active ? <Undo2 size={16} aria-hidden /> : <Eraser size={16} aria-hidden />}
        </button>
      )}
    </div>
  );
}

export function AnswerBank({ paragraphs, children }: { paragraphs?: boolean; children: ReactNode }) {
  return <div className={styles.bank} data-paragraph={paragraphs}>{children}</div>;
}

/** Short, non-lettered choices keep their native radio group and full tap target. */
export function AnswerTile({ radio, text, onChoose, disabled, inUse, paragraph }: {
  radio: Radio;
  text: string;
  onChoose: () => void;
  disabled?: boolean;
  inUse?: boolean;
  paragraph?: boolean;
}) {
  return (
    <label className={styles.tile} data-paragraph={paragraph} data-used={inUse} data-chosen={radio.selected}>
      <input type="radio" name={radio.name} value={radio.value} checked={radio.selected}
        required={radio.required} disabled={disabled} onChange={onChoose} />
      <span lang="en">{text}</span>
      {inUse && <small>已用于其它空</small>}
    </label>
  );
}
