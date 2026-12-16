"use client";

import styles from "@/app/practice/exercise.module.css";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { ArrowLeft, ArrowUpRight, BookOpen, NotebookPen, Pause, Play, Square, Timer } from "lucide-react";
import { MockForm } from "@/app/plan/mock-log";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { PageHeader, Panel } from "@/components/ui/panel";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
import { Notice } from "@/components/ui/states";
import type { FullMockResult, StudySession, StudyTask } from "@/domain/models";
import { WRITTEN_EXAM_DURATION_MINUTES } from "@/domain/paper";
import { paperCue, paperDetail, paperMethod, type PaperPractice } from "@/domain/paper-practice";
import type { Skill } from "@/domain/types";
import type { PaperGuidance } from "@/services/paper-practice";
import type { GuidedDrillKind } from "@/services/guided-drill";
import { saveGuidedDrillAction } from "./guided-actions";
import { PaperEntry } from "./paper-entry";
import { useDrillTimer } from "./guided-timer";

const prompts: Record<GuidedDrillKind, [string, string, string]> = {
  listening: [
    "从分项练习卷选一段对应题型的原版录音，备好题目，先盖住听力原文和答案。",
    "第一遍按原速听，独立选答案。核对后只回放听错的句子。最后关掉原文，复述这句话。",
    "转折词后面的原因没听清，误选了前半句。",
  ],
  reading: [
    "在练习卷中找对应题组。选词填空看第 26–35 题，段落匹配看第 36–45 题，仔细阅读从第 46 题开始。",
    "先独立限时做题，再给每个错题标出原文证据。说清错误选项改动了哪个条件。",
    "把作者举的反例当成了作者自己的观点。",
  ],
  writing: [
    "选一篇没写过的六级作文题。先读英文指令，在纸上圈出讨论对象与任务要求，收起范文。",
    "按上面的篇幅要求写。逐段标记观点、例子和解释，找出读者可能追问“为什么”的一句并补全。",
    "第二段只有观点，没有能支撑它的例子。",
  ],
  translation: [
    "在六级汉译英真题中选一段含时间、数量或变化的材料，盖住译文，标出需要保留的信息。",
    "先独立翻译，再按信息点逐一核对，检查时态和主谓一致。合上译文，重译最难的一句。",
    "漏译了时间范围，整句时态也跟着出错。",
  ],
  recall: [
    "准备上次的生词、易错表达或错题，盖住答案。",
    "先从记忆中写出答案，再对照检查。用没想起来的表达各造一个新句子，留到下次复查。",
    "能认出短语，但自己写句子时漏了介词。",
  ],
  correction: [
    "拿出自己的错题或上次写的原稿，先不看批注。",
    "重新独立作答，对照答案找出出错的一步。换个例子再试，看看这次能否自己完成。",
    "看解析时觉得会了，换个例子仍然选不出依据。",
  ],
  mock: [
    "备好一整套没做过的六级真题、原版音频和答题纸。先收起答案。",
    "写作 30 分钟 → 听力 30 分钟 → 阅读 40 分钟 → 翻译 30 分钟。全程连续作答，录音只播一遍，用时结束再核对答案。",
    "",
  ],
};

function BackToToday() {
  return (
    <Link href="/today" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-content-soft hover:text-content">
      <ArrowLeft className="size-4" aria-hidden="true" /> 返回今日计划
    </Link>
  );
}

export function GuidedRecap({ task, session }: { task: StudyTask; session: StudySession | null }) {
  const paper = task.contentRef?.paperPractice;
  const method = paper && paperMethod(paper);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <BackToToday />
      <PageHeader title={task.title} eyebrow="已完成" lead={task.rationale} />
      {session ? (
        <Panel>
          <h2 className="font-medium text-content">我的练习记录 · 自报 {session.durationMinutes} 分钟</h2>
          {paper ? (
            <div className="mt-3 space-y-1 rounded-md bg-surface-sunken p-3 text-sm [overflow-wrap:anywhere]">
              <h3 className="font-semibold text-content">{paperCue(paper)}</h3>
              <p className="whitespace-pre-wrap text-content-soft">{paperDetail(paper)}</p>
            </div>
          ) : null}
          {task.contentRef?.recalledTaskIds ? (
            <p className="mt-2 text-sm text-content-soft">本次已核对 {task.contentRef.recalledTaskIds.length} 条错因。</p>
          ) : null}
          <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-content-soft [overflow-wrap:anywhere]">
            {session.feedbackSummary}
          </p>
        </Panel>
      ) : <Notice>本次训练已完成，未留下复盘笔记。</Notice>}
      {method ? (
        <Panel>
          <h2 className="font-medium text-content">下次练习建议</h2>
          <p className="mt-2 text-sm leading-relaxed text-content-soft">{method.action}</p>
          <Link href={`/practice/coach/${method.lessonId}`} className="mt-3 inline-flex min-h-10 items-center gap-1 text-sm font-medium text-accent hover:underline">
            对应短课 <ArrowUpRight aria-hidden className="size-4" />
          </Link>
        </Panel>
      ) : null}
      {task.contentRef?.contentId === "mock" ? (
        <Link className="text-sm font-medium text-accent hover:underline" href="/plan#mock-log">查看整卷模考记录</Link>
      ) : null}
    </div>
  );
}

