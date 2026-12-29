import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { startStudyCycle } from "@/services/study-cycle";
import { getTodayView, setAvailableMinutes } from "@/services/plan";
import { getResumeOffer, resumeDrill } from "@/services/resume-drill";
import { drillReminders, submitGuidedDrill } from "@/services/guided-drill";
import { getReviewLibrary } from "@/services/drill-reminders";
import { paperSeenInDrills } from "@/services/paper-practice";
import { drillContext, drillSplit, recordedDrillMinutes } from "@/domain/drill-work";
import { COURSE_GUIDES, COURSE_TRACKS, courseProgress, videoLink, validBookmark } from "@/domain/course-guide";
import { intensiveTasks } from "@/domain/intensive-plan";
import { buildStudyCycleCalendar } from "@/domain/study-cycle";

const start = "2027-01-18";
const endOn = "2027-02-28";
const resume = { position: "讲义第 8 页，第 3 题", stage: "review" as const, reflection: "定位到转折前" };
const first = COURSE_GUIDES.reading.videos[0];
const bookmark = { video: first.id, seconds: 522, watched: false };
const paperPractice = { paper: "专项练习卷甲", question: "3", skill: "reading", result: "pending" } as const;
function visit(date: string) {
  vi.setSystemTime(new Date(date + "T10:00:00"));
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  visit(start);
});
afterEach(() => vi.useRealTimers());

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  const profile = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, targetScore: 600, examCountdownPaused: true });
  if (!profile.ok) throw Error(profile.error);
  const id = profile.profile.id;
  expect(startStudyCycle(repos, id, start, start, undefined, { minutes: 120, endOn })).toEqual({ ok: true });
  const today = getTodayView(repos, id, start);
  const reading = today.tasks.find(t => t.task.contentRef?.contentId === "reading")!.task;
  return { repos, id, today, reading, partial: { taskId: reading.id, elapsedMinutes: 55, resume, bookmark, paperPractice } };
}

