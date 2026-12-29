import { coachLessons } from "@/content/coach";
import { coachPhase } from "@/domain/coach";
import { isReviewDeckTask } from "@/domain/review-deck";
import { reviewOutlook } from "@/domain/review-outlook";
import { SKILL_LABELS } from "@/domain/types";
import type { Repositories } from "@/repositories/ports";
import { drillReminders, getReviewLibrary } from "./drill-reminders";
import { nextVerificationDate, noteRestCalendar } from "./note-review";
import { getPlannedReadingReview } from "./plan";
import { listReadingRetests } from "./reading-retest";
import { getTaskReviewItems } from "./review-deck";

/** Show due items separately from work already allocated to today's time budget. */
export function getReviewQueue(repos: Repositories, profileId: string, today: string) {
  const reading = listReadingRetests(repos, profileId, today);
  const notes = getReviewLibrary(repos, profileId, today).map(note => ({
    ...note, paperPractice: undefined, checkOn: nextVerificationDate(note),
  }));
  const exercises = repos.review.listAll(profileId).map(item => ({
    id: item.id, prompt: item.prompt, dueOn: item.dueOn, reps: item.reps,
    category: item.contentRef?.contentType === "vocabulary_set" ? "词汇" : SKILL_LABELS[item.skill],
  })).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const states = new Map(repos.coach.list(profileId).map(state => [state.lessonId, state]));
  const lessons = coachLessons.map(({ id, title, track }) => {
    const state = states.get(id);
    return { id, title, track, state, phase: coachPhase(state, today) };
  }).filter(item => item.phase === "due" || item.phase === "open" || item.phase === "waiting")
    .sort((a, b) => (a.state?.dueOn ?? today).localeCompare(b.state?.dueOn ?? today));
  const schedule = reviewOutlook(today, { notes, reading, lessons, exercises });
  const [mode, ...future] = noteRestCalendar(repos, profileId, schedule.days.map(day => day.date));
  const plan = mode === "available" ? repos.plan.getPlan(profileId, today) : null;
  const open = plan?.availableMinutes ? plan.tasks.filter(task => task.status === "pending" || task.status === "in_progress") : [];
  const deck = open.find(isReviewDeckTask);
  const assigned = new Set(deck ? getTaskReviewItems(repos, profileId, deck, today).map(item => item.id) : []);
  const retest = open.find(task => task.contentRef?.contentType === "reading_retest");
  const planned = retest && getPlannedReadingReview(repos, profileId, retest.id, today);
  const recall = open.find(task => task.contentRef?.contentType === "guided_drill" && task.contentRef.contentId === "recall");
  const reminders = recall ? drillReminders(repos, profileId, today) : [];
  const readyLessons = lessons.filter(item => item.phase === "due");
  const others = lessons.filter(item => item.phase !== "due").sort((a, b) => Number(b.phase === "open") - Number(a.phase === "open"));
  const previews = Object.fromEntries(schedule.days.slice(1).map((day, index) => {
    const exercise = exercises.find(item => item.dueOn === day.date);
    return [day.date, {
      mode: future[index],
      examples: {
        notes: notes.find(item => !item.journal && !item.complete && item.dueOn === day.date)?.title,
        reading: reading.upcoming.find(item => item.dueOn === day.date)?.label,
        exercises: exercise && exercise.category + " · 独立作答后核对",
        lessons: lessons.find(item => item.phase === "waiting" && item.state?.dueOn === day.date)?.title,
      },
    }];
  }));
  return {
    mode, notes, reading, exercises, lessons, schedule, deck, assigned, planned,
    recall, reminders, readyLessons, others, previews,
  };
}
