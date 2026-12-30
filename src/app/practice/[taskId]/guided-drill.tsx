"use client";

import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs } from "@/lib/study-session";
import styles from "@/app/practice/exercise.module.css";

import Link from "@/components/ui/study-link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ArrowLeft, ArrowUpRight, BookOpen, Pause, Play, Square, Timer } from "lucide-react";
import { DrillPace } from "./drill-pace";
import { MockTimeline, mockStage } from "./mock-timeline";
import { MockForm } from "@/app/plan/mock-log";
import { Button } from "@/components/ui/button";
import { DraftIndicator, SubmittedDraft, useAnswerDraft, useTaskStart } from "@/components/exercise/answer-draft";
import type { DraftIdentity } from "@/lib/answer-draft";
import { decodeDrillDraft, initialDrillDraft, type EditDrill } from "./drill-draft";
import { PageHeader, Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import type { FullMockResult, StudySession, StudyTask } from "@/domain/models";
import { paperCue, paperDetail, paperMethod } from "@/domain/paper-practice";
import type { PaperGuidance } from "@/services/paper-practice";
import type { GuidedDrillKind } from "@/services/guided-drill";
import { resumeDrillAction, startDrillClockAction } from "./guided-actions";
import type { ResumeOffer } from "@/services/resume-drill";
import { ReflectionForm } from "./reflection-form";
import { useStudyTimer } from "@/components/study-timer";
import { clockText, MOCK_LIMIT_SECONDS } from "@/domain/study-clock";
import { CourseReference } from "./course-reference";
import { audioLabel, COURSE_GUIDES, COURSE_TRACKS, videoClock, type CourseProgress, type CourseTrack } from "@/domain/course-guide";
import { drillSplit, recordedDrillMinutes, splitLabel } from "@/domain/drill-work";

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
    "按顺序连续作答，录音只播一遍。停笔后再核对答案。",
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

export function GuidedRecap({ task, session, offer, slot, schedule }: { slot: string; schedule?: string; task: StudyTask; session: StudySession | null; offer?: ResumeOffer | null }) {
  const paper = task.contentRef?.paperPractice;
  const mark = task.contentRef?.bookmark;
  const audio = task.contentRef?.audio;
  const track = COURSE_TRACKS.find(key => key === task.contentRef?.contentId);
  const video = track && COURSE_GUIDES[track].videos.find(v => v.id === mark?.video);
  const method = paper && paperMethod(paper);
  const previous = task.contentRef?.continuation;
  const total = previous && session && recordedDrillMinutes(previous, session.durationMinutes);
  const lesson = method && (
    <Link href={`/practice/coach/${method.lessonId}`} className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline">
      对应短课 <ArrowUpRight aria-hidden className="size-4" />
    </Link>
  );
  const included = method && session?.feedbackSummary.includes(method.action);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <SubmittedDraft slot={slot} />
      <BackToToday />
      <PageHeader title={task.title} eyebrow={task.contentRef?.resume ? "进度已保存" : "已完成"} lead={task.rationale} />
      {session ? (
        <Panel>
          <h2 className="font-medium text-content">
            我的练习记录 · {total ? "累计" : "自报"} {total ?? session.durationMinutes} 分钟
          </h2>
          {total && (
            <p className="mt-1 text-sm text-content-soft">此前 {previous.recordedMinutes} 分钟，本次新增 {session.durationMinutes} 分钟（自报）</p>
          )}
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
          {included && lesson}
          {schedule && <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 rounded-md bg-accent-soft px-3 text-sm text-accent">
            <span className="py-2 font-medium">{schedule}</span>
            <Link href={`/review?note=${encodeURIComponent(task.id)}#notes`} className="inline-flex min-h-11 items-center gap-1 hover:underline">查看复习笔记 <ArrowUpRight aria-hidden size={14} /></Link>
          </div>}
          {offer && <ResumeButton taskId={task.id} offer={offer} />}
        </Panel>
      ) : <Notice>本次训练已完成，未留下复盘笔记。</Notice>}
      {method && !included ? (
        <Panel>
          <h2 className="font-medium text-content">下次练习建议</h2>
          <p className="mt-2 text-sm leading-relaxed text-content-soft">{method.action}</p>
          {lesson}
        </Panel>
      ) : null}
      {task.contentRef?.contentId === "mock" ? (
        <Link className="text-sm font-medium text-accent hover:underline" href="/plan/mocks">查看整卷模考记录</Link>
      ) : null}
    </div>
  );
}

interface DrillProps {
  identity?: DraftIdentity;
  course?: { track: CourseTrack; progress: CourseProgress };
  task: StudyTask;
  kind: GuidedDrillKind;
  noteLimit?: number;
  reminders: { id: string; title: string; note: string; round: number; overdue: boolean }[];
  guidance?: Pick<PaperGuidance, "title" | "evidence" | "action" | "lessonId">;
  mock?: { today: string; cycleId: string; startOn: string; endOn: string; results: FullMockResult[] };
}