describe("分项用时、停点和独立练习", () => {
  it("当天先用空余时间接着订正，重复点击不增加任务，两段用时各记一次", () => {
    using db = createTestDb();
    const { repos, id, partial, today } = setup(db);
    expect(submitGuidedDrill(repos, id, { ...partial, elapsedMinutes: 10 }).ok).toBe(true);
    expect(getTodayView(repos, id, start)).toMatchObject({ totalCount: today.totalCount, completedCount: 0 });
    expect(getTodayView(repos, id, start).tasks.filter(t => t.waitingToResume)).toHaveLength(1);
    const offer = getResumeOffer(repos, id, partial.taskId)!;
    expect(offer.minutes).toBe(15);
    expect(offer.adjusted).toBeUndefined();
    const result = resumeDrill(repos, id, partial.taskId, offer);
    if (!result.ok) throw Error(result.error);
    expect(resumeDrill(repos, id, partial.taskId, offer).ok).toBe(false);
    const active = getTodayView(repos, id, start);
    expect(active).toMatchObject({ totalCount: today.totalCount, completedCount: 0 });
    expect(active.tasks.some(t => t.waitingToResume)).toBe(false);
    expect(active.nextTask?.task).toMatchObject({
      id: result.taskId, status: "in_progress", contentRef: { continuation: { ...resume, paper: paperPractice, recordedMinutes: 10 } },
    });
    expect(submitGuidedDrill(repos, id, {
      taskId: result.taskId, elapsedMinutes: 12, reflection: "例证不是观点", nextStep: "先找主题句",
      paperPractice: { ...paperPractice, result: "wrong" },
    }).ok).toBe(true);
    const after = getTodayView(repos, id, start);
    expect(after.completedMinutes).toBe(22);
    expect(after).toMatchObject({ totalCount: today.totalCount, completedCount: 1 });
    expect(after.recentActivity.at(-1)).toMatchObject({ minutes: 22, tasksCompleted: 1 });
    expect(after.plannedMinutes).toBeLessThanOrEqual(120);
    expect(after.tasks.some(t => t.waitingToResume)).toBe(false);
    expect(getResumeOffer(repos, id, partial.taskId)).toBeNull();
    expect(drillReminders(repos, id, "2027-01-19")).toHaveLength(1);
  });

  it("多次续练跨天只带上已记的累计用时，不把前一天再算一遍", () => {
    using db = createTestDb();
    const { repos, id, partial } = setup(db);
    expect(submitGuidedDrill(repos, id, { ...partial, elapsedMinutes: 18 }).ok).toBe(true);
    const result = resumeDrill(repos, id, partial.taskId, getResumeOffer(repos, id, partial.taskId)!);
    if (!result.ok) throw Error(result.error);
    expect(submitGuidedDrill(repos, id, { ...partial, taskId: result.taskId, elapsedMinutes: 5 }).ok).toBe(true);
    expect(getTodayView(repos, id, start).completedMinutes).toBe(23);
    const date = "2027-01-20";
    visit(date);
    expect(setAvailableMinutes(repos, id, 10, date).ok).toBe(true);
    const next = getTodayView(repos, id, date).nextTask!.task;
    expect(next.contentRef?.continuation?.recordedMinutes).toBe(23);
    expect(submitGuidedDrill(repos, id, {
      taskId: next.id, elapsedMinutes: 4, reflection: "漏看范围", nextStep: "标出范围词",
    }).ok).toBe(true);
    const final = getTodayView(repos, id, date);
    expect(final.completedMinutes).toBe(4);
    expect(final.completedCount).toBe(1);
    expect(recordedDrillMinutes(next.contentRef?.continuation, final.completedMinutes)).toBe(27);
    expect(recordedDrillMinutes(resume, 4)).toBeUndefined();
  });

  it("时间已排满时只调整一项未开始的专项，不能改动计时中的任务或复习", () => {
    using db = createTestDb();
    const { repos, id, today, partial } = setup(db);
    expect(submitGuidedDrill(repos, id, { ...partial, elapsedMinutes: 30 }).ok).toBe(true);
    const listening = today.tasks.find(t => t.task.contentRef?.contentId === "listening")!.task;
    const translation = today.tasks.find(t => t.task.contentRef?.contentId === "translation")!.task;
    const before = getResumeOffer(repos, id, partial.taskId)!;
    repos.plan.updateTaskStatus(listening.id, "in_progress", null);
    expect(resumeDrill(repos, id, partial.taskId, before).ok).toBe(false);
    const offer = getResumeOffer(repos, id, partial.taskId)!;
    expect(offer.adjusted).toMatchObject({ id: translation.id, minutes: translation.estimatedMinutes - offer.minutes });
    expect(getResumeOffer(repos, "other", partial.taskId)).toBeNull();
    expect(resumeDrill(repos, id, partial.taskId, { ...offer, minutes: 25 }).ok).toBe(false);
    expect(resumeDrill(repos, id, partial.taskId, offer).ok).toBe(true);
    const after = getTodayView(repos, id, start);
    expect(after.plannedMinutes).toBe(120);
    for (const { task } of today.tasks.filter(t => ![translation.id, partial.taskId].includes(t.task.id))) {
      expect(after.tasks.find(t => t.task.id === task.id)?.task.estimatedMinutes).toBe(task.estimatedMinutes);
    }
    expect(after.tasks.find(t => t.task.id === listening.id)?.task.status).toBe("in_progress");
  });

  it("已改为休息、已跨日或全天超时后，旧页面无法追加任务", () => {
    for (const change of ["rest", "nextDay", "overrun"]) {
      using db = createTestDb();
      visit(start);
      const { repos, id, partial } = setup(db);
      expect(submitGuidedDrill(repos, id, { ...partial, elapsedMinutes: change === "overrun" ? 125 : 8 }).ok).toBe(true);
      const offer = getResumeOffer(repos, id, partial.taskId);
      if (change === "rest") expect(setAvailableMinutes(repos, id, 0, start).ok).toBe(true);
      if (change === "nextDay") visit("2027-01-19");
      expect(getResumeOffer(repos, id, partial.taskId)).toBeNull();
      if (offer) expect(resumeDrill(repos, id, partial.taskId, offer).ok).toBe(false);
    }
  });

  it("另一项意外超时也保留已经开始的练习及计时编号，超过全天预算时不再排新题", () => {
    using db = createTestDb();
    const { repos, id, today, partial } = setup(db);
    const listening = today.tasks.find(t => t.task.contentRef?.contentId === "listening")!.task;
    repos.plan.updateTaskStatus(listening.id, "in_progress", null);
    expect(submitGuidedDrill(repos, id, { ...partial, elapsedMinutes: 110 }).ok).toBe(true);
    const after = getTodayView(repos, id, start);
    expect(after.nextTask?.task).toMatchObject({
      id: listening.id, estimatedMinutes: listening.estimatedMinutes, status: "in_progress",
    });
    expect(after.tasks.some(t => t.task.status === "pending")).toBe(false);
    expect(after.warnings.join("")).toContain("已保留进行中的练习");
    expect(getResumeOffer(repos, id, partial.taskId)).toBeNull();
    expect(submitGuidedDrill(repos, id, {
      taskId: listening.id, elapsedMinutes: 8, resume: { stage: "practice", position: "第3题" },
    }).ok).toBe(true);
    expect(getTodayView(repos, id, start).completedMinutes).toBe(118);
  });


  it("只给听力保存有效套号和录音位置，重开后读出最新停点", () => {
    using db = createTestDb();
    const { repos, id, today, partial } = setup(db);
    const taskId = today.tasks.find(t => t.task.contentRef?.contentId === "listening")!.task.id;
    const audio = { set: 3, seconds: 18, ended: false };
    const input = { taskId, elapsedMinutes: 10, resume: { stage: "practice", position: "第 3 套 · 00:18" }, audio };
    for (const change of [{ set: 6 }, { set: 0 }, { seconds: -1 }, { seconds: 7201 }, { seconds: 0.5 }, { ended: 1 }]) {
      expect(submitGuidedDrill(repos, id, { ...input, audio: { ...audio, ...change } }).ok).toBe(false);
    }
    expect(submitGuidedDrill(repos, id, { ...partial, audio }).ok).toBe(false);
    expect(submitGuidedDrill(repos, id, input).ok).toBe(true);
    const reopened = createSqliteRepositories(db);
    const events = reopened.records.listGuidedNotes(id, start, start);
    expect(courseProgress(events, "reading").audio).toBeUndefined();
    expect(courseProgress(events, "listening").audio).toEqual(audio);
    const result = resumeDrill(reopened, id, taskId, getResumeOffer(reopened, id, taskId)!);
    if (!result.ok) throw Error(result.error);
    const latest = { set: 4, seconds: 1200, ended: true };
    expect(submitGuidedDrill(reopened, id, { ...input, taskId: result.taskId, audio: latest }).ok).toBe(true);
    expect(courseProgress(reopened.records.listGuidedNotes(id, start, start), "listening").audio).toEqual(latest);
  });

  it("超时只缩减原有任务，休息日不推进，重开后先完成上次复盘，收尾后不再续练", () => {
    using db = createTestDb();
    const { repos, id, today, partial } = setup(db);
    expect(submitGuidedDrill(repos, id, partial)).toEqual({ ok: true });
    expect(submitGuidedDrill(repos, id, partial).ok).toBe(false);
    const adjusted = getTodayView(repos, id, start);
    expect(adjusted.completedMinutes).toBe(55);
    expect(adjusted.recentActivity.at(-1)).toMatchObject({ minutes: 55, tasksCompleted: 0 });
    expect(adjusted.plannedMinutes).toBeLessThanOrEqual(today.availableMinutes);
    expect(adjusted.tasks.some(t => t.task.contentRef?.contentId === "correction")).toBe(true);
    for (const { task } of adjusted.tasks) {
      expect(today.tasks.some(old => old.task.contentRef?.contentId === task.contentRef?.contentId)).toBe(true);
    }
    expect(repos.records.getSkillEvidence(id)).toEqual({});
    expect(paperSeenInDrills(repos, id, paperPractice.paper, start)).toBe(true);
    expect(getReviewLibrary(repos, id, start)).toEqual([]);
    const tomorrow = "2027-01-19";
    visit(tomorrow);
    expect(setAvailableMinutes(repos, id, 0, tomorrow).ok).toBe(true);
    expect(getTodayView(repos, id, tomorrow).tasks).toHaveLength(0);
    const after = "2027-01-20";
    visit(after);
    const reopened = createSqliteRepositories(db);
    const events = reopened.records.listGuidedNotes(id, start, after);
    expect(courseProgress(events, "reading").marks[first.id]).toEqual(bookmark);
    expect(courseProgress(events, "listening").marks).toEqual({});
    expect(drillReminders(reopened, id, after)).toHaveLength(0);
    expect(setAvailableMinutes(reopened, id, 10, after).ok).toBe(true);
    const next = getTodayView(reopened, id, after).nextTask!.task;
    expect(next.estimatedMinutes).toBe(10);
    expect(next.contentRef?.continuation).toMatchObject({ ...resume, paper: paperPractice, recordedMinutes: 55 });
    expect(next.title).toContain("接着复盘");
    expect(submitGuidedDrill(reopened, id, {
      taskId: next.id, elapsedMinutes: 9, reflection: "错把例子当论点", nextStep: "标记转折处的主张",
      bookmark: { ...bookmark, watched: true, seconds: first.seconds },
      paperPractice: { ...paperPractice, result: "wrong" },
    })).toEqual({ ok: true });
    const rows = reopened.records.listGuidedNotes(id, start, after);
    expect(drillContext(rows).resume).toEqual({});
    expect(courseProgress(rows, "reading").next?.id).toBe(COURSE_GUIDES.reading.videos[1].id);
    expect(drillReminders(reopened, id, "2027-01-21")).toHaveLength(1);
  });

  it("迟到的保存、无效停点、跨科进度和越界时间都不能改变计划或笔记", () => {
    using db = createTestDb();
    const { repos, id, partial, today } = setup(db);
    for (const change of [
      { resume: { ...resume, recordedMinutes: 500 } },
      { resume: { ...resume, position: "  " } }, { resume: { ...resume, stage: "wrong" } },
      { bookmark: { ...bookmark, video: COURSE_GUIDES.listening.videos[0].id } },
      { bookmark: { ...bookmark, seconds: first.seconds + 1 } },
      { bookmark: { ...bookmark, watched: true } }, { bookmark: { ...bookmark, seconds: 1.2 } },
      { taskId: today.tasks.find(t => t.task.contentRef?.contentId === "recall")!.task.id, bookmark: undefined, paperPractice: undefined },
    ]) expect(submitGuidedDrill(repos, id, { ...partial, ...change }).ok).toBe(false);
    expect(setAvailableMinutes(repos, id, 0, start).ok).toBe(true);
    expect(submitGuidedDrill(repos, id, partial).ok).toBe(false);
    expect(repos.records.listGuidedNotes(id, start, start)).toHaveLength(0);
  });

  it("超出全天时间也如实计时，提前练完不会多排新任务", () => {
    for (const elapsedMinutes of [8, 125]) {
      using db = createTestDb();
      const { repos, id, partial, today } = setup(db);
      expect(submitGuidedDrill(repos, id, { ...partial, elapsedMinutes }).ok).toBe(true);
      const after = getTodayView(repos, id, start);
      expect(after.completedMinutes).toBe(elapsedMinutes);
      if (elapsedMinutes > 120) {
        expect(after.nextTask).toBeNull();
        expect(after.plannedMinutes).toBe(125);
      } else expect(after.tasks.map(x => x.task.id)).toEqual(today.tasks.map(x => x.task.id));
    }
  });

  it("只对多次超时的科目留余量，单次异常、中断和其他科目不扭曲分配", () => {
    const samples = [15, 600, 16, 15].map(elapsedMinutes => ({
      date: start, contentId: "reading", plannedMinutes: 15, elapsedMinutes,
    }));
    expect(drillContext(samples).extra).toEqual({});
    const context = drillContext([25, 32, 50].map(elapsedMinutes => ({ ...samples[0], elapsedMinutes })));
    expect(context.extra).toEqual({ reading: 10 });
    expect(drillContext(samples.map(s => ({ ...s, resume }))).extra).toEqual({});
    const calendar = buildStudyCycleCalendar({
      today: start, startOn: start, endOn, intensiveMinutes: 120, preferences: { weekdayMinutes: 60, weekendMinutes: 90 },
    });
    const generate = (budget: number, adapt: boolean) => intensiveTasks({ calendar, today: start, results: [],
      budget, done: [], reviews: [], readingTask: null, mock: undefined, context: adapt ? context : undefined });
    const minutes = (adapt: boolean) => generate(120, adapt).find(t => t.skill === "reading" && t.contentRef?.contentId === "reading")!.estimatedMinutes;
    expect(minutes(true)).toBeGreaterThan(minutes(false));
    expect(generate(120, false).some(t => t.skill === "translation" && t.estimatedMinutes >= 40)).toBe(true);
    for (let budget = 5; budget <= 300; budget++) {
      const tasks = generate(budget, true);
      expect(tasks.reduce((sum, t) => sum + t.estimatedMinutes, 0)).toBeLessThanOrEqual(budget);
      expect(tasks.every(t => t.estimatedMinutes >= 5)).toBe(true);
      const split = drillSplit(budget);
      expect(split.review).toBeGreaterThanOrEqual(1);
      expect(split.practice + split.rest + split.review).toBe(budget);
    }
  });

  it("只打开链接不推进书签，视频地址只带公开编号和续看时间", () => {
    const ids = new Set<string>();
    for (const track of COURSE_TRACKS) {
      const progress = courseProgress([], track);
      for (const item of COURSE_GUIDES[track].videos) {
        expect(ids.has(item.id)).toBe(false);
        ids.add(item.id);
        expect(videoLink(item, 30)).toMatch(/^https:\/\/www\.bilibili\.com\/video\/BV[a-zA-Z\d]{10}\/\?t=30$/);
        expect(validBookmark(track, { video: item.id, seconds: item.seconds, watched: true })).toBe(true);
      }
      expect(progress.watched).toBe(0);
    }
  });
});
