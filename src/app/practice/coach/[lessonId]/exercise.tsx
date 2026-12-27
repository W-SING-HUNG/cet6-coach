"use client";

import { ExerciseBar, ExerciseLayout, QuestionFooter, QuestionHeading, QuestionSheet, SidePanel, StepStatus } from "@/components/exercise/workspace";
import { AnswerChoice } from "@/components/exercise/answer-choice";
import { ProgressFill } from "@/components/ui/progress-fill";
import { sessionArgs } from "@/lib/study-session";
import styles from "@/app/practice/exercise.module.css";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { SavedMark } from "@/components/ui/saved-mark";
import { ArrowRight, CheckCircle2, Lightbulb, Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/states";
import { TRACK_LABELS } from "@/domain/coach";
import { formatDisplayDate } from "@/lib/date";
import type { CoachView } from "@/services/coach";
import { answerCoachAction } from "../actions";

const letters = ["A", "B", "C"];

function Listen({ text, replay = false }: { text: string; replay?: boolean }) {
  const [revealed, setRevealed] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [message, setMessage] = useState("");
  const current = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    // 有些浏览器第一次读取时才开始载入语音列表。
    window.speechSynthesis?.getVoices();
    return () => {
      if (!current.current) return;
      current.current = null;
      window.speechSynthesis?.cancel();
    };
  }, []);

  function speak() {
    const synth = window.speechSynthesis;
    if (speaking) {
      current.current = null;
      synth.cancel();
      setSpeaking(false);
      return;
    }
    const voice = synth?.getVoices().find((item) => item.localService && /^en(-|$)/i.test(item.lang));
    if (!voice || !window.SpeechSynthesisUtterance) {
      setMessage(replay ? "暂时找不到设备自带的英文语音，可以直接阅读原文。" : "暂时找不到设备自带的英文语音。可以重试，或展开原文做文字练习。");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    current.current = utterance;
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = () => {
      if (current.current !== utterance) return;
      current.current = null;
      setSpeaking(false);
    };
    utterance.onerror = () => {
      if (current.current !== utterance) return;
      current.current = null;
      setSpeaking(false);
      setMessage("朗读没有成功。请重试或阅读原文。");
    };
    setMessage("");
    setSpeaking(true);
    try {
      synth.speak(utterance);
    } catch {
      current.current = null;
      setSpeaking(false);
      setMessage("朗读没有成功。可以直接阅读原文。");
    }
  }

  return (
    <div className="space-y-3 rounded-md bg-surface p-3.5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant={speaking ? "primary" : "secondary"} className="min-h-11"
          icon={speaking ? <Square className={`${styles.player} size-4 fill-current`} aria-hidden /> : <Volume2 className="size-4" aria-hidden />}
          onClick={speak}>
          {speaking ? "停止朗读" : replay ? "再听一遍" : "播放英文"}
        </Button>
        {!replay ? <Button variant="ghost" className="min-h-11" onClick={() => setRevealed(!revealed)} aria-expanded={revealed}>
          {revealed ? "收起原文" : "展开原文"}
        </Button> : null}
      </div>
      <p className="text-[13px] text-content-soft" role="status">
        {message || (replay ? "设备本地合成语音，留意高亮部分。" : "设备本地合成语音。先听再选，也可以展开文字练方法。")}
      </p>
      {revealed ? <p lang="en" className={`${styles.enter} prose-reading`}>{text}</p> : null}
    </div>
  );
}

function Explanation({ review, listening }: { review: NonNullable<CoachView["review"]>; listening: boolean }) {
  const { chosen, correct, feedback, options } = review;
  const gotIt = chosen === correct;
  const cueIndex = review.stem.indexOf(review.cue);
  return (
    <div className={`${styles.enter} space-y-4`}>
      <h2 className={`flex items-center gap-2 text-lg font-semibold ${gotIt ? "text-succ" : "text-content"}`}>
        {gotIt ? <CheckCircle2 className="size-5" aria-hidden /> : <Lightbulb className="size-5 text-warn" aria-hidden />}
        {gotIt ? "答对了，核对一下依据" : chosen === 3 ? "跟着示范找依据" : "看看两个选项差在哪"}
      </h2>
      <p className="rounded-md bg-surface px-4 py-3 text-lg leading-relaxed text-content [overflow-wrap:anywhere]">
        {review.stem.slice(0, cueIndex)}<mark className={`${styles.cue} rounded-sm bg-warn-soft font-medium text-warn`}>{review.cue}</mark>{review.stem.slice(cueIndex + review.cue.length)}
      </p>
      {listening ? <Listen text={review.stem} replay /> : null}
      <p className="text-sm text-content-soft">{review.prompt}</p>
      <div className={`grid gap-3 ${!gotIt && chosen !== 3 ? "sm:grid-cols-2" : ""}`}>
        {!gotIt && chosen !== 3 ? (
          <div className="space-y-1 rounded-md border border-warn/15 bg-warn-soft px-4 py-3 text-sm leading-relaxed">
            <p className="font-semibold text-warn">你选了 {letters[chosen]} · {options[chosen]}</p>
            <p>{feedback[chosen]}</p>
          </div>
        ) : null}
        <div className="space-y-1 rounded-md border border-succ/20 bg-succ/5 px-4 py-3 text-sm leading-relaxed">
          <p className="font-semibold text-succ">正确答案 {letters[correct]} · {options[correct]}</p>
          <p>{feedback[correct]}</p>
        </div>
      </div>
      <details className="text-sm text-content-soft">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">其他选项为什么不合适？</summary>
        {options.map((option, i) => i !== chosen && i !== correct ? (
          <div key={i} className="mt-2 leading-relaxed">
            <p className="font-medium text-content">{letters[i]} · {option}</p>
            <p>{feedback[i]}</p>
          </div>
        ) : null)}
      </details>
      <section className="space-y-2 rounded-md bg-accent-soft p-4 text-sm leading-relaxed">
        <h3 className="font-semibold text-accent">下次怎么做</h3>
        <p>{review.tip}</p>
        <div className="mt-3 border-t border-accent/20 pt-3">
          <p className="font-medium">{review.example}</p>
          <p className="mt-1 text-content-soft">{review.walkthrough}</p>
        </div>
      </section>
    </div>
  );
}

