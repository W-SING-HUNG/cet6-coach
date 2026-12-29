import { addDays, todayISO } from "@/lib/date";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import * as sqlite from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { startDiagnostic, submitDiagnostic } from "@/services/diagnostic";
import { applyPracticeEvidence, recordPracticeWeaknesses } from "@/services/profile";
import { DIAGNOSTIC_ITEMS } from "@/content/diagnostic-bank";
import ProgressPage from "@/app/progress/page";

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = sqlite.createSqliteRepositories(db);
  const result = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!result.ok) throw new Error(result.error);
  const profileId = result.profile.id;
  const session = startDiagnostic(repos, profileId);
  const answers = DIAGNOSTIC_ITEMS.filter((item) => item.type === "mcq").map((item) => ({
    itemId: item.id, dimension: item.dimension, choiceId: item.correctChoiceId!, text: null, skipped: false,
  }));
  expect(submitDiagnostic(repos, { sessionId: session.id, answers }).ok).toBe(true);
  return { repos, profileId };
}

function legacy(db: ReturnType<typeof createTestDb>) {
  const { repos, profileId } = setup(db);
  const baseline = repos.skillProfile.get(profileId)!;
  const skills = { ...baseline.skills };
  const dimensions = baseline.dimensions;
  const oldLabel = "旧版字面匹配判定的弱项";
  const manual = {
    id: "my-note", label: "我的复核笔记", dimension: "writing" as const, affectedSkills: ["writing"],
    detail: "老师说要核对例子", severity: 1, source: "manual",
  };
  for (const skill of ["writing", "translation"] as const) {
    Object.assign(skills[skill], { score: 29, status: "assessed", evidenceCount: 12, confidence: "high", mastery: "weak" });
    Object.assign(dimensions.find((item) => item.dimension === skill)!, {
      rawScore: 29, adjustedScore: 29, status: "assessed", gradedItems: 5, confidence: "high", mastery: "weak",
    });
  }
  const weaknesses = [manual, { ...manual, id: "practice:writing.rubric_missing", label: oldLabel, source: "practice" }];
  const recommendations = [{ skill: "writing", dimension: "writing", weight: 1, reason: oldLabel, priority: "core" }];
  db.prepare("UPDATE skill_profile SET skills=?, dimensions=?, weaknesses=?, recommendations=? WHERE profile_id=?")
    .run(...[skills, dimensions, weaknesses, recommendations].map((item) => JSON.stringify(item)), profileId);
  return { repos, profileId, oldLabel, manual, reading: skills.reading };
}

afterEach(() => vi.restoreAllMocks());