interface DrillProps {
  task: StudyTask;
  kind: GuidedDrillKind;
  noteLimit?: number;
  reminders: { id: string; title: string; note: string; round: number; overdue: boolean }[];
  guidance?: Pick<PaperGuidance, "title" | "evidence" | "action" | "lessonId">;
  mock?: { today: string; cycleId: string; startOn: string; endOn: string; results: FullMockResult[] };
}

function mockStage(seconds: number) {
  const minutes = seconds / 60;
  if (minutes < 30) return "写作 · 第 30 分钟转听力";
  if (minutes < 60) return "听力 · 第 60 分钟转阅读";
  if (minutes < 100) return "阅读 · 第 100 分钟转翻译";
  if (minutes < WRITTEN_EXAM_DURATION_MINUTES) return "翻译 · 第 130 分钟停笔";
  return "已到整卷时限，请停笔并记录用时。";
}

function RecallChoice({ item }: { item: DrillProps["reminders"][number] }) {
  const [result, choose] = useState<"recalled" | "missed" | null>(null);
  return (
    <div className="mt-1 flex flex-wrap gap-x-4">
      {(["recalled", "missed"] as const).map(value => (
        <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-content">
          <input type="checkbox" form="guided-reflection" value={item.id}
            name={value === "recalled" ? "recalledTaskIds" : "missedTaskIds"}
            checked={result === value} onChange={event => choose(event.target.checked ? value : null)}
            className="size-4 accent-accent" />
          {value === "recalled" ? "已回忆并核对这条笔记" : "没想起来，明天重练"}
          <span className="sr-only">{item.title}</span>
        </label>
      ))}
    </div>
  );
}