function RecallChoice({ item, result, choose }: {
  item: DrillProps["reminders"][number];
  result?: "recalled" | "missed";
  choose: (value: "recalled" | "missed" | null) => void;
}) {
  return (
    <div className="mt-1 flex flex-wrap gap-x-4">
      {(["recalled", "missed"] as const).map(value => (
        <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-content">
          <input type="checkbox"
            checked={result === value} onChange={event => choose(event.target.checked ? value : null)}
            className="size-4 accent-accent" />
          {value === "recalled" ? "已回忆并核对这条笔记" : "没想起来，明天重练"}
          <span className="sr-only">{item.title}</span>
        </label>
      ))}
    </div>
  );
}

export function GuidedDrill({ task, kind, mock, reminders, guidance, noteLimit, course, identity }: DrillProps) {
  const timer = useStudyTimer(task.id, mock ? "mock" : "drill");
  const paperSkill = kind === "recall" || kind === "correction" || kind === "mock" ? undefined : kind;
  const continuation = task.contentRef?.continuation;
  const draft = useAnswerDraft(identity, initialDrillDraft(paperSkill, continuation, course?.progress.audio),
    raw => decodeDrillDraft(raw, paperSkill, course?.track, reminders));
  const [screen, setScreen] = useState<boolean>();
  const reviewing = screen ?? draft.value.reviewing;
  const [clockWarning, setClockWarning] = useState("");
  const { markStarted, warning } = useTaskStart(task.status === "pending",
    () => startDrillClockAction(task.id, ...sessionArgs()), () => void timer.clear());
  const edit: EditDrill = patch => {
    draft.patch({ reviewing, ...patch });
    if (identity) markStarted();
  };
  const [stopAt, setStopAt] = useState<{ time: number; seconds: number }>();
  const dialog = useRef<HTMLDialogElement>(null);
  function showReview(review: boolean) {
    document.querySelector("audio")?.pause();
    setScreen(review);
    if (draft.saved) draft.patch({ reviewing: review });
    if (window.scrollY) window.scrollTo({ top: 0, behavior: "instant" });
  }
  async function finish(onTime: boolean) {
    if (!stopAt) return;
    if (!await timer.finish(onTime, stopAt.time)) setClockWarning("计时状态已更改，请检查当前用时。");
    dialog.current?.close();
  }
  async function toggleClock() {
    if (mock && timer.running) {
      setStopAt({ time: Date.now(), seconds: timer.elapsed() });
      dialog.current?.showModal();
      return;
    }
    if (!await timer.toggle()) return;
    if (!timer.running) markStarted();
  }
  const [material, instructions, example] = prompts[kind];
  const method = guidance?.lessonId ?? {
    reading: "reading-logic", listening: "listening-pivot", writing: "writing-argument",
    translation: "translation-verb", recall: "vocab-context", correction: null, mock: null,
  }[kind];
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
    <div className={`guided-session mx-auto flex flex-col gap-4 ${paperSkill ? "guided-paper" : "max-w-2xl"}`}>
      <div className="flex items-center justify-between gap-2">
        <BackToToday pause={timer.running && !mock ? timer.pause : undefined} />
        <div className="flex min-w-0 items-center gap-2">
          <DraftIndicator status={draft.status} drill={paperSkill ? "paper" : "notes"} />
          <span className={`text-sm font-medium text-accent ${draft.status !== "empty" ? "hidden sm:inline" : ""}`}>{phase}</span>
        </div>
      </div>
      <h1 className="text-xl font-semibold tracking-tight text-content sm:text-2xl">{task.title}</h1>
      {!registering && <section aria-label="练习计时" data-recording={paperSkill && reviewing || undefined} className="study-clock sticky top-0 z-20 rounded-xl border border-edge bg-surface-raised p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="drill-elapsed flex items-center gap-2">
            <Timer className={timer.running ? styles.player + " size-5 text-accent" : "size-5 text-accent"} aria-hidden />
            <span role="timer" className="tabular text-2xl font-semibold tracking-tight text-content sm:text-3xl">{clockText(timer.seconds)}</span>
            <span className="drill-target text-xs text-content-soft">/ {task.estimatedMinutes} 分</span>
          </div>
          {blocked ? <Link href={"/practice/" + encodeURIComponent(blocked.id)} className="min-h-11 py-3 text-sm text-accent">返回模考</Link> :
            <Button disabled={!timer.ready} variant={timer.running ? "secondary" : "primary"} className="min-h-11 px-3" onClick={toggleClock}
              icon={timer.running ? mock ? <Square className="size-4" /> : <Pause className="size-4" /> : <Play className="size-4" />}>
              {timer.running ? mock ? "结束计时" : "暂停" : timer.minutes ? "继续计时" : "开始计时"}
            </Button>}
        </div>
        {paperSkill ? <DrillPace total={task.estimatedMinutes} reviewOnly={reviewOnly}
          seconds={timer.seconds} running={timer.running} reviewing={reviewing} /> :
          <div className={styles.track + " mt-3"} aria-hidden>
            <ProgressFill value={timer.seconds} total={60 * Math.max(1, task.estimatedMinutes)} />
          </div>}
        <div className="drill-info mt-1 flex items-center justify-between gap-2 text-[13px] leading-5 text-content-soft">
          <p role="status" className="py-1">{mock ? timer.running ? mockStage(timer.seconds) : "整卷连续计时，中途不暂停。"
            : reviewing ? timer.running ? "正在计入复盘用时" : "可继续计时或填写实际用时"
            : timer.running ? stage : timer.minutes ? "已暂停" : "练习和复盘都计时，离开可暂停。"}</p>
          {(paperSkill || (mock && !timer.running)) &&
            <button type="button" onClick={() => showReview(!reviewing)} className="min-h-11 shrink-0 text-sm font-medium text-accent hover:underline">
              {reviewing ? "返回材料" : mock ? "直接登记" : draft.saved ? "继续记录" : timer.minutes ? "复盘或保存进度" : "直接记录"}
            </button>}
        </div>
        {warning}
        {clockWarning && <Notice tone="warn">{clockWarning}</Notice>}
        {timer.temporary && <Notice tone="warn">浏览器未能保存计时，刷新前请记下用时。</Notice>}
        {timer.other && !blocked && <p className="text-xs text-content-soft">另一项还在计时，切换前会请你确认。</p>}
      </section>}
      {mock && timer.running && <Panel>
        <MockTimeline started seconds={timer.seconds} />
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
      <div className="drill-panel min-w-0" hidden={!!(paperSkill && reviewing) || !!(mock && (registering || timer.running))}>
        <Panel>
          <h2 className="flex items-center gap-2 font-semibold text-content">
            <BookOpen aria-hidden className="size-5 text-accent" />
            {paperSkill ? splitLabel(task.estimatedMinutes, reviewOnly) : "先准备材料，再独立练习"}
          </h2>
          {continuation && (
            <div className="mt-3 rounded-md bg-accent-soft px-4 py-3 text-sm leading-6 text-content">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-accent">
                <p className="font-medium">{reviewOnly ? "上次待复盘" : "上次停在这里"}</p>
                {continuation.recordedMinutes && <span className="text-[13px]">已记 {continuation.recordedMinutes} 分钟</span>}
              </div>
              <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{continuation.position}</p>
              {continuation.paper && <p className="text-content-soft [overflow-wrap:anywhere]">{paperCue(continuation.paper)}</p>}
            </div>
          )}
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
          {mock && !timer.running && !registering && <MockTimeline started={false} seconds={0} />}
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
          {course && <CourseReference {...course} video={draft.value.video} onVideo={video => edit({ video })}
            resumeAudio={draft.value.audio} onAudio={audio => edit({ audio })} minutes={task.estimatedMinutes} />}
          {method && !continuation && !timer.running && !timer.seconds ? (
            <Link className="mt-3 inline-flex min-h-11 items-center gap-1.5 border-t border-edge pt-2 text-[13px] font-medium text-accent hover:underline"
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
            <span role="status" className="font-medium text-accent">已核对 {Object.keys(draft.value.choices).length} / {reminders.length} 条。</span>
            只记录已勾选的结果，没练完的留到下次。
          </p>
          <div className="mt-2 divide-y divide-edge rounded-md border border-edge bg-surface-raised px-4">
            {reminders.map((item) => (
              <details key={item.id} className="py-1 text-sm">
                <summary className="cursor-pointer py-3 font-medium text-accent [overflow-wrap:anywhere]">
                  {item.overdue ? "补练 · " : ""}第 {item.round} 次 · {item.title}
                  {draft.value.choices[item.id] && <span className="ml-2 rounded-sm bg-accent-soft px-2 py-1 text-xs">
                    {draft.value.choices[item.id] === "missed" ? "明天重练" : "已核对"}
                  </span>}
                </summary>
                <p className="leading-relaxed whitespace-pre-wrap text-content-soft [overflow-wrap:anywhere]">{item.note}</p>
                <RecallChoice item={item} result={draft.value.choices[item.id]} choose={value => {
                  const choices = { ...draft.value.choices };
                  if (value) choices[item.id] = value;
                  else delete choices[item.id];
                  edit({ choices });
                }} />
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
        <div className="drill-panel min-w-0" hidden={!!paperSkill && !reviewing}>
          <ReflectionForm initial={continuation} course={course} noteLimit={noteLimit} taskId={task.id}
            draft={draft} edit={edit} timer={timer} example={example} paperSkill={paperSkill}
            estimatedMinutes={task.estimatedMinutes} hasReminders={reminders.length > 0} />
        </div>
      )}
    </div>
  );
}
