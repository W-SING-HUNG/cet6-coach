import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it, expect } from "vitest";
import { coachCatalog, coachLessons } from "@/content/coach";
import { createTestDb, openDatabase, resetDb } from "@/db/client";
import { SCHEMA_SQL, SCHEMA_VERSION } from "@/db/schema";
import { exercise, readingMethods, TRACK_LABELS } from "@/domain/coach";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { answerCoach, coachHome, getCoachLesson } from "@/services/coach";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";

const today = "2027-01-18";
const id = "reading-scope";
const lesson = coachCatalog.get(id)!;
function setup(db: DatabaseSync) {
  const repos = createSqliteRepositories(db);
  const result = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!result.ok) throw new Error(result.error);
  const owner = result.profile.id;
  const view = (date = today) => getCoachLesson(repos, owner, id, date)!;
  const home = (date = today) => coachHome(repos, owner, date, null);
  function submit(date: string, choice?: number) {
    const { answered } = view(date);
    const value = answerCoach(repos, owner, date, {
      id, date, answered, choice: choice ?? exercise(lesson, answered).correct,
    });
    if (!value.ok) throw new Error(value.error);
    return value.view;
  }
  return { repos, owner, home, view, submit };
}

describe("短课内容与计分", () => {
  it("30 节原创课每课六题，每个选项都有反馈，原句线索能精准定位，轮换旧题时答案仍对应", () => {
    expect(coachCatalog.size).toBe(30);
    expect(coachLessons).toHaveLength(coachCatalog.size);
    expect(new Set(coachLessons.map((row) => row.track))).toEqual(new Set(Object.keys(TRACK_LABELS)));
    for (const item of Object.values(readingMethods)) expect(coachCatalog.has(item.id)).toBe(true);
    const stems = new Set<string>();
    for (const entry of coachLessons) {
      expect(entry.questions).toHaveLength(6);
      expect(entry.title && entry.tip && entry.example && entry.walkthrough).toBeTruthy();
      entry.questions.forEach((q, index) => {
        expect(stems.has(q.stem)).toBe(false);
        stems.add(q.stem);
        expect(q.cue.length).toBeGreaterThan(0);
        expect(q.stem).toContain(q.cue);
        expect(new Set(q.options).size).toBe(3);
        expect(new Set(q.feedback).size).toBe(3);
        expect(q.feedback.every((line) => line.trim().length > 5)).toBe(true);
        const correct = new Set<number>();
        for (const pos of [index, index + 6, index + 12]) {
          const variant = exercise(entry, pos);
          correct.add(variant.correct);
          expect(variant.options[variant.correct]).toBe(q.options[q.correct]);
          expect(variant.options.map((option) => q.feedback[q.options.indexOf(option)])).toEqual(variant.feedback);
        }
        expect(correct.size).toBe(3);
      });
    }
    expect(stems.size).toBe(180);
  });

  it("新题隐藏答案与线索，反馈只对应上一题，已完成首轮不能当天重试刷分", () => {
    using db = createTestDb();
    const { view, submit, repos, owner, home } = setup(db);
    const before = view();
    expect(before.review).toBeNull();
    expect(Object.keys(before.question!).sort()).toEqual(["options", "prompt", "stem"]);
    expect(submit(today, 0)).toMatchObject({ answered: 1, hits: 0, phase: "open", review: { chosen: 0, correct: 1 } });
    expect(view().review?.feedback[0]).toBe(lesson.questions[0].feedback[0]);
    expect(home().pick?.id).toBe(id);
    expect(submit(today)).toMatchObject({
      phase: "waiting", hits: 1, streak: 0, question: null, dueOn: "2027-01-19",
    });
    expect(answerCoach(repos, owner, today, { id, date: today, answered: 2, choice: 0 }).ok).toBe(false);
    expect(home()).toMatchObject({ correct: 1, answered: 2, passed: 0, dueCount: 0 });
    expect(repos.records.listRecentSessions(owner, 20)).toEqual([]);
    expect(repos.studyCycles.listMocks(owner)).toEqual([]);
    expect(repos.skillProfile.get(owner)).toBeNull();
    expect(repos.plan.getPlan(owner, today)).toBeNull();
  });

  it("复练可逾期，间隔从实际完成日开始，两轮都全对才通过。首次全对不证明学会", () => {
    using db = createTestDb();
    const { submit, view, home, repos, owner } = setup(db);
    submit(today);
    expect(submit(today)).toMatchObject({ hits: 2, streak: 0, dueOn: "2027-01-19" });
    expect(view("2027-01-19")).toMatchObject({ phase: "due", review: null, round: 2 });
    expect(home("2027-01-22").pick).toMatchObject({ id, phase: "due" });
    const partial = submit("2027-01-22");
    expect(partial).toMatchObject({ phase: "open", hits: null, review: null, firstReview: null });
    expect(view("2027-01-22")).toEqual(partial);
    expect(home("2027-01-22")).toMatchObject({ answered: 2, correct: 2 });
    const round = submit("2027-01-22");
    expect(round).toMatchObject({ hits: 2, streak: 1, dueOn: "2027-01-25",
      firstReview: { stem: lesson.questions[2].stem, chosen: exercise(lesson, 2).correct },
      review: { stem: lesson.questions[3].stem, chosen: exercise(lesson, 3).correct } });
    expect(view("2027-01-22")).toEqual(round);
    expect(view("2027-01-24").phase).toBe("waiting");
    submit("2027-01-25");
    expect(submit("2027-01-25")).toMatchObject({ hits: 2, phase: "passed", streak: 2, dueOn: null });
    expect(home("2027-02-04")).toMatchObject({ correct: 6, answered: 6, passed: 1, dueCount: 0 });
    expect(answerCoach(repos, owner, "2027-02-04", { id, date: "2027-02-04", answered: 6, choice: 0 }).ok).toBe(false);
    expect(repos.coach.list(owner)).toHaveLength(1);
  });

  it("复练跳过会中断连胜，跨日答完再算间隔，第七题开始旧题换序", () => {
    using db = createTestDb();
    const { submit, view } = setup(db);
    for (const date of [today, "2027-01-19"]) { submit(date); submit(date); }
    expect(submit("2027-01-22", 3)).toMatchObject({ phase: "open", streak: 1, hits: null, review: null, firstReview: null });
    expect(submit("2027-01-23")).toMatchObject({ hits: 1, dueOn: "2027-01-24", streak: 0, firstReview: { chosen: 3 } });
    const next = view("2027-01-24");
    expect(next.recycled).toBe(true);
    expect(next.question!.options).not.toEqual(lesson.questions[0].options);
    expect(submit("2027-01-24")).toMatchObject({ hits: null, review: null });
    expect(submit("2027-01-24")).toMatchObject({ streak: 1, hits: 2, firstReview: { chosen: 0, correct: 0 } });
  });

  it("错人、跨日、伪造答案、过期标签页和重复提交不改变进度，写入可回滚", () => {
    using db = createTestDb();
    const { submit, view, repos, owner } = setup(db);
    const input = { id, date: today, answered: 0, choice: 1 };
    for (const patch of [
      { choice: 99 }, { choice: -1 }, { choice: "1" }, { id: "other" }, { date: "2027-01-17" },
      { answered: 1 }, { correct: true }, { choice: 0.1 },
    ]) expect(answerCoach(repos, owner, today, { ...input, ...patch }).ok).toBe(false);
    expect(answerCoach(repos, "other", today, input).ok).toBe(false);
    expect(getCoachLesson(repos, "other", id, today)).toBeNull();
    expect(() => repos.transaction(() => { submit(today); throw new Error("回滚"); })).toThrow("回滚");
    expect(view().answered).toBe(0);
    submit(today);
    expect(answerCoach(repos, owner, today, input).ok).toBe(false);
    expect(answerCoach(repos, owner, "2027-01-19", { ...input, answered: 1 }).ok).toBe(false);
    expect(view().answered).toBe(1);
    expect(repos.coach.advance(owner, repos.coach.get(owner, id)!)).toBe(false);
  });

  it("自测只采用当天及更早记录，已开始和到期复练优先于开新课", () => {
    using db = createTestDb();
    const { submit, home, repos, owner } = setup(db);
    const cycle = repos.studyCycles.create(owner, { startOn: today, endOn: "2027-02-28", intensiveMinutes: 150 });
    repos.studyCycles.saveMock(owner, {
      cycleId: cycle.id, paper: "A", date: "2027-01-20", fresh: true, strict: true,
      elapsedMinutes: 130, reading: 27, listening: 12, writingPassed: true, translationPassed: true,
    });
    expect(home().pick?.track).toBe("grammar");
    expect(home("2027-01-20").pick?.track).toBe("listening");
    submit("2027-01-20");
    expect(home("2027-01-20").pick?.phase).toBe("open");
    submit("2027-01-20");
    expect(home("2027-01-21").pick).toMatchObject({ id, phase: "due" });
  });

  it("旧库升级、重启后从第一题反馈继续，清空学习者时同步删除进度", () => {
    const dir = mkdtempSync(join(tmpdir(), "coach-lesson-"));
    const file = join(dir, "test.db");
    try {
      let owner: string;
      {
        using db = new DatabaseSync(file);
        const start = SCHEMA_SQL.indexOf("CREATE TABLE IF NOT EXISTS coach_progress");
        expect(start).toBeGreaterThan(0);
        db.exec(SCHEMA_SQL.slice(0, start));
        db.exec("INSERT INTO schema_meta VALUES ('schema_version', '14')");
        owner = setup(db).owner;
      }
      {
        using db = openDatabase(file);
        const repos = createSqliteRepositories(db);
        expect(repos.learner.getProfile()?.id).toBe(owner);
        expect(db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get())
          .toEqual({ value: String(SCHEMA_VERSION) });
        expect(answerCoach(repos, owner, today, { id, date: today, answered: 0, choice: 1 }).ok).toBe(true);
      }
      using db = openDatabase(file);
      const repos = createSqliteRepositories(db);
      expect(getCoachLesson(repos, owner, id, today)).toMatchObject({ phase: "open", answered: 1, review: { chosen: 1 } });
      resetDb(db);
      expect(repos.coach.list(owner)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
