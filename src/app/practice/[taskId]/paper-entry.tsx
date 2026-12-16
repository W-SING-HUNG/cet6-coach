import { Field, Input, ToggleChip } from "@/components/ui/field";
import { PAPER_CAUSES, PAPER_RESULTS, paperMethod, type PaperPractice } from "@/domain/paper-practice";

interface PaperEntryProps {
  entry: PaperPractice;
  onChange: (value: PaperPractice) => void;
  useSuggestion?: () => void;
}

export function PaperEntry({ entry, onChange, useSuggestion }: PaperEntryProps) {
  const { skill, result } = entry;
  const subjective = skill === "writing" || skill === "translation";
  const causes = Object.entries(PAPER_CAUSES).filter(([, item]) => item.skill === skill);
  const suggestion = paperMethod(entry).action;
  return (
    <div className="space-y-4 pb-4">
      <p className="text-[13px] leading-relaxed text-content-soft">
        挑一道最值得回看的题。请按封面写全卷名，分项练过的卷不能再算全新模考卷。
      </p>
      <div className="grid gap-3 sm:grid-cols-[3fr_2fr]">
        <Field htmlFor="paper-name" label="卷名">
          <Input id="paper-name" placeholder="如 2024 年 12 月第 1 套" required maxLength={80}
            value={entry.paper} onChange={event => onChange({ ...entry, paper: event.target.value })} />
        </Field>
        <Field htmlFor="paper-question" label={subjective ? "题目或段落" : "题号"}>
          <Input id="paper-question" placeholder={subjective ? "如 第 2 段第 1 句" : skill === "reading" ? "如 第 46 题" : "如 第 3 题"}
            required maxLength={40} value={entry.question} onChange={event => onChange({ ...entry, question: event.target.value })} />
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-content">首答结果 · 按第一次独立作答记录</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(PAPER_RESULTS) as (keyof typeof PAPER_RESULTS)[]).map(key => (
            <ToggleChip key={key} active={key === result} className="min-h-11"
              onClick={() => onChange({ ...entry, result: key, cause: key === "wrong" || key === "unsure" ? entry.cause : undefined })}>
              {PAPER_RESULTS[key]}
            </ToggleChip>
          ))}
        </div>
        {subjective ? (
          <p className="mt-2 text-[13px] text-content-soft">写译可以有多种表达。还没收到可靠批注时，选「待核对」。</p>
        ) : null}
      </fieldset>
      {result === "wrong" || result === "unsure" ? (
        <fieldset>
          <legend className="text-sm font-medium text-content">最主要的错因 · 选填</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {causes.map(([key, cause]) => (
              <ToggleChip key={key} active={key === entry.cause} className="min-h-11"
                onClick={() => onChange({ ...entry, cause: key === entry.cause ? undefined : key as PaperPractice["cause"] })}>
                {cause.label}
              </ToggleChip>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor="paper-answer" label="我的首答 · 选填">
          <Input id="paper-answer" maxLength={120} placeholder={subjective ? "原稿中的一句" : "如 B"}
            value={entry.answer ?? ""} onChange={event => onChange({ ...entry, answer: event.target.value || undefined })} />
        </Field>
        <Field htmlFor="paper-expected" label="核对依据 · 选填">
          <Input id="paper-expected" maxLength={120} placeholder={subjective ? "批注或改法" : "正确选项和原文关键词"}
            value={entry.expected ?? ""} onChange={event => onChange({ ...entry, expected: event.target.value || undefined })} />
        </Field>
      </div>
      <div className="rounded-md bg-accent-soft px-3 py-3 text-sm leading-relaxed text-content">
        <p aria-live="polite"><strong className="font-medium text-accent">建议练法 · </strong>{suggestion}</p>
        {useSuggestion ? (
          <button type="button" className="mt-1 min-h-10 text-[13px] font-semibold text-accent hover:underline"
            onClick={useSuggestion}>填入「下次怎么做」</button>
        ) : null}
      </div>
    </div>
  );
}
