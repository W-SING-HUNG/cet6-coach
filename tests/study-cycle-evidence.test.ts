import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/client";
import { gradeResponse, type TrainableReadingSection } from "@/domain/expert-training";
import { buildStudyCycleCalendar } from "@/domain/study-cycle";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { startReadingRun, submitReadingRun } from "@/services/expert-training";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { runImport } from "@/services/paper-import";
import { getPaperDetail } from "@/services/papers";
import { getStudyCycleEvidence } from "@/services/study-cycle-evidence";
import { buildFixturePackage, writeFixturePackage } from "../scripts/paper-fixture";

let contentRoot: string;
const first = "fixture-cet6-2024-12-set1";
const second = "fixture-cet6-2024-12-set2";
const { phases } = buildStudyCycleCalendar({
  startOn: "2027-01-04", endOn: "2027-01-31", today: "2027-01-04", preferences: DEFAULT_ONBOARDING,
});

beforeEach(() => {
  contentRoot = mkdtempSync(join(tmpdir(), "cet6-cycle-evidence-"));
  vi.stubEnv("CET6_CONTENT_ROOT", contentRoot);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(contentRoot, { recursive: true, force: true });
});

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  const user = completeOnboarding(repos, DEFAULT_ONBOARDING);
  if (!user.ok) throw new Error(user.error);
  const profileId = user.profile.id;
  writeFixturePackage(contentRoot, "one", buildFixturePackage({ id: first }));
  writeFixturePackage(contentRoot, "two", buildFixturePackage({ id: second, variant: "set2" }));
  expect(runImport(repos).written).toBe(2);

  function submit(date: string, paperId: string, type: TrainableReadingSection, skipLast = false, seconds?: number) {
    vi.setSystemTime(new Date(`${date}T12:00:00`));
    const section = getPaperDetail(repos, paperId)?.content?.sections.find((item) => item.type === type);
    if (!section) throw new Error("测试夹具缺少阅读大题");
    const start = startReadingRun(repos, profileId, paperId, section.id);
    if (!start.ok) throw new Error(start.error);
    const responses = section.groups.flatMap((group) => group.questions.map((question) => ({
      questionId: question.id,
      value: gradeResponse(question, null).correctAnswerValue,
    })));
    if (skipLast) responses.pop();
    expect(submitReadingRun(repos, profileId, { runId: start.run.id, responses, elapsedSeconds: seconds }).ok).toBe(true);
  }
  return { repos, profileId, submit };
}