function RoundLandscape({ justFinished }: { justFinished: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 138 78" fill="none" className={styles.landscape} data-arrived={justFinished}>
      <circle cx="94" cy="24" r="14" fill="#f5af5e" />
      <path stroke="#759b85" strokeWidth="1.4" strokeLinecap="round" d="m110 13 4 1 3-3m4 9 3 1 3-3" />
      <path fill="#b3d6c0" d="M0 70 26 47l13 3 24-25 32 26 23-16 20 6v37H0Z" />
      <path fill="#5b9780" d="m14 78 26-31 11-4 16-25 12 13 8 3 24 23 27-7v28Z" />
      <path fill="#fffae6" d="M44 56 67 18 78 30l9 4 10 10-17-8 3 7-13-11-2-8-8 19-4-3Z" />
      <path fill="#317964" d="m15 78 31-16 18-12 18 9 18-4 38-11v34Z" />
      <path fill="#195a50" d="m41 78 24-15 18 1 24-7 9 2 22-13v32Z" />
      <path pathLength="1" stroke="#ffdc95" strokeWidth="2.5" strokeLinecap="round"
        d="M82 80c1-9 34-11 19-15S55 63 71 54c9-5 12-9 4-14" />
    </svg>
  );
}

export function CoachExercise({ initial }: { initial: CoachView }) {
  const [view, setView] = useState(initial);
  // Revalidation also replaces the initial prop after a successful answer.
  const [answeredOnEntry] = useState(initial.answered);
  const justSaved = view.answered > answeredOnEntry;
  const [showReview, setShowReview] = useState(Boolean(initial.review));
  const [firstSelected, setFirstSelected] = useState(initial.round > 1);
  const [pending, start] = useTransition();
  const [savingChoice, setSavingChoice] = useState<number | null>(null);
  const [error, setError] = useState("");
  const card = useRef<HTMLDivElement>(null);
  const finished = !view.question;
  const second = view.phase === "open";
  const retest = view.round > 1;
  const reviewing = showReview && ((firstSelected && view.firstReview) || view.review);
  const answeredThisRound = view.answered - (view.round - 1) * 2;
  const step = finished || (second && !reviewing) ? 2 : 1;

  function focusCard() {
    requestAnimationFrame(() => {
      card.current?.focus({ preventScroll: true });
      card.current?.scrollIntoView({ block: "start" });
    });
  }

  function answer(choice: number) {
    if (pending || reviewing || finished) return;
    setError("");
    setSavingChoice(choice);
    start(async () => {
      try {
        const result = await answerCoachAction({ id: view.id, date: view.today, answered: view.answered, choice }, ...sessionArgs());
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setView(result.view);
        setFirstSelected(result.view.round > 1);
        setShowReview(Boolean(result.view.review));
        focusCard();
      } catch {
        setError("暂时无法确认是否已保存，请刷新后查看进度。");
      }
    });
  }

  return (
    <div className="exercise-view">
      <ExerciseBar title="三分钟短课" back={{ href: "/practice/coach", label: "全部短课" }}>
        <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-content-soft">
          {pending ? "正在保存…" : error ? "保存待确认" : view.answered > 0 ? (
            <><SavedMark key={view.answered} animate={justSaved} className="size-4 text-accent" />进度已保存</>
          ) : "作答后保存"}
        </span>
      </ExerciseBar>
      <ExerciseLayout side={
        <SidePanel title={retest ? "间隔复练" : "首次学习"} status={`已完成 ${answeredThisRound}/2 题`} value={answeredThisRound} total={2}>
          <ol>
            <StepStatus number={1} label="独立作答" active={step === 1 && !reviewing} done={answeredThisRound > 0} />
            <StepStatus number={2} label={view.recycled ? "旧题巩固" : "换句练习"} active={step === 2 && !finished} done={finished} />
          </ol>
          <p className="exercise-note">
            {retest ? "两题完成后，一起回看选项和原文依据。" : "先对照讲解找依据，再把方法用在第二题。"}
          </p>
        </SidePanel>
      }>
        <div ref={card} tabIndex={-1} role="region" aria-label="短课练习" className="scroll-mt-24 outline-none">
          <QuestionSheet>
            <QuestionHeading meta={<span>{retest ? "间隔复练" : "首次学习"}</span>}>
              <h2>{finished ? "本轮完成" : `第 ${step} / 2 题`}</h2>
              <span className="rounded-md bg-accent-soft px-2 py-1 text-[13px]">{TRACK_LABELS[view.track]}</span>
              <div className="relative hidden h-1 w-20 overflow-hidden rounded-full bg-surface-inset min-[400px]:block min-[960px]:hidden">
                <ProgressFill value={answeredThisRound} total={2} />
              </div>
            </QuestionHeading>
            <h2 className="mb-4 text-xl font-semibold tracking-tight sm:text-[24px]">{view.title}</h2>
            {reviewing ? (
              <>
                {finished ? (
                  <div className={`${styles.recap} mb-5 space-y-1 rounded-md bg-accent-soft p-4`}>
                    <p className="text-lg font-semibold text-accent">本轮答对 {view.hits} / 2 题</p>
                    <p className="text-sm leading-relaxed text-content-soft">
                      {view.phase === "passed" ? "连续两轮间隔复练全对。下一步，把方法用到一段没读过的材料里。" :
                        view.dueOn ? `${view.round === 1 ? "方法已经练过一次。" : view.streak ? "本次复练两题全对。" : "这次还有没把握的地方。"}${formatDisplayDate(view.dueOn)} 起可复练，遇到休息日可以晚点再做。` : null}
                    </p>
                    <RoundLandscape justFinished={justSaved} />
                  </div>
                ) : null}
                {view.firstReview && view.review ? (
                  <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="逐题回看">
                    {[view.firstReview, view.review].map((item, i) => (
                      <button type="button" key={i} aria-pressed={firstSelected === (i === 0)}
                        onClick={() => setFirstSelected(i === 0)}
                        className="min-h-11 rounded-sm border border-edge px-3 text-sm aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent">
                        第 {i + 1} 题 · {item.chosen === 3 ? "跳过" : item.correct === item.chosen ? "答对" : "答错"}
                      </button>
                    ))}
                  </div>
                ) : null}
                <Explanation key={reviewing.stem} review={reviewing} listening={view.track === "listening"} />
                <QuestionFooter>
                  {finished ? (
                    <>
                      <Link className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline" href="/practice/coach">再选一课</Link>
                      <Link className="inline-flex min-h-11 items-center rounded-sm bg-accent px-4 text-sm font-medium text-surface-raised hover:bg-accent-hover" href="/today">回到今日计划</Link>
                    </>
                  ) : (
                    <Button block size="lg" icon={<ArrowRight className="size-4" />} onClick={() => {
                      setShowReview(false);
                      focusCard();
                    }}>{view.recycled ? "换一句巩固" : "换一句试试"}</Button>
                  )}
                </QuestionFooter>
              </>
            ) : view.question ? (
              <div className={`${styles.enter} space-y-5`} key={view.answered}>
                {retest && <p className="text-sm text-content-soft">两题都答完再看讲解，先凭记忆独立判断。</p>}
                {view.track === "listening" ? <Listen key={view.answered} text={view.question.stem} /> : (
                  <p lang={/[\u4e00-\u9fff]/.test(view.question.stem) ? "zh-CN" : "en"} className="exercise-prompt">{view.question.stem}</p>
                )}
                <fieldset className="min-w-0 space-y-2.5" disabled={pending}>
                  <legend className="mb-3 w-full text-base font-medium">
                    {view.question.prompt}
                    <span className="mt-1 block text-[13px] font-normal text-content-soft">
                      {retest ? "点选即提交，跳过不计答对。" : "点选即提交并显示讲解。直接看讲解不计答对。"}
                    </span>
                  </legend>
                  {view.question.options.map((option, i) => (
                    <AnswerChoice key={i} letter={letters[i]} text={option} lang={/[\u4e00-\u9fff]/.test(option) ? "zh-CN" : "en"}
                      busy={pending && savingChoice === i} disabled={pending} onChoose={() => answer(i)} />
                  ))}
                  <Button type="button" className="min-h-11" variant="ghost" block loading={pending && savingChoice === 3} loadingText="正在保存…" onClick={() => answer(3)}>{retest ? "没把握，跳过这题" : "没把握，先看讲解"}</Button>
                </fieldset>
              </div>
            ) : null}
            {error ? <Notice className="mt-3" tone="danger" action={<Button variant="secondary" onClick={() => window.location.reload()}>刷新</Button>}>{error}</Notice> : null}
          </QuestionSheet>
        </div>
        {view.answered > 0 ? (
          <p className="mt-4 text-[13px] text-content-soft">连续通过复练 {view.streak} / 2 轮</p>
        ) : null}
        {view.track === "listening" ? <p className="mt-4 text-[13px] text-content-soft">这里练习提取线索。文字和设备朗读均不计入听力水平评估。</p> : null}
      </ExerciseLayout>
    </div>
  );
}
