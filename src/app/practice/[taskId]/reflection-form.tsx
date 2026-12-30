"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { NotebookPen, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
import type { useAnswerDraft } from "@/components/exercise/answer-draft";
import type { StudyTimer } from "@/components/study-timer";
import { audioLabel, videoClock, type CourseProgress, type CourseTrack } from "@/domain/course-guide";
import type { Continuation } from "@/domain/drill-work";
import type { Skill } from "@/domain/types";
import { paperMethod } from "@/domain/paper-practice";
import { sessionArgs } from "@/lib/study-session";
import { videoBookmark, type DrillDraft, type EditDrill } from "./drill-draft";
import { saveGuidedDrillAction } from "./guided-actions";
import { PaperNote, paperIssue } from "./paper-entry";

export function ReflectionForm({
  taskId, timer, example, hasReminders, paperSkill, estimatedMinutes, noteLimit, initial, course, draft, edit,
}: {
  draft: ReturnType<typeof useAnswerDraft<DrillDraft>>;
  edit: EditDrill;
  course?: { track: CourseTrack; progress: CourseProgress };
  initial?: Continuation;
  noteLimit?: number;
  paperSkill?: Skill;
  estimatedMinutes: number;
  taskId: string;
  timer: StudyTimer;
  example: string;
  hasReminders: boolean;
}) {
  const router = useRouter();
  const { mode, position, reflection, nextDraft, minutes, attached, entry, audio, video, choices, intent } = draft.value;
  const previousAudio = course?.progress.audio;
  const mark = videoBookmark(course?.track, video);
  const suggestedPosition = audio ? audioLabel(audio)
    : previousAudio && initial?.position === audioLabel(previousAudio) ? initial.position : "";
  const paused = mode !== "done";
  const paperPractice = attached ? entry : undefined;
  const nextStep = nextDraft ?? (paperPractice ? paperMethod(paperPractice).action : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const elapsed = Number(minutes ?? timer.minutes);
  const reviewHint = intent === "pin" ? "固定加入复习，明天首次到期。遇休息日可以顺延。"
    : intent === "journal" ? "仅保留在「复习 · 练习存档」，以后可以手动加入复习。"
    : noteLimit === 0 ? "到期量较大，今天自动存档。重要错题可以固定加入。"
    : paperPractice?.result === "correct" || paperPractice?.result === "pending"
      ? "答对或待核对的题自动存档。想再练一次，可以固定加入。"
      : `今天自动选至多 ${noteLimit} 条，优先错题。其余留在练习存档。`;
  useDraftGuard(!pending && draft.status === "temporary" && draft.dirty);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (mark.error) return setError(mark.error + " 请返回材料修改视频位置。");
    const missing = paperPractice && paperIssue(paperPractice);
    if (missing) return setError(missing);
    if (!paused && reflection.trim() === nextStep.trim()) {
      return setError("两处填写的内容相同。请把下次的做法改成一个具体动作。");
    }
    const recalledTaskIds = Object.keys(choices).filter(id => choices[id] === "recalled");
    const missedTaskIds = Object.keys(choices).filter(id => choices[id] === "missed");
    if (hasReminders && !recalledTaskIds.length && !missedTaskIds.length) {
      return setError("请展开上方笔记，勾选至少一条笔记的回忆结果。");
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await saveGuidedDrillAction({
          taskId,
          elapsedMinutes: elapsed,
          ...(mark.mark ? { bookmark: mark.mark } : {}),
          ...(audio ? { audio } : {}),
          ...(paperPractice ? { paperPractice } : {}),
          ...(mode === "done" ? {
            recalledTaskIds, missedTaskIds,
            ...(noteLimit !== undefined ? { reviewIntent: intent } : {}),
            reflection, nextStep,
          } : { resume: { stage: mode, position: position.trim() || suggestedPosition, reflection, nextStep } }),
        }, ...sessionArgs());
        if (!result.ok) return setError(result.error);
        draft.finish();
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
      <p className="mt-1 text-[13px] leading-relaxed text-content-soft">
        {initial?.recordedMinutes ? `此前已记 ${initial.recordedMinutes} 分钟，只填这次新增的用时。`
          : initial ? "只填这次新增的用时，之前的记录会保留。" : "记录实际用时和复盘要点，这项练习不计分。"}
      </p>
      <form className="paper-reflection" id="guided-reflection" onSubmit={submit} onChange={() => setError(null)}>
        <fieldset disabled={pending} className="mt-3 flex min-w-0 flex-col gap-3 sm:mt-4 sm:gap-4">
          {paperSkill && (
            <div role="group" aria-label="本次进度" className="grid grid-cols-3 gap-1 rounded-xl bg-surface-sunken p-1">
              {(["done", "practice", "review"] as const).map(value => (
                <button key={value} type="button" aria-pressed={mode === value}
                  onClick={() => { edit({ mode: value }); setError(null); }}
                  className="min-h-11 rounded-lg px-1 text-sm font-medium text-content-soft transition-colors aria-pressed:bg-surface-raised aria-pressed:text-accent aria-pressed:shadow-sm">
                  {{ done: "已复盘", practice: "还没做完", review: "待复盘" }[value]}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="text-sm font-medium text-content" htmlFor="minutes">实际用时（分钟）</label>
            <Input id="minutes" name="minutes" className="ml-auto w-20 text-base tabular" type="number"
              min={1} max={600} required inputMode="numeric"
              value={minutes ?? timer.minutes ?? ""} onChange={event => edit({ minutes: event.target.value })} />
            {minutes !== null && timer.minutes !== undefined && <Button variant="ghost" size="sm"
              onClick={() => edit({ minutes: null })} icon={<RotateCcw aria-hidden size={14} />}>用计时值</Button>}
          </div>
          {elapsed > estimatedMinutes && elapsed <= 600 && (
            <p role="status" className="-mt-2 text-sm text-accent">比预计多用 {elapsed - estimatedMinutes} 分钟，保存后会按剩余时间缩减任务。</p>
          )}
          {elapsed > 0 && elapsed * 3 < estimatedMinutes && !paused ? (
            <p className="-mt-2 text-sm leading-relaxed text-content-soft">
              请核对分钟数。{paperSkill && "部分完成可选「还没做完」。"}
            </p>
          ) : null}
          {paused && (
            <Field label={mode === "review" ? "下次复盘哪一题？" : "下次从哪里继续？"} htmlFor="resume-at"
              hint="本轮后续专项日优先接着练。已用时间会保留，这次不生成复习笔记。">
              <Input id="resume-at" required={!suggestedPosition} maxLength={80} value={position} onChange={e => edit({ position: e.target.value })}
                placeholder={suggestedPosition || "如讲义第 8 页，第 3 题，核对原文依据"} />
            </Field>
          )}
          {mark.mark && <p className="text-sm text-accent">视频 · {mark.mark.watched ? "本讲已看完" : videoClock(mark.mark.seconds)}</p>}
          {audio && <p className="text-sm text-accent">将保存录音位置 · {audioLabel(audio)}</p>}
          {entry && <PaperNote entry={entry} attached={attached} edit={change => {
            setError(null);
            edit(change);
          }} suggest={!paused && !nextStep} suggested={nextDraft === null} />}
          <fieldset hidden={paused} disabled={paused} className="min-w-0 space-y-3 sm:space-y-4">
            <Field label="这次学到了什么，或哪里做错了？" htmlFor="reflection" suffix={`${reflection.length}/160`}>
              <Textarea id="reflection" name="reflection" rows={2} required minLength={2} maxLength={160}
                value={reflection} onChange={event => edit({ reflection: event.target.value })}
                placeholder={`例如，${example}`} />
            </Field>
            <Field label="下次怎么做？" htmlFor="nextStep" suffix={`${nextStep.length}/160`}>
              <Textarea id="nextStep" name="nextStep" rows={2} required minLength={2} maxLength={160}
                value={nextStep} onChange={event => edit({ nextDraft: event.target.value })}
                placeholder="写一个能执行的动作。" />
            </Field>
            {noteLimit !== undefined && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="review-intent" className="text-sm font-medium text-content">复习安排</label>
                  <select name="reviewIntent" id="review-intent" value={intent} aria-describedby="review-hint"
                    onChange={event => edit({ intent: event.target.value as DrillDraft["intent"] })}
                    className="h-11 min-w-0 max-w-full rounded-sm border border-edge-strong bg-surface-raised ps-3 pe-2 text-sm text-content">
                    <option value="auto">自动筛选重点</option>
                    <option value="pin">固定加入复习</option>
                    <option value="journal">只存档</option>
                  </select>
                </div>
                <p id="review-hint" role="status" className="mt-1.5 text-[13px] leading-relaxed text-content-soft">{reviewHint}</p>
              </div>
            )}
          </fieldset>
        </fieldset>
        {error && !pending ? <Notice className="mt-3" tone="danger">{error}</Notice> : null}
        <Button type="submit" className="mt-4" block size="lg" loading={pending} loadingText="正在保存…">{paused ? "保存进度，下次继续" : "保存练习记录"}</Button>
      </form>
    </Panel>
  );
}
