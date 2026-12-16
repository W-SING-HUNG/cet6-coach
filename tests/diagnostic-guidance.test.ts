import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import * as sqlite from "@/repositories/sqlite";
import DiagnosticResultPage from "@/app/diagnostic/result/page";
import { createTestDb } from "@/db/client";
import { asDiagnosticEvidence, deriveRecommendations, deriveWeaknesses } from "@/domain/scoring";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { getDiagnosticItems, getDiagnosticOutcome, startDiagnostic, submitDiagnostic } from "@/services/diagnostic";

function fixture(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  const onboarded = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!onboarded.ok) throw Error(onboarded.error);
  const profileId = onboarded.profile.id;
  const sessionId = startDiagnostic(repos, profileId).id;
  const answers = getDiagnosticItems().filter((item) => item.type !== "pending_media").map((item) => ({
    itemId: item.id, dimension: item.dimension, skipped: false,
    choiceId: item.type === "mcq" ? item.correctChoiceId! : null,
    text: item.type === "short_text" ? "I enjoy sharing tea with friends." : null,
  }));
  const save = () => {
    expect(submitDiagnostic(repos, { sessionId, answers }).ok).toBe(true);
    return getDiagnosticOutcome(repos, profileId)!;
  };
  return { answers, save, repos, sessionId };
}