export function GuidedDrill({ task, kind, mock, reminders, guidance, noteLimit }: DrillProps) {
  const timer = useDrillTimer(task.id);
  const [material, instructions, example] = prompts[kind];
  const method = guidance?.lessonId ?? {
    reading: "reading-logic", listening: "listening-pivot", writing: "writing-argument",
    translation: "translation-verb", recall: "vocab-context", correction: null, mock: null,
  }[kind];
  const paperSkill = kind === "recall" || kind === "correction" || kind === "mock" ? undefined : kind;
  const finishedMock = Boolean(mock && !timer.running && timer.minutes);
  const clock = [Math.floor(timer.seconds / 60), timer.seconds % 60]
    .map((n) => String(n).padStart(2, "0")).join(":");

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <BackToToday />
      <PageHeader eyebrow="自备材料" title={task.title} lead={task.rationale} />
      <Panel>
        <h2 className="flex items-center gap-2 font-semibold text-content">
          <BookOpen aria-hidden className="size-5 text-accent" />
          先准备材料，再独立练习
        </h2>
        <ol className="mt-3 space-y-3">
          {[material, instructions].map((step, index) => (
            <li key={index} className="flex gap-3 text-sm leading-6 text-content-soft">
              <span className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent" aria-hidden>
                {index + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
        {paperSkill ? (
          <p className="mt-3 text-[13px] text-content-soft">用分项练习卷，完整保留计划里的模考新卷。</p>
        ) : null}
        {guidance ? (
          <div className="mt-4 space-y-1 rounded-md bg-accent-soft p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
            <h3 className="font-medium text-accent">回看这道题 · {guidance.title}</h3>
            <p className="text-content-soft">{guidance.evidence}</p>
            <p className="text-content">{guidance.action}</p>
          </div>
        ) : null}
        {method && !timer.running && !timer.seconds ? (
          <Link prefetch={false} className="mt-3 inline-flex min-h-11 items-center gap-1.5 border-t border-edge pt-2 text-[13px] font-medium text-accent hover:underline"
            href={`/practice/coach/${method}`}>
            {guidance ? "对应短课" : "自选英语短课"} · 原创示例，不计入本项训练 <ArrowUpRight aria-hidden className="size-4 shrink-0" />
          </Link>
        ) : null}
      </Panel>

      {reminders.length ? (
        <section aria-label="回忆上次练习">
          <h2 className="text-base font-semibold text-content">先说出上次的错因和改法，再展开核对</h2>
          <p className="mt-1 text-sm leading-relaxed text-content-soft">
            本次列出 {reminders.length} 条，快到时间就先保存。只记录你勾选的笔记，没练完的留到下次。
          </p>
          <div className="mt-2 divide-y divide-edge rounded-md border border-edge bg-surface-raised px-4">
            {reminders.map((item) => (
              <details key={item.id} className="py-1 text-sm">
                <summary className="cursor-pointer py-3 font-medium text-accent [overflow-wrap:anywhere]">
                  {item.overdue ? "补练 · " : ""}第 {item.round} 次 · {item.title}
                </summary>
                <p className="leading-relaxed whitespace-pre-wrap text-content-soft [overflow-wrap:anywhere]">{item.note}</p>
                <RecallChoice item={item} />
              </details>
            ))}
          </div>
        </section>
      ) : null}
      <Panel aria-label="练习计时" className={timer.running ? "border-accent/40 transition-colors" : "transition-colors"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Timer className={`size-6 text-accent ${timer.running ? styles.player : ""}`} aria-hidden />
            <div>
              <span role="timer" className="tabular block text-3xl font-semibold tracking-tight text-content sm:text-4xl">{clock}</span>
              <span className="mt-1 block text-[13px] text-content-soft">建议 {task.estimatedMinutes} 分钟</span>
            </div>
          </div>
          {finishedMock ? <span className="text-sm font-medium text-accent">计时已结束</span> : (
            <Button
              disabled={!timer.ready}
              variant={timer.running ? "secondary" : "primary"}
              className="min-h-11"
              onClick={timer.toggle}
              icon={timer.running ? mock ? <Square className="size-4" /> : <Pause className="size-4" /> : <Play className="size-4" />}
            >
              {timer.running ? mock ? "结束计时" : "暂停" : timer.minutes ? "继续计时" : "开始计时"}
            </Button>
          )}
        </div>
        <div className={`${styles.track} mt-4`} aria-hidden>
          <span style={{ width: `${Math.min(100, 100 * timer.seconds / (60 * Math.max(1, task.estimatedMinutes)))}%` }} />
        </div>
        <p className="mt-3 text-[13px] text-content-soft">
          {mock ? "整卷计时中途不能暂停。" : "可暂停后核对答案。"}可用自己的钟表计时，练完填实际分钟数。
        </p>
        {timer.running ? (
          <p role="status" className="mt-2 text-sm font-medium text-accent">
            {mock ? mockStage(timer.seconds) : timer.seconds >= task.estimatedMinutes * 60 ? "已到预计时长，准备复盘。" : "正在计时"}
          </p>
        ) : !mock && timer.minutes ? (
          <p role="status" className="mt-2 text-sm font-medium text-accent">已暂停，可以继续计时或填写复盘。</p>
        ) : null}
      </Panel>

      {mock ? (
        <div hidden={timer.running}>
          <MockForm {...mock} taskId={task.id} elapsedMinutes={finishedMock ? timer.minutes : undefined} />
        </div>
      ) : (
        <ReflectionForm noteLimit={noteLimit} taskId={task.id} timer={timer} example={example} paperSkill={paperSkill}
          estimatedMinutes={task.estimatedMinutes} hasReminders={reminders.length > 0} />
      )}
    </div>
  );
}

function ReflectionForm({ taskId, timer, example, hasReminders, paperSkill, estimatedMinutes, noteLimit }: {
  noteLimit?: number;
  paperSkill?: Skill;
  estimatedMinutes: number;
  taskId: string;
  timer: ReturnType<typeof useDrillTimer>;
  example: string;
  hasReminders: boolean;
}) {
  const router = useRouter();
  const [reflectionLength, setReflectionLength] = useState(0);
  const [entry, setEntry] = useState<PaperPractice | undefined>(paperSkill
    ? { skill: paperSkill, paper: "", question: "", result: "pending" } : undefined);
  const [attached, setAttached] = useState(false);
  const paperPractice = attached ? entry : undefined;
  // null 代表仍在使用系统建议。只要用户编辑过，就保留他的文字。
  const [nextDraft, setNextDraft] = useState<string | null>("");
  const nextStep = nextDraft ?? (paperPractice ? paperMethod(paperPractice).action : "");
  const [minutes, setMinutes] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const elapsed = Number(minutes ?? timer.minutes);
  useDraftGuard(!pending && !!(reflectionLength || nextStep || minutes || attached));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const recalledTaskIds = data.getAll("recalledTaskIds").map(String);
    const missedTaskIds = data.getAll("missedTaskIds").map(String);
    if (hasReminders && !recalledTaskIds.length && !missedTaskIds.length) {
      return setError("请展开上方笔记，勾选至少一条笔记的回忆结果。");
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await saveGuidedDrillAction({
          taskId,
          recalledTaskIds, missedTaskIds,
          ...(noteLimit !== undefined ? { reviewIntent: data.get("reviewIntent") as "auto" | "pin" | "journal" } : {}),
          elapsedMinutes: Number(data.get("minutes")),
          ...(paperPractice ? { paperPractice } : {}),
          reflection: String(data.get("reflection")),
          nextStep: String(data.get("nextStep")),
        });
        if (!result.ok) return setError(result.error);
        timer.clear();
        router.replace("/today");
      } catch {
        setError("暂时无法确认是否已保存，请刷新页面检查这项练习。");
      }
    });
  }

  return (
    <Panel>
      <h2 className="flex items-center gap-2 font-semibold text-content">
        <NotebookPen className="size-5 text-accent" aria-hidden />练完留两句给自己
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-content-soft">这里保存自己的笔记和练习用时，系统不会给这项练习打分。</p>
      <form id="guided-reflection" className="mt-4 flex flex-col gap-4" onSubmit={submit}>
        <Field label="实际用时（分钟）" htmlFor="minutes">
          <Input id="minutes" name="minutes" className="max-w-36" type="number" min={1} max={600} required
            value={minutes ?? timer.minutes ?? ""} onChange={(event) => setMinutes(event.target.value)} />
        </Field>
        {elapsed > 0 && elapsed * 3 < estimatedMinutes ? (
          <p className="-mt-2 text-sm leading-relaxed text-content-soft">
            这次用时比计划短。请确认填的是分钟数。只练了一部分也可以保存，记得在下次做法里写清从哪题继续。
          </p>
        ) : null}
        {entry ? (
          <div className="rounded-md border border-edge px-3 sm:px-4">
            <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm font-medium text-content">
              <input type="checkbox" checked={attached} onChange={event => setAttached(event.target.checked)}
                className="size-4 accent-accent" />
              记录纸质卷题号和错因
              <span className="ml-auto text-[13px] text-content-soft">选填</span>
            </label>
            {paperPractice ? (
              <PaperEntry entry={paperPractice} onChange={setEntry}
                useSuggestion={!nextStep ? () => setNextDraft(null) : undefined} />
            ) : null}
          </div>
        ) : null}
        <Field label="这次学到了什么，或哪里做错了？" htmlFor="reflection" suffix={`${reflectionLength}/160`}>
          <Textarea id="reflection" name="reflection" rows={2} required minLength={2} maxLength={160}
            onChange={(event) => setReflectionLength(event.target.value.length)}
            placeholder={`例如，${example}`} />
        </Field>
        <Field label="下次怎么做？" htmlFor="nextStep" suffix={`${nextStep.length}/160`}>
          <Textarea id="nextStep" name="nextStep" rows={2} required minLength={2} maxLength={160}
            value={nextStep} onChange={(event) => setNextDraft(event.target.value)}
            placeholder="写一个能执行的动作。" />
        </Field>
        {noteLimit !== undefined && (
          <Field label="这条笔记怎么安排" htmlFor="review-intent"
            hint={noteLimit === 0 ? "目前到期量较大，自动模式只存档。重要错题仍可手动加入。" :
              `今天自动选至多 ${noteLimit} 条，优先错题和订正。答对、待核对和未选中的记录可在「复习 · 练习存档」找回。`}>
            <select name="reviewIntent" id="review-intent" defaultValue="auto"
              className="h-11 w-full rounded-sm border border-edge-strong bg-surface-raised px-3 text-sm text-content">
              <option value="auto">自动筛选重点</option>
              <option value="pin">重要错题，固定加入复习</option>
              <option value="journal">只存档，不排复习</option>
            </select>
          </Field>
        )}
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button type="submit" block size="lg" loading={pending} loadingText="正在保存…">保存练习记录</Button>
      </form>
    </Panel>
  );
}
