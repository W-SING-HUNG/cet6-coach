import { useState } from "react";
import { ArrowRight, Check, FilePenLine, Pencil, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import type { EditDrill } from "./drill-draft";
import { Field, Input, ToggleChip } from "@/components/ui/field";
import { PAPER_CAUSES, PAPER_RESULTS, paperMethod, type PaperPractice } from "@/domain/paper-practice";

export function paperIssue(entry: PaperPractice) {
  if (!/[\p{L}\p{N}]/u.test(entry.paper)) return "请在纸质卷记录中补上卷名，或选「本次不附上」。";
  if (!/[\p{L}\p{N}]/u.test(entry.question)) return "请在纸质卷记录中补上题号或题目，或选「本次不附上」。";
  return null;
}

export function PaperNote({ entry, attached, edit, suggest, suggested }: {
  entry: PaperPractice;
  attached: boolean;
  edit: EditDrill;
  suggest: boolean;
  suggested: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = attached && paperIssue(entry);
  const summary = attached && [entry.paper, entry.question].filter(v => v.trim()).join(" · ");
  function close() {
    setError(null);
    setOpen(false);
  }

  return (
    <StudyDialog open={open} onOpenChange={next => next ? setOpen(true) : close()} className="sm:max-w-xl"
      trigger={
        <button type="button" aria-label={attached ? "编辑纸质卷记录" : "记录纸质卷题号和错因"}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-md border border-edge bg-surface px-3 py-2.5 text-left text-sm text-content transition-colors hover:border-accent">
          <FilePenLine size={17} aria-hidden className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium [overflow-wrap:anywhere]">{summary || "记录纸质卷题号和错因"}</span>
            {attached && <span className={`mt-1 block text-[13px] ${missing ? "text-warn" : "text-content-soft"}`}>
              {missing ? "待补全 · 请填写卷名和题号" : [PAPER_RESULTS[entry.result], entry.cause && PAPER_CAUSES[entry.cause].label].filter(Boolean).join(" · ")}
            </span>}
          </span>
          {attached ? <Pencil size={16} aria-hidden className="shrink-0 text-accent" />
            : <><span className="text-xs text-content-soft">选填</span><Plus size={18} className="text-accent" aria-hidden /></>}
        </button>
      }>
      <div className="flex items-center justify-between border-b border-edge px-5 py-2">
        <StudyDialogTitle className="text-base font-semibold text-content">纸质卷 · 记录一道题</StudyDialogTitle>
        <Button variant="ghost" className="size-11 shrink-0 px-0" aria-label="返回复盘" onClick={close}><X size={18} aria-hidden /></Button>
      </div>
      <form className="flex min-h-0 flex-col" onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        const problem = paperIssue(entry);
        if (problem) return setError(problem);
        edit({ attached: true });
        close();
      }}>
        <div className="paper-reflection min-h-0 overflow-y-auto overscroll-contain px-5 pt-4 sm:px-6">
          <PaperEntry entry={entry} onChange={value => {
            setError(null);
            edit({ entry: value, attached: true });
          }} useSuggestion={suggest ? () => edit({ attached: true, nextDraft: null }) : undefined}
            suggested={suggested} />
        </div>
        <div className="space-y-2 border-t border-edge px-5 py-3">
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={() => {
              if (attached) edit({ attached: false, ...(suggested && { nextDraft: "" }) });
              close();
            }}>{attached ? "本次不附上" : "返回"}</Button>
            <Button type="submit" className="min-h-11">带回复盘 <ArrowRight aria-hidden size={16} /></Button>
          </div>
        </div>
      </form>
    </StudyDialog>
  );
}

interface PaperEntryProps {
  entry: PaperPractice;
  onChange: (value: PaperPractice) => void;
  useSuggestion?: () => void;
  suggested: boolean;
}

function PaperEntry({ entry, onChange, useSuggestion, suggested }: PaperEntryProps) {
  const { skill, result } = entry;
  const subjective = skill === "writing" || skill === "translation";
  const causes = Object.entries(PAPER_CAUSES).filter(([, item]) => item.skill === skill);
  const suggestion = paperMethod(entry).action;
  return (
    <div className="space-y-4 pb-4">
      <p className="text-[13px] leading-relaxed text-content-soft">
        挑一道最值得回看的题。请按封面写全卷名，分项练过的卷不能再算全新模考卷。
      </p>
      <div className="grid gap-3 min-[370px]:grid-cols-[3fr_2fr]">
        <Field htmlFor="paper-name" label="卷名">
          <Input data-initial-focus id="paper-name" placeholder="如 2024 年 12 月一套" required maxLength={80}
            value={entry.paper} onChange={event => onChange({ ...entry, paper: event.target.value })} />
        </Field>
        <Field htmlFor="paper-question" label={subjective ? "题目或段落" : "题号"}>
          <Input id="paper-question" placeholder={subjective ? "如 第 2 段" : skill === "reading" ? "如 第 46 题" : "如 第 3 题"}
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
      <div className="grid gap-3 min-[370px]:grid-cols-2">
        <Field htmlFor="paper-answer" label="我的首答 · 选填">
          <Input id="paper-answer" maxLength={120} placeholder={subjective ? "原稿中的一句" : "如 B"}
            value={entry.answer ?? ""} onChange={event => onChange({ ...entry, answer: event.target.value || undefined })} />
        </Field>
        <Field htmlFor="paper-expected" label="核对依据 · 选填">
          <Input id="paper-expected" maxLength={120} placeholder={subjective ? "批注或改法" : "如 D · 末段转折"}
            value={entry.expected ?? ""} onChange={event => onChange({ ...entry, expected: event.target.value || undefined })} />
        </Field>
      </div>
      <div className="rounded-md bg-accent-soft px-3 py-3 text-sm leading-relaxed text-content">
        <p aria-live="polite"><strong className="font-medium text-accent">建议练法 · </strong>{suggestion}</p>
        {suggested && <p role="status" className="mt-2 flex items-center gap-1.5 text-accent">
          <Check size={15} aria-hidden />已填入「下次怎么做」
        </p>}
        {useSuggestion ? (
          <button type="button" className="mt-1 min-h-10 text-[13px] font-semibold text-accent hover:underline"
            onClick={useSuggestion}>填入「下次怎么做」</button>
        ) : null}
      </div>
    </div>
  );
}