describe("初诊结论必须有可核对的依据", () => {
  it("所有可做题均已作答时，音频缺失不算用户漏答", () => {
    using db = createTestDb();
    const { save, repos, sessionId } = fixture(db);
    const result = save();
    expect(result.partial).toBe(false);
    expect(repos.diagnostic.getSession(sessionId)?.partial).toBe(false);
    expect(result.dimensionResults.find((row) => row.dimension === "listening"))
      .toMatchObject({ status: "unassessed", skippedItems: 0 });
  });

  it.each([true, false])("写译保留原文，是否堆砌评分词均不能决定能力或加练（堆砌 %s）", (stuff) => {
    using db = createTestDb();
    const { save, answers } = fixture(db);
    if (stuff) for (const answer of answers) {
      if (answer.text) answer.text = getDiagnosticItems().find((item) => item.id === answer.itemId)!.rubricPoints!.join(" ");
    }
    const outcome = save();
    for (const skill of ["writing", "translation"] as const) {
      expect(outcome.skills[skill]).toMatchObject({ status: "insufficient_evidence", mastery: "unknown", evidenceCount: 0 });
      expect(outcome.profile.skills[skill]).toMatchObject({ status: "insufficient_evidence", mastery: "unknown", evidenceCount: 0 });
      expect(outcome.weaknesses.some((item) => item.dimension === skill)).toBe(false);
      expect(outcome.recommendations.find((row) => row.skill === skill)?.priority).toBe("recommended");
      const task = outcome.dimensionResults.find((result) => result.dimension === skill)!;
      const safe = asDiagnosticEvidence(task);
      expect(asDiagnosticEvidence(safe)).toEqual(safe);
      expect(safe.evidence.every((item) => item.correct === null)).toBe(true);
      expect(outcome.review.find((row) => row.dimension === skill)?.response)
        .toBe(answers.find((item) => item.dimension === skill)?.text);
    }
  });

  it("用词汇全错、阅读对一题复现估计值与真实答对数的差别", () => {
    using db = createTestDb();
    const { save, answers } = fixture(db);
    let first = true;
    for (const entry of answers) {
      if (!entry.choiceId) continue;
      if (entry.dimension === "reading" && first) { first = false; continue; }
      const item = getDiagnosticItems().find((item) => item.id === entry.itemId)!;
      entry.choiceId = item.choices!.find((choice) => choice.id !== item.correctChoiceId)!.id;
    }
    const result = save();
    const reading = result.dimensionResults.find((item) => item.dimension === "reading")!;
    expect(reading.rawScore).toBe(25);
    expect(reading.adjustedScore).not.toBe(25);
    const text = result.weaknesses.find((row) => row.dimension === "reading")!.detail;
    expect(text).toContain("答对 1/4");
    expect(text).not.toContain(reading.adjustedScore + "%");
    expect(result.weaknesses.map((row) => row.detail).join(" ")).not.toContain("收益最高");
    const questions = result.review.filter((item) => item.dimension === "reading");
    expect(questions.filter((item) => item.correct === false)).toHaveLength(3);
    expect(questions.every((item) => item.explanation && item.expected && item.response)).toBe(true);
  });

  it("没有有效选项或提交空文本按漏答处理，不能当成错题", () => {
    using db = createTestDb();
    const { save, answers } = fixture(db);
    const reading = answers.filter((item) => item.dimension === "reading");
    reading[0].choiceId = null;
    reading[1].choiceId = "invalid";
    answers.find((item) => item.dimension === "writing")!.text = "   ";
    const outcome = save();
    expect(outcome.partial).toBe(true);
    expect(outcome.dimensionResults.find((item) => item.dimension === "reading"))
      .toMatchObject({ gradedItems: 2, skippedItems: 2, rawScore: 100 });
    expect(outcome.review.some((item) => item.dimension === "writing")).toBe(false);
  });

  it("有三道有效作答时，不得重复扣减跳过的题量", () => {
    using db = createTestDb();
    const { save, answers } = fixture(db);
    const entries = answers.filter((row) => row.dimension === "reading");
    entries[0].skipped = true;
    for (const entry of entries.slice(1)) {
      const item = getDiagnosticItems().find((item) => item.id === entry.itemId)!;
      entry.choiceId = item.choices!.find((choice) => choice.id !== item.correctChoiceId)!.id;
    }
    const result = save();
    expect(result.abilityEvidence.find((row) => row.dimension === "reading"))
      .toMatchObject({ gradedItems: 3, skippedItems: 1, confidence: "medium" });
    expect(result.weaknesses.find((row) => row.dimension === "reading")?.detail).toContain("答对 0/3");
  });

  it("仅两题即便全错也不自动加练，原始写译任务也不能凭字面匹配推断薄弱", () => {
    using db = createTestDb();
    const { save, answers } = fixture(db);
    const entries = answers.filter((row) => row.dimension === "reading");
    for (const [i, entry] of entries.entries()) {
      const item = getDiagnosticItems().find((item) => item.id === entry.itemId)!;
      entry.skipped = i > 1;
      entry.choiceId = item.choices!.find((choice) => choice.id !== item.correctChoiceId)!.id;
    }
    const result = save();
    expect(deriveWeaknesses(result.dimensionResults)).toEqual([]);
    expect(result.weaknesses).toEqual([]);
    expect(result.recommendations.every((item) => item.priority === "recommended")).toBe(true);
  });

  it("已保存诊断重新打开后，结果页能核对客观题和写译原文，缺音频不提示漏答", async () => {
    using db = createTestDb();
    const { save, repos } = fixture(db);
    const result = save();
    using mock = vi.spyOn(sqlite, "getRepositories").mockReturnValue(repos);
    const html = renderToStaticMarkup(await DiagnosticResultPage());
    expect(mock).toHaveBeenCalled();
    expect(html).not.toContain("这是一次部分完成的诊断");
    expect(html).toContain("尚未有效评估");
    expect(html).toContain("答对 4/4 题");
    expect(html).toContain("核对作答和解析");
    expect(html.match(/待人工复核/g)).toHaveLength(2);
    const writing = result.review.find((row) => row.dimension === "writing")!;
    expect(html).toContain(writing.response);
    expect(html).not.toContain("收益最高");
    expect(html).not.toContain("写作表现约");
    expect(html).not.toContain("翻译表现约");
  });

  it("阅读只对两题时词汇不能掩盖原始差距，证据不足也不得加权", () => {
    using db = createTestDb();
    const { save, answers } = fixture(db);
    for (const entry of answers.filter((item) => item.dimension === "reading").slice(2)) {
      const item = getDiagnosticItems().find((item) => item.id === entry.itemId)!;
      entry.choiceId = item.choices!.find((choice) => choice.id !== item.correctChoiceId)!.id;
    }
    const outcome = save();
    const reading = outcome.dimensionResults.find((item) => item.dimension === "reading")!;
    expect(reading.rawScore).toBe(50);
    expect(reading.adjustedScore).toBeGreaterThanOrEqual(60);
    expect(deriveWeaknesses([reading])[0].detail).toContain("答对 2/4");
    expect(deriveRecommendations([reading]).find((row) => row.skill === "reading")?.priority).toBe("core");
    const insufficient = { ...reading, status: "insufficient_evidence" as const, adjustedScore: 10 };
    expect(deriveRecommendations([insufficient]).find((row) => row.skill === "reading")?.priority).toBe("recommended");
  });
});
