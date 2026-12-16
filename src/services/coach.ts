import { z } from "zod";
import { coachCatalog, coachLessons } from "@/content/coach";
import { exercise, advanceCoach, coachPhase, TRACK_LABELS, type CoachLesson, type CoachState } from "@/domain/coach";
import type { SkillProfile } from "@/domain/models";
import { deriveWeaknesses } from "@/domain/scoring";
import { mockGuidance } from "@/domain/mock-guidance";
import { isISODate } from "@/lib/date";
import type { Repositories } from "@/repositories/ports";

export function coachHome(repos: Repositories, profileId: string, today: string, profile: SkillProfile | null) {
  const states = new Map(repos.coach.list(profileId).map((row) => [row.lessonId, row]));
  const items = coachLessons.map(({ id, title, track }) => {
    const state = states.get(id);
    return { id, title, track, state, phase: coachPhase(state, today) };
  });
  const due = items.filter((item) => item.phase === "due")
    .sort((a, b) => a.state!.dueOn!.localeCompare(b.state!.dueOn!) || a.state!.roundHits - b.state!.roundHits);
  const open = items.filter((item) => item.phase === "open")
    .sort((a, b) => b.state!.lastOn.localeCompare(a.state!.lastOn));
  const fresh = items.filter((item) => item.phase === "new");
  const cycle = repos.studyCycles.getLatest(profileId);
  const active = cycle?.intensiveMinutes && cycle.startOn <= today && today <= cycle.endOn;
  const advice = active ? mockGuidance(
    repos.studyCycles.listMocks(profileId).filter((row) => row.cycleId === cycle.id && row.date >= cycle.startOn),
    today, repos.learner.getGoal(profileId)?.targetScore,
  ) : null;
  const fromMock = fresh.find((item) => item.track === advice?.focus);
  // 优先完成复练。初诊只作起步参考，有本轮整卷后不再拿初诊覆盖更近的成绩。
  const dimensions = deriveWeaknesses((profile?.dimensions ?? []).filter((item) =>
    item.confidence !== "low" && item.dimension !== "writing" && item.dimension !== "translation" &&
    item.gradedItems > 0 && item.evidence.length > 0));
  const diagnosticHint = !advice || advice.kind === "none"
    ? dimensions.find((dim) => fresh.some((item) => item.track === dim.dimension)) : undefined;
  const fromDiagnostic = diagnosticHint && fresh.find((item) => item.track === diagnosticHint.dimension);
  const pick = open[0] ?? due[0] ?? fromMock ?? fromDiagnostic ?? fresh[0];
  const reason = !pick ? "" : pick.phase === "open" ? "上次已答完第一题，接着把方法用到另一句。"
    : pick.phase === "due" ? "间隔复练已到时间，先凭记忆独立试一次。"
    : pick === fromMock ? `${advice?.reason}可以试试这节${TRACK_LABELS[pick.track]}方法课。`
    : pick === fromDiagnostic ? `初诊建议复查${TRACK_LABELS[pick.track]}。未确认错因，先用新题练习。`
    : "先自己试，再对照示范，用第二题检验。";
  // 复练只统计已交完的轮次，避免通过查看进度提前知道第一题的对错。
  const scored = items.flatMap(({ state, phase }) => {
    if (!state) return [];
    const pending = phase === "open" && state.answered > 1;
    return [{ answered: state.answered - Number(pending), correct: state.correct - (pending ? state.roundHits : 0) }];
  });
  return {
    items, pick, reason, dueCount: due.length, openCount: open.length,
    answered: scored.reduce((n, item) => n + item.answered, 0),
    correct: scored.reduce((n, item) => n + item.correct, 0),
    passed: items.filter((item) => item.phase === "passed").length,
    practicedToday: items.some((item) => item.state?.lastOn === today),
  };
}
export type CoachHome = ReturnType<typeof coachHome>;

function project(lesson: CoachLesson, state: CoachState | undefined, today: string) {
  const { id, title, track } = lesson;
  const phase = coachPhase(state, today);
  const answered = state?.answered ?? 0;
  const done = phase === "waiting" || phase === "passed";
  const next = exercise(lesson, answered);
  const betweenRetestQuestions = phase === "open" && answered > 1;
  function feedback(index: number, chosen: number) {
    return { ...exercise(lesson, index), chosen, tip: lesson.tip, example: lesson.example, walkthrough: lesson.walkthrough };
  }
  // 只发当前题的公开内容。开始新一轮复测时，先前的提示也不下发。
  return {
    id, title, track, phase, today, answered, round: Math.floor((done ? answered - 1 : answered) / 2) + 1,
    recycled: (done ? answered - 1 : answered) >= lesson.questions.length,
    dueOn: state?.dueOn ?? null, streak: state?.streak ?? 0, hits: betweenRetestQuestions ? null : state?.roundHits ?? 0,
    question: done ? null : { stem: next.stem, prompt: next.prompt, options: next.options },
    review: state && (answered === 1 || done) ? feedback(answered - 1, state.lastChoice) : null,
    firstReview: state && done ? feedback(answered - 2, state.firstChoice) : null,
  };
}
export type CoachView = ReturnType<typeof project>;

export function getCoachLesson(repos: Repositories, profileId: string, id: string, today: string) {
  const lesson = coachCatalog.get(id);
  if (!lesson || repos.learner.getProfile()?.id !== profileId) return null;
  return project(lesson, repos.coach.get(profileId, id), today);
}

const answer = z.object({
  id: z.string().min(1).max(80),
  date: z.string().refine(isISODate),
  answered: z.number().int().nonnegative(),
  choice: z.number().int().min(0).max(3), // 3 为主动看讲解，不计答对。
}).strict();
export type CoachAnswer = z.infer<typeof answer>;

export function answerCoach(repos: Repositories, profileId: string, today: string, raw: unknown):
  { ok: true; view: CoachView } | { ok: false; error: string } {
  const parsed = answer.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "请检查题目和选项。" };
  const input = parsed.data;
  const lesson = coachCatalog.get(input.id);
  const stale = { ok: false as const, error: "练习进度或日期已变化，请刷新后继续。" };
  if (!lesson || today !== input.date) return stale;
  return repos.transaction(() => {
    if (repos.learner.getProfile()?.id !== profileId) return stale;
    const state = repos.coach.get(profileId, input.id);
    const phase = coachPhase(state, today);
    if ((state && state.lastOn > today) || phase === "passed" || phase === "waiting" ||
        (state?.answered ?? 0) !== input.answered) return stale;
    const next = advanceCoach(lesson, state, today, input.choice);
    if (!repos.coach.advance(profileId, next)) return stale;
    return { ok: true as const, view: project(lesson, next, today) };
  });
}
