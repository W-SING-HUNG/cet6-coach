"use client";

import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs } from "@/lib/study-session";
import styles from "@/app/practice/exercise.module.css";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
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
import { resumeDrillAction, saveGuidedDrillAction, startDrillClockAction } from "./guided-actions";
import type { ResumeOffer } from "@/services/resume-drill";
import { PaperEntry } from "./paper-entry";
import { useStudyTimer, type StudyTimer } from "@/components/study-timer";
import { clockText, MOCK_LIMIT_SECONDS } from "@/domain/study-clock";
import { CourseReference, type MarkDraft } from "./course-reference";
import { audioLabel, COURSE_GUIDES, COURSE_TRACKS, videoClock, type CourseProgress, type CourseTrack } from "@/domain/course-guide";
import { drillSplit, splitLabel, type Continuation, type ListeningCue, type ResumePoint } from "@/domain/drill-work";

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

function BackToToday({ pause }: { pause?: () => Promise<boolean> }) {
  return (
    <Link href="/today" onClick={() => void pause?.()} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-content-soft hover:text-content">
      <ArrowLeft className="size-4" aria-hidden="true" /> 返回今日计划
    </Link>
  );
}

function ResumeButton({ taskId, offer }: { taskId: string; offer: ResumeOffer }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  function resume() {
    if (pending) return;
    start(async () => {
      try {
        const result = await resumeDrillAction(taskId, offer, ...sessionArgs());
        if (!result.ok) return setError(result.error);
        router.replace(`/practice/${result.taskId}`);
      } catch {
        setError("无法确认是否保存，请先回今日查看。");
      }
    });
  }
  return <div className="mt-5 space-y-3 border-t border-edge pt-4">
    <p className="text-sm text-content-soft">
      {offer.adjusted ? `续练会把「${offer.adjusted.title}」缩到 ${offer.adjusted.minutes} 分钟，今天的总时长不变。`
        : "用今天空出的时间继续，其他任务不变。"}只需记录这次新增的用时。
    </p>
    <Button block size="lg" onClick={resume} loading={pending}>今天接着练 · {offer.minutes} 分钟</Button>
    {error && <Notice tone="warn">{error}</Notice>}
  </div>;
}

export function GuidedRecap({ task, session, offer }: { task: StudyTask; session: StudySession | null; offer?: ResumeOffer | null }) {
  const paper = task.contentRef?.paperPractice;
  const mark = task.contentRef?.bookmark;
  const audio = task.contentRef?.audio;
  const track = COURSE_TRACKS.find(key => key === task.contentRef?.contentId);
  const video = track && COURSE_GUIDES[track].videos.find(v => v.id === mark?.video);
  const method = paper && paperMethod(paper);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <BackToToday />
      <PageHeader title={task.title} eyebrow={task.contentRef?.resume ? "进度已保存" : "已完成"} lead={task.rationale} />
      {session ? (
        <Panel>
          <h2 className="font-medium text-content">我的练习记录 · 自报 {session.durationMinutes} 分钟</h2>
          {video && mark && <p className="mt-2 text-sm text-content-soft">视频 · {video.topic} · {mark.watched ? "已看完" : videoClock(mark.seconds)}</p>}
          {audio && task.contentRef?.resume?.position !== audioLabel(audio) &&
            <p className="mt-2 text-sm text-content-soft">录音 · {audioLabel(audio)}</p>}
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
          {offer && <ResumeButton taskId={task.id} offer={offer} />}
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
        <Link className="text-sm font-medium text-accent hover:underline" href="/plan/mocks">查看整卷模考记录</Link>
      ) : null}
    </div>
  );
}