describe("练习记录和能力证据分开处理", () => {
  it("旧版写译匹配率不能用于新计划，人工备注和客观题照常保留，读取不改原始记录", () => {
    using db = createTestDb();
    const { repos, profileId, oldLabel, manual, reading } = legacy(db);
    const before = db.prepare("SELECT total_changes() AS n").get();
    const profile = repos.skillProfile.get(profileId)!;
    for (const skill of ["writing", "translation"] as const) {
      expect(profile.skills[skill]).toMatchObject({ status: "insufficient_evidence", mastery: "unknown", evidenceCount: 0 });
      expect(profile.dimensions.find((r) => r.dimension === skill)?.status).toBe("insufficient_evidence");
      const allocation = profile.recommendations.find((rec) => rec.skill === skill)!;
      expect(allocation.weight).toBeLessThanOrEqual(0.15);
      expect(allocation.reason).not.toContain(oldLabel);
    }
    expect(profile.skills.reading).toEqual(reading);
    expect(profile.weaknesses).toContainEqual(manual);
    expect(profile.weaknesses.some((w) => w.label === oldLabel)).toBe(false);
    expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
  });

  it("旧写译的题数、复习打卡和自备练习均不进入正确率，保留学习用时", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const now = new Date(2026, 11, 20, 15).toISOString();
    for (const kind of ["writing_drill", "translation_drill", "guided_drill", "review", "vocabulary_recall"] as const) {
      repos.records.saveSession({
        profileId, kind, taskId: null, startedAt: now, finishedAt: now, durationMinutes: 12,
        skill: kind === "writing_drill" ? "writing" : kind === "translation_drill" ? "translation" : "reading",
        totalCount: 3, correctCount: 2, score: 0.67, feedbackSummary: "测试",
      });
    }
    expect(repos.records.getSkillEvidence(profileId)).toEqual({ reading: { correct: 2, total: 3 } });
    expect(repos.records.getActivity(profileId, 1, "2026-12-20")[0]).toMatchObject({ minutes: 60, sessions: 5 });
  });

  it("服务调用也不能让写译百分比改变画像或把关键词漏检记为弱项", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const before = repos.skillProfile.get(profileId);
    const tag = "translation.missing_point";
    repos.records.saveAttempts(["a", "b"].map((contentItemId) => ({
      profileId, taskId: null, contentItemId, answerText: null, choiceId: null,
      correct: false, score: 0, feedback: "", errorTags: [tag], createdAt: new Date().toISOString(),
    })));
    applyPracticeEvidence(repos, profileId, [{ skill: "writing", total: 3, correct: 3 }]);
    expect(recordPracticeWeaknesses(repos, profileId, "translation", [tag])).toEqual([]);
    expect(repos.skillProfile.get(profileId)).toEqual(before);
  });

  it("同一次练习的多个标签不代表反复失误，多次出现只提示核实，不承诺加量", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const tag = "reading.inference";
    const note = {
      profileId, taskId: null, contentItemId: "one", choiceId: "a", answerText: null,
      correct: false, score: 0, feedback: "", errorTags: [tag, tag], createdAt: new Date().toISOString(),
    };
    repos.records.saveAttempts([note]);
    expect(recordPracticeWeaknesses(repos, profileId, "reading", [tag])).toEqual([]);
    repos.records.saveAttempts([{ ...note, contentItemId: "two" }]);
    const added = recordPracticeWeaknesses(repos, profileId, "reading", [tag, tag]);
    expect(added).toHaveLength(1);
    expect(added[0].label).toContain("阅读推断");
    expect(added[0].detail).not.toContain("已相应提高");
  });

  it("进度页不再展示旧写译错因和成绩，分开展示个人备注、写译复核和复习用时", async () => {
    using db = createTestDb();
    const { repos, profileId, oldLabel, manual } = legacy(db);
    vi.spyOn(sqlite, "getRepositories").mockReturnValue(repos);
    const now = new Date().toISOString();
    for (const kind of ["writing_drill", "translation_drill", "review"] as const) {
      repos.records.saveSession({
        profileId, kind, taskId: null, startedAt: now, finishedAt: now, durationMinutes: 12,
        skill: kind === "writing_drill" ? "writing" : kind === "translation_drill" ? "translation" : "reading",
        totalCount: kind === "writing_drill" ? 6 : 0, correctCount: 0, score: 0, feedbackSummary: oldLabel,
      });
    }
    repos.records.saveAttempts([{
      profileId, taskId: null, contentItemId: "one", answerText: null, choiceId: null, correct: false, score: 0,
      feedback: "", errorTags: ["writing.rubric_missing"], createdAt: now,
    }]);
    repos.records.saveAttempts([{
      profileId, taskId: null, contentItemId: "two", answerText: null, choiceId: "a", correct: false, score: 0,
      feedback: "", errorTags: ["vocab.confusable_pair"], createdAt: now,
    }]);
    const html = (await Promise.all(["summary", "records", "analysis"].map(async tab =>
      renderToStaticMarkup(await ProgressPage({ searchParams: Promise.resolve({ tab }) }))))).join("");
    expect(html).toContain("易混词辨析");
    expect(html).toContain("词汇练习");
    expect(html).not.toContain("vocab.confusable_pair");
    expect(html).not.toContain("writing.rubric_missing");
    expect(html).not.toContain(oldLabel);
    expect(html).toContain(manual.label);
    expect(html).toContain("写作练习");
    expect(html).toContain("翻译练习");
    expect(html).toContain("复习记录");
    expect(html).toContain("需另行复核");
    for (const skill of ["writing", "translation"]) {
      expect(html).toContain(`data-testid="progress-insufficient_evidence-${skill}"`);
    }
    // A day-of-month such as <time>29</time> is unrelated to the legacy score.
    const report = html.replace(/<time\b[^>]*>[\s\S]*?<\/time>/g, "");
    expect(report).not.toContain(">29<");
    expect(report.replace(/<[^>]*>/g, "")).not.toMatch(/参考值\s*29\s*\/\s*100/);
    expect(html).not.toContain("0/0");
  });

  it("显示最近两份自报结果，标明待批与不合规卷，旧诊断不得当作当前结论", async () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    vi.spyOn(sqlite, "getRepositories").mockReturnValue(repos);
    const cycle = repos.studyCycles.create(profileId, {
      startOn: addDays(todayISO(), -60), endOn: addDays(todayISO(), -19), intensiveMinutes: 180,
    });
    for (const [index, date] of [36, 28, 23].map(gap => addDays(todayISO(), -gap)).entries()) {
      repos.studyCycles.saveMock(profileId, {
        cycleId: cycle.id, date, paper: "练习样卷" + index, fresh: index !== 1, strict: true, elapsedMinutes: 130,
        listening: 24, reading: 28, writingPassed: false, translationPassed: true,
      });
    }
    const html = (await Promise.all(["summary", "records", "analysis"].map(async tab =>
      renderToStaticMarkup(await ProgressPage({ searchParams: Promise.resolve({ tab }) }))))).join("");
    expect(html).toContain("最近整卷 · 自报");
    expect(html).toContain("练习样卷2");
    expect(html).toContain("练习样卷1");
    expect(html).not.toContain("练习样卷0");
    expect(html).toContain("作文待复核");
    expect(html).toContain("仅供复盘");
    expect(html).toContain("超过 14 天");
    expect(html).toContain("不含自报整卷");
  });
});

it("概览、训练记录和诊断仅加载当前栏目需要的明细", async () => {
  using db = createTestDb();
  const { repos } = setup(db);
  vi.spyOn(sqlite, "getRepositories").mockReturnValue(repos);
  const activity = vi.spyOn(repos.records, "getActivity");
  const history = vi.spyOn(repos.expert, "listCompletedReadingRuns");
  const attempts = vi.spyOn(repos.records, "listRecentAttempts");
  const view = async (tab: string) => renderToStaticMarkup(
    await ProgressPage({ searchParams: Promise.resolve({ tab }) }),
  );

  const records = await view("records");
  expect(records).toContain("还没有训练记录");
  expect(records).toContain("查看今日计划");
  expect(history).toHaveBeenCalledOnce();
  expect(activity).not.toHaveBeenCalled();
  expect(attempts).not.toHaveBeenCalled();

  await view("analysis");
  expect(history).toHaveBeenCalledOnce();
  expect(activity).not.toHaveBeenCalled();
  expect(attempts).toHaveBeenCalledOnce();

  await view("summary");
  expect(history).toHaveBeenCalledOnce();
  expect(activity).toHaveBeenCalledOnce();
  expect(attempts).toHaveBeenCalledOnce();
});