describe("阶段验收只比较同题型的完整首次作答", () => {
  it("跨卷匹配摸底与复测，按本地交卷日汇总训练时间，同一天只计一次", () => {
    using db = createTestDb();
    const { repos, profileId, submit } = setup(db);
    submit("2027-01-04", first, "reading.careful_reading", false, 300);
    submit("2027-01-04", first, "reading.matching", false, 120);
    const at = new Date("2027-01-04T13:00:00").toISOString();
    repos.records.saveSession({
      profileId, taskId: null, kind: "writing_drill", skill: "writing", startedAt: at, finishedAt: at,
      durationMinutes: 10, correctCount: 0, totalCount: 0, score: 0, feedbackSummary: "",
    });
    submit("2027-01-25", second, "reading.banked_cloze");
    submit("2027-01-31", second, "reading.matching", false, 90);
    const before = getStudyCycleEvidence(repos, profileId, phases, "2027-01-30");
    expect(before.comparable).toBe(false);
    expect(before.checkpoint?.durationSeconds).toBeNull();
    const evidence = getStudyCycleEvidence(repos, profileId, phases, "2027-02-01");
    expect(evidence.phases[0]).toMatchObject({ recordedMinutes: 17, activeDays: 1, firstSections: 2 });
    expect(evidence.baseline).toMatchObject({
      sectionType: "reading.matching", correct: 10, total: 10, paperId: first,
      sourceKind: "test_fixture", label: expect.stringContaining("测试夹具"), durationSeconds: 120,
    });
    expect(evidence.checkpoint).toMatchObject({ sectionType: "reading.matching", paperId: second, durationSeconds: 90 });
    expect(evidence.comparable).toBe(true);
    expect(getStudyCycleEvidence(repos, "other", phases, "2027-02-01").baseline).toBeNull();
  });

  it("漏答、再练、跨版本重做都保留活动量，不能当成新的首次成绩", () => {
    using db = createTestDb();
    const { repos, profileId, submit } = setup(db);
    submit("2027-01-03", first, "reading.careful_reading");
    submit("2027-01-04", first, "reading.careful_reading", false, 300);
    submit("2027-01-10", second, "reading.matching", true);
    submit("2027-01-25", second, "reading.matching");
    writeFixturePackage(contentRoot, "one", buildFixturePackage({
      id: first, contentVersion: 2, carefulReadingPassage: "Revised test fixture.",
    }));
    expect(runImport(repos).written).toBe(1);
    submit("2027-01-26", first, "reading.careful_reading");
    expect(repos.expert.listSubmittedReadingSections(profileId)).toHaveLength(2);
    expect(repos.expert.listSubmittedReadingSections("other")).toEqual([]);
    submit("2027-02-01", second, "reading.careful_reading");
    const evidence = getStudyCycleEvidence(repos, profileId, phases, "2027-02-15");
    expect(evidence).toMatchObject({ baseline: null, checkpoint: null, comparable: false });
    expect(evidence.phases[0]).toMatchObject({ activeDays: 2, firstSections: 0, recordedMinutes: 5 });
    expect(evidence.phases[3]).toMatchObject({ activeDays: 2, firstSections: 0, recordedMinutes: 0 });
    expect(getStudyCycleEvidence(repos, profileId, phases, "2027-01-03").phases.every((phase) =>
      phase.activeDays === 0 && phase.recordedMinutes === 0)).toBe(true);
  });

  it("复做任务完成只计活动日和任务数，未计时不能用计划时长代替", () => {
    using db = createTestDb();
    const { repos, profileId } = setup(db);
    const plan = repos.plan.savePlan(profileId, {
      date: "2027-01-12",
      plannedForMinutes: 5,
      availableMinutes: 25,
      generatedBy: "deterministic_planner",
      notes: [], warnings: [],
      tasks: [{
        kind: "review", skill: "reading", priority: "core", status: "pending",
        estimatedMinutes: 5, title: "阅读复做", rationale: "", order: 0,
        contentRef: { contentType: "reading_retest", contentId: JSON.stringify(["test-item"]) },
      }],
    });
    expect(repos.plan.completeTask(plan.tasks[0].id, new Date("2027-01-12T12:00:00").toISOString())).toBe(true);
    const evidence = getStudyCycleEvidence(repos, profileId, phases, "2027-01-12");
    expect(evidence.phases[1]).toMatchObject({
      activeDays: 1, completedTasks: 1, firstSections: 0, recordedMinutes: 0,
    });
  });

  it("同一份卷升版后更改大题标识，仍保留其已练过的事实", () => {
    using db = createTestDb();
    const { repos, profileId, submit } = setup(db);
    submit("2027-01-03", first, "reading.careful_reading");
    const revision = buildFixturePackage({ id: first, contentVersion: 2 });
    const sections = revision.manifest.sections as Array<{ type: string; id: string }>;
    sections.find((item) => item.type === "reading.careful_reading")!.id = "careful-revised";
    writeFixturePackage(contentRoot, "one", revision);
    expect(runImport(repos).written).toBe(1);
    submit("2027-01-04", first, "reading.careful_reading");
    const evidence = getStudyCycleEvidence(repos, profileId, phases, "2027-01-04");
    expect(evidence.baseline).toBeNull();
    expect(evidence.phases[0]).toMatchObject({ firstSections: 0, activeDays: 1 });
  });
});