interface DrillProps {
  course?: { track: CourseTrack; progress: CourseProgress };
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

export function GuidedDrill({ task, kind, mock, reminders, guidance, noteLimit, course }: DrillProps) {
  const timer = useStudyTimer(task.id, mock ? "mock" : "drill");
  const [reviewing, setReviewing] = useState(false);
  const [stopAt, setStopAt] = useState<{ time: number; seconds: number }>();
  const dialog = useRef<HTMLDialogElement>(null);
  function showReview(review: boolean) {
    document.querySelector("audio")?.pause();
    setReviewing(review);
    if (window.scrollY) window.scrollTo({ top: 0, behavior: "instant" });
  }
  async function finish(onTime: boolean) {
    if (!stopAt) return;
    if (!await timer.finish(onTime, stopAt.time)) setClockWarning("计时状态已更改，请检查当前用时。");
    dialog.current?.close();
  }
  const [mark, setMark] = useState<MarkDraft>({});
  const [audio, setAudio] = useState<ListeningCue>();
  const [clockWarning, setClockWarning] = useState("");
  async function toggleClock() {
    if (mock && timer.running) {
      setStopAt({ time: Date.now(), seconds: timer.elapsed() });
      dialog.current?.showModal();
      return;
    }
    if (!await timer.toggle()) return;
    if (timer.running) return;
    if (task.status !== "pending") return;
    startDrillClockAction(task.id, ...sessionArgs()).then(ok => {
      if (!ok) void timer.clear();
      setClockWarning(ok ? "" : "这项安排已变化，请先回到今日确认。");
    }).catch(() => setClockWarning("计时仍在本页进行，暂时未同步开始状态。"));
  }
  const [material, instructions, example] = prompts[kind];
  const method = guidance?.lessonId ?? {
    reading: "reading-logic", listening: "listening-pivot", writing: "writing-argument",
    translation: "translation-verb", recall: "vocab-context", correction: null, mock: null,
  }[kind];
  const paperSkill = kind === "recall" || kind === "correction" || kind === "mock" ? undefined : kind;
  const continuation = task.contentRef?.continuation;
  const reviewOnly = continuation?.stage === "review";
  const split = drillSplit(task.estimatedMinutes, reviewOnly);
  const stage = timer.seconds >= task.estimatedMinutes * 60
    ? "已到建议时长。可保存进度或继续，余下任务会按实际用时调整。"
    : timer.seconds >= (split.practice + split.rest) * 60 && paperSkill
      ? "现在核对答案，找出一处改法。没有复盘完可以保存停点。"
      : timer.seconds >= split.practice * 60 && paperSkill ? "放下笔休息一下，接着复盘。" : "正在计时";
  const registering = !!mock && (timer.ended || (reviewing && !timer.running));
  const over = !!stopAt && stopAt.seconds >= MOCK_LIMIT_SECONDS;
  const blocked = timer.other?.mode === "mock" ? timer.other : null;
  const phase = mock ? registering ? "登记成绩" : timer.running ? "整卷作答" : "考前准备"
    : reviewing ? "复盘与记录" : timer.running ? "练习中" : timer.minutes ? "已暂停" : "自备材料";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <BackToToday pause={timer.running && !mock ? timer.pause : undefined} />
        <span className="text-sm font-medium text-accent">{phase}</span>
      </div>
      <h1 className="text-xl font-semibold tracking-tight text-content sm:text-2xl">{task.title}</h1>
      {!registering && <section aria-label="练习计时" className="study-clock sticky top-0 z-20 rounded-xl border border-edge bg-surface-raised p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Timer className={timer.running ? styles.player + " size-5 text-accent" : "size-5 text-accent"} aria-hidden />
            <span role="timer" className="tabular text-2xl font-semibold tracking-tight text-content sm:text-3xl">{clockText(timer.seconds)}</span>
            <span className="text-xs text-content-soft">/ {task.estimatedMinutes} 分</span>
          </div>
          {blocked ? <Link href={"/practice/" + encodeURIComponent(blocked.id)} className="min-h-11 py-3 text-sm text-accent">返回模考</Link> :
            <Button disabled={!timer.ready} variant={timer.running ? "secondary" : "primary"} className="min-h-11 px-3" onClick={toggleClock}
              icon={timer.running ? mock ? <Square className="size-4" /> : <Pause className="size-4" /> : <Play className="size-4" />}>
              {timer.running ? mock ? "结束计时" : "暂停" : timer.minutes ? "继续计时" : "开始计时"}
            </Button>}
        </div>
        <div className={styles.track + " mt-3"} aria-hidden>
          <ProgressFill value={timer.seconds} total={60 * Math.max(1, task.estimatedMinutes)} />
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-[13px] leading-5 text-content-soft">
          <p role="status" className="py-1">{mock ? timer.running ? mockStage(timer.seconds) : "整卷连续计时，中途不暂停。"
            : reviewing ? timer.running ? "正在计入复盘用时" : "可继续计时或填写实际用时"
            : timer.running ? stage : timer.minutes ? "已暂停" : "练习和复盘都计时，离开可暂停。"}</p>
          {(paperSkill || (mock && !timer.running)) &&
            <button type="button" onClick={() => showReview(!reviewing)} className="min-h-11 shrink-0 text-sm font-medium text-accent hover:underline">
              {reviewing ? "返回材料" : mock ? "直接登记" : timer.minutes ? "复盘或保存进度" : "直接记录"}
            </button>}
        </div>
        {clockWarning && <Notice tone="warn">{clockWarning}</Notice>}
        {timer.temporary && <Notice tone="warn">浏览器未能保存计时，刷新前请记下用时。</Notice>}
        {timer.other && !blocked && <p className="text-xs text-content-soft">另一项还在计时，切换前会请你确认。</p>}
      </section>}
      {mock && timer.running && <Panel>
        <h2 className="font-semibold text-content">{timer.seconds < MOCK_LIMIT_SECONDS
          ? "整卷剩余 " + clockText(MOCK_LIMIT_SECONDS - timer.seconds) : "已到停笔时间"}</h2>
        <ol className="mt-4 grid grid-cols-4 gap-1.5 text-center text-sm">
          {["写作", "听力", "阅读", "翻译"].map((label, i) => {
            const end = [30, 60, 100, WRITTEN_EXAM_DURATION_MINUTES][i];
            const start = [0, 30, 60, 100][i];
            return <li key={label} aria-current={timer.seconds >= start * 60 && timer.seconds < end * 60 ? "step" : undefined}
              className="rounded-lg bg-surface-sunken py-3 text-content-soft aria-[current=step]:bg-accent-soft aria-[current=step]:font-semibold aria-[current=step]:text-accent">
              {label}<span className="tabular mt-1 block text-xs">{start}–{end} 分</span></li>;
          })}
        </ol>
        <p className="mt-4 text-sm leading-relaxed text-content-soft">停笔时点「结束计时」。核对答案和登记成绩不计入考试用时。</p>
      </Panel>}
      {mock && <dialog ref={dialog} aria-labelledby="finish-title"
        className="m-auto w-[min(92vw,25rem)] rounded-2xl bg-surface-raised p-6 text-content shadow-xl backdrop:bg-black/40">
        <h2 id="finish-title" className="text-lg font-semibold">{over ? "是否在 130 分钟时停笔？" : "确认结束整卷作答？"}</h2>
        <p className="mt-2 mb-5 text-sm leading-relaxed text-content-soft">按下结束时用时 {clockText(stopAt?.seconds ?? 0)}。
          {over ? "若只是晚点了按钮，可以按时停笔登记。继续作答请保留实际用时。" : "确认后不能继续计时，登记和核对不计入考试时间。"}</p>
        <div className="grid gap-2">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>继续答题</Button>
          {over && <Button onClick={() => void finish(true)}>已按时停笔 · 130 分钟</Button>}
          <Button variant={over ? "secondary" : "primary"} onClick={() => void finish(false)}>{over ? "按实际用时登记" : "确认结束"}</Button>
        </div>
      </dialog>}
      <div hidden={!!(paperSkill && reviewing) || !!(mock && (registering || timer.running))}>
        <Panel>
          <h2 className="flex items-center gap-2 font-semibold text-content">
            <BookOpen aria-hidden className="size-5 text-accent" />
            {paperSkill ? splitLabel(task.estimatedMinutes, reviewOnly) : "先准备材料，再独立练习"}
          </h2>
          <ol className="mt-3 space-y-3">
            {(reviewOnly ? prompts.correction.slice(0, 2) :
              [continuation ? "找到上次停下的材料，先别看答案。" : material, instructions]).map((step, index) => (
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
          {guidance && !continuation ? (
            <div className="mt-4 space-y-1 rounded-md bg-accent-soft p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
              <h3 className="font-medium text-accent">回看这道题 · {guidance.title}</h3>
              <p className="text-content-soft">{guidance.evidence}</p>
              <p className="text-content">{guidance.action}</p>
            </div>
          ) : null}
          {course && <CourseReference {...course} onMark={setMark} onAudio={setAudio} minutes={task.estimatedMinutes} />}
          {method && !continuation && !timer.running && !timer.seconds ? (
            <Link prefetch={false} className="mt-3 inline-flex min-h-11 items-center gap-1.5 border-t border-edge pt-2 text-[13px] font-medium text-accent hover:underline"
              href={`/practice/coach/${method}`}>
              {guidance ? "对应短课" : "自选英语短课"} · 原创示例，不计入本项训练 <ArrowUpRight aria-hidden className="size-4 shrink-0" />
            </Link>
          ) : null}
        </Panel>
      </div>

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
      {mock ? registering && <Panel>
        {timer.ended ? <p className="mb-4 font-medium text-accent">计时已结束 · {clockText(timer.seconds)}</p> :
          <Button variant="ghost" className="mb-3" onClick={() => showReview(false)}>返回考前准备</Button>}
        <MockForm {...mock} taskId={task.id} elapsedMinutes={timer.minutes} onSaved={() => void timer.clear()} />
      </Panel> : (
        <div hidden={!!paperSkill && !reviewing}>
          <ReflectionForm initial={continuation} audio={audio} previousAudio={course?.progress.audio} mark={mark} noteLimit={noteLimit} taskId={task.id} timer={timer} example={example} paperSkill={paperSkill}
            estimatedMinutes={task.estimatedMinutes} hasReminders={reminders.length > 0} />
        </div>
      )}
    </div>
  );
}

function ReflectionForm({ taskId, timer, example, hasReminders, paperSkill, estimatedMinutes, noteLimit, mark, initial, audio, previousAudio }: {
  audio?: ListeningCue;
  previousAudio?: ListeningCue;
  initial?: Continuation;
  mark: MarkDraft;
  noteLimit?: number;
  paperSkill?: Skill;
  estimatedMinutes: number;
  taskId: string;
  timer: StudyTimer;
  example: string;
  hasReminders: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<ResumePoint["stage"] | "done">("done");
  const autoPosition = previousAudio && initial?.position === audioLabel(previousAudio);
  const originalPosition = autoPosition ? "" : initial?.position ?? "";
  const [position, setPosition] = useState(originalPosition);
  const suggestedPosition = audio ? audioLabel(audio) : autoPosition ? initial.position : "";
  const paused = mode !== "done";
  const [reflection, setReflection] = useState(initial?.reflection ?? "");
  const [entry, setEntry] = useState<PaperPractice | undefined>(initial?.paper ?? (paperSkill
    ? { skill: paperSkill, paper: "", question: "", result: "pending" } : undefined));
  const [attached, setAttached] = useState(Boolean(initial?.paper));
  const paperPractice = attached ? entry : undefined;
  // null 代表仍在使用系统建议。只要用户编辑过，就保留他的文字。
  const [nextDraft, setNextDraft] = useState<string | null>(initial?.nextStep ?? "");
  const nextStep = nextDraft ?? (paperPractice ? paperMethod(paperPractice).action : "");
  const [minutes, setMinutes] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const elapsed = Number(minutes ?? timer.minutes);
  useDraftGuard(!pending && !!(reflection !== (initial?.reflection ?? "") || nextStep !== (initial?.nextStep ?? "") ||
    minutes || (attached && entry !== initial?.paper) || position !== originalPosition || mark.mark || mark.error || audio));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    if (mark.error) return setError(mark.error);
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
          elapsedMinutes: Number(data.get("minutes")),
          ...(mark.mark ? { bookmark: mark.mark } : {}),
          ...(audio ? { audio } : {}),
          ...(paperPractice ? { paperPractice } : {}),
          ...(mode === "done" ? {
            recalledTaskIds, missedTaskIds,
            ...(noteLimit !== undefined ? { reviewIntent: data.get("reviewIntent") as "auto" | "pin" | "journal" } : {}),
            reflection: String(data.get("reflection")),
            nextStep: String(data.get("nextStep")),
          } : { resume: { stage: mode, position: position.trim() || suggestedPosition, reflection, nextStep } }),
        }, ...sessionArgs());
        if (!result.ok) return setError(result.error);
        await timer.clear();
        router.replace("/today");
      } catch {
        setError("暂时无法确认是否已保存，请刷新页面检查这项练习。");
      }
    });
  }

  return (
    <Panel>
      <h2 className="flex items-center gap-2 font-semibold text-content">
        <NotebookPen className="size-5 text-accent" aria-hidden />{paperSkill ? "这次练到哪了？" : "练完留两句给自己"}
      </h2>
      <p className="mt-1 text-[13px] leading-relaxed text-content-soft">这里保存自己的笔记和练习用时，系统不会给这项练习打分。</p>
      <form id="guided-reflection" className="mt-4 flex flex-col gap-4" onSubmit={submit}>
        {paperSkill && (
          <div role="group" aria-label="本次进度" className="grid grid-cols-3 gap-1 rounded-xl bg-surface-sunken p-1">
            {(["done", "practice", "review"] as const).map(value => (
              <button key={value} type="button" aria-pressed={mode === value}
                onClick={() => { setMode(value); setError(null); }}
                className="min-h-11 rounded-lg px-1 text-sm font-medium text-content-soft transition-colors aria-pressed:bg-surface-raised aria-pressed:text-accent aria-pressed:shadow-sm">
                {{ done: "已复盘", practice: "还没做完", review: "待复盘" }[value]}
              </button>
            ))}
          </div>
        )}
        <Field label="实际用时（分钟）" htmlFor="minutes">
          <Input id="minutes" name="minutes" className="max-w-36" type="number" min={1} max={600} required
            value={minutes ?? timer.minutes ?? ""} onChange={(event) => setMinutes(event.target.value)} />
        </Field>
        {elapsed > estimatedMinutes && elapsed <= 600 && (
          <p role="status" className="-mt-2 text-sm text-accent">比预计多用 {elapsed - estimatedMinutes} 分钟，保存后会按剩余时间缩减任务。</p>
        )}
        {elapsed > 0 && elapsed * 3 < estimatedMinutes && !paused ? (
          <p className="-mt-2 text-sm leading-relaxed text-content-soft">
            这次用时比计划短，请确认填的是分钟数。{paperSkill && "只做了一部分可以选「还没做完」。"}
          </p>
        ) : null}
        {paused && (
          <Field label={mode === "review" ? "下次复盘哪一题？" : "下次从哪里继续？"} htmlFor="resume-at"
            hint="本轮后续专项日优先接着练。已用时间会保留，这次不生成复习笔记。">
            <Input id="resume-at" required={!suggestedPosition} maxLength={80} value={position} onChange={e => setPosition(e.target.value)}
              placeholder={suggestedPosition || "如讲义第 8 页，第 3 题，核对原文依据"} />
          </Field>
        )}
        {audio && <p className="text-sm text-accent">将保存录音位置 · {audioLabel(audio)}</p>}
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
        <fieldset hidden={paused} disabled={paused} className="min-w-0 space-y-4">
          <Field label="这次学到了什么，或哪里做错了？" htmlFor="reflection" suffix={`${reflection.length}/160`}>
            <Textarea id="reflection" name="reflection" rows={2} required minLength={2} maxLength={160}
              value={reflection} onChange={(event) => setReflection(event.target.value)}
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
        </fieldset>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button type="submit" block size="lg" loading={pending} loadingText="正在保存…">{paused ? "保存进度，下次继续" : "保存练习记录"}</Button>
      </form>
    </Panel>
  );
}
