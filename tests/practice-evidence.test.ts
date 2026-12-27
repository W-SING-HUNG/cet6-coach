import { describe, expect, it, vi } from "vitest";
import { TRANSLATION_PROMPTS, VOCABULARY_SETS, WRITING_PROMPTS } from "@/content/practice-library";
import { createTestDb } from "@/db/client";
import { createSqliteRepositories } from "@/repositories/sqlite";
import { completeOnboarding, DEFAULT_ONBOARDING } from "@/services/onboarding";
import { getContentView } from "@/app/practice/[taskId]/content-view";
import { getTaskDetail, submitTask } from "@/services/practice";
import { reviewItemView } from "@/services/review-deck";
import { getVocabularyRecap } from "@/services/vocabulary-recap";
import { getTodayView } from "@/services/plan";

const writing = WRITING_PROMPTS[0];
const translation = TRANSLATION_PROMPTS[0];
const words = VOCABULARY_SETS[0];

function setup(db: ReturnType<typeof createTestDb>) {
  const repos = createSqliteRepositories(db);
  const state = completeOnboarding(repos, { ...DEFAULT_ONBOARDING, examCountdownPaused: true });
  if (!state.ok) throw Error(state.error);
  const owner = state.profile.id;
  const items = [
    { kind: "writing_drill", skill: "writing", content: writing },
    { kind: "translation_drill", skill: "translation", content: translation },
    { kind: "vocabulary_recall", skill: "reading", content: words },
  ] as const;
  const { tasks } = repos.plan.savePlan(owner, {
    date: "2027-01-19", plannedForMinutes: 39, availableMinutes: 60, generatedBy: "deterministic_planner",
    notes: [], warnings: [], tasks: items.map(({ kind, skill, content }, order) => ({
      kind, skill, title: content.title, estimatedMinutes: content.estimatedMinutes,
      priority: "core", rationale: "个人练习", order, status: "pending",
      contentRef: { contentType: content.type, contentId: content.id },
    })),
  });
  return { repos, owner, essay: tasks[0].id, translate: tasks[1].id, vocab: tasks[2].id };
}

describe("本地写译只提供可核实的对照", () => {
  it("写作花去当天全部时间时，移走未开始的任务并保留原始用时", async () => {
    using db = createTestDb();
    const { repos, owner, essay } = setup(db);
    const submission = { taskId: essay, writing: "It takes time to develop a clear argument." };
    expect((await submitTask(repos, owner, { ...submission, elapsedMinutes: 0 })).ok).toBe(false);
    expect((await submitTask(repos, owner, { ...submission, elapsedMinutes: 60 })).ok).toBe(true);
    const view = getTodayView(repos, owner, "2027-01-19");
    expect(view.nextTask).toBeNull();
    expect(view.completedMinutes).toBe(60);
    expect(view.plannedMinutes).toBe(60);
    expect(repos.records.getSkillEvidence(owner)).toEqual({});
  });

  it("作文堆满字数和连接词也不能得到能力分、对错证据或弱项", async () => {
    using db = createTestDb();
    const { repos, owner, essay } = setup(db);
    const profileWrite = vi.spyOn(repos.skillProfile, "save");
    const result = await submitTask(repos, owner, { taskId: essay, writing: "In conclusion therefore ".repeat(50) });
    if (!result.ok) throw Error(result.error);
    expect(result.feedback).toMatchObject({
      selfCheck: { kind: "writing", words: 150, points: writing.rubricPoints },
      details: [], reviewItemsCreated: 0, errorTags: [], newWeaknesses: [], score: 0, totalCount: 0,
    });
    expect(result.feedback.summary).not.toMatch(/分|正确率/);
    expect(repos.records.getSessionForTask(owner, essay)).toMatchObject({ totalCount: 0, score: 0 });
    expect(repos.records.listRecentAttempts(owner, 10)).toEqual([]);
    expect(repos.records.getSkillEvidence(owner)).toEqual({});
    expect(repos.review.listAll(owner)).toEqual([]);
    expect(profileWrite).not.toHaveBeenCalled();
    expect(repos.plan.getTask(essay)?.status).toBe("completed");
  });

  it("计词统一处理英文缩写、连字符和中英混排，只说明与题目要求还差多少", async () => {
    using db = createTestDb();
    const { repos, owner, essay } = setup(db);
    const result = await submitTask(repos, owner, { taskId: essay, writing: "你好   I’m sorry,don't skip well-known facts. !!!" });
    if (!result.ok) throw Error(result.error);
    expect(result.feedback).toMatchObject({ selfCheck: { words: 6 } });
    expect(result.feedback.summary).toContain(String(writing.minWords - 6));
  });

  it.each(["参考译文原句", "替换表达", "仅复制关键词"])("%s 留下时长和核对建议，但不推断正确率", async (scenario) => {
    using db = createTestDb();
    const { repos, owner, translate } = setup(db);
    const input = scenario === "参考译文原句" ? translation.referenceTranslation
      : scenario === "仅复制关键词" ? translation.keyPoints.join(" ")
      : "Urban sprawl means that travel to work takes longer, leaving commuters exhausted and affecting life at home.";
    const result = await submitTask(repos, owner, { taskId: translate, writing: input, elapsedMinutes: 7 });
    if (!result.ok) throw Error(result.error);
    expect(result.feedback).toMatchObject({
      selfCheck: { kind: "translation", reference: translation.referenceTranslation, points: translation.keyPoints },
      totalCount: 0, details: [], errorTags: [], reviewItemsCreated: 0, newWeaknesses: [],
    });
    expect(result.feedback.summary).not.toMatch(/漏译了|覆盖率|得分/);
    expect(repos.records.getSessionForTask(owner, translate)).toMatchObject({ durationMinutes: 7, totalCount: 0, score: 0 });
    expect(repos.records.listRecentAttempts(owner, 10)).toHaveLength(0);
    expect(repos.review.listAll(owner)).toHaveLength(0);
  });

  it("没有英文作答不能产生完成记录", async () => {
    using db = createTestDb();
    const { repos, owner, essay, translate } = setup(db);
    for (const taskId of [essay, translate]) {
      expect(await submitTask(repos, owner, { taskId, writing: "  未作答！   " })).toMatchObject({ ok: false });
      expect(repos.plan.getTask(taskId)?.status).toBe("pending");
    }
    expect(repos.records.listRecentSessions(owner, 5)).toHaveLength(0);
  });
});

describe("词汇作答证据", () => {
  it("提交前只发送例句和备选词，音标、释义和正确选项标识留在判分端", () => {
    using db = createTestDb();
    const { repos, vocab } = setup(db);
    const detail = getTaskDetail(repos, vocab);
    if (!detail) throw Error("缺少词汇任务");
    const view = getContentView(detail);
    if (view.kind !== "vocabulary") throw Error("缺少词汇题");
    expect(view.entries).toStrictEqual(words.entries.map(({ id, sentence, choices }) => ({
      id, sentence, choices: choices.map(({ id, label }) => ({ id, label })),
    })));
  });

  it("未答的词不计入分母或复习队列，只为实际错题安排复习", async () => {
    using db = createTestDb();
    const { repos, owner, vocab } = setup(db);
    const [first, second, third] = words.entries;
    const answers = [
      { questionId: first.id, choiceId: first.correctChoiceId },
      { questionId: second.id, choiceId: null },
      { questionId: third.id, choiceId: third.choices.find((choice) => choice.id !== third.correctChoiceId)!.id },
    ];
    const result = await submitTask(repos, owner, { taskId: vocab, answers });
    if (!result.ok) throw Error(result.error);
    expect(result.feedback).toMatchObject({
      correctCount: 1, totalCount: 2, score: 0.5, reviewItemsCreated: 1, unanswered: words.entries.length - 2,
    });
    expect(result.feedback.details.map((d) => d.questionId)).toEqual([first.id, third.id]);
    expect(repos.records.listRecentAttempts(owner, 10)).toHaveLength(2);
    expect(repos.review.listAll(owner)).toHaveLength(1);
  });

  it("只给匹配到同一词汇例句的到期复习提供核对信息，读错题不算已复习", async () => {
    using db = createTestDb();
    const { repos, owner, vocab } = setup(db);
    const entry = words.entries[2];
    const choiceId = entry.choices.find(choice => choice.id !== entry.correctChoiceId)!.id;
    const result = await submitTask(repos, owner, { taskId: vocab, answers: [{ questionId: entry.id, choiceId }] });
    if (!result.ok) throw Error(result.error);
    const [item] = repos.review.listAll(owner);
    const explanation = result.feedback.details[0].explanation;
    expect(explanation).toContain(entry.phonetic);
    expect(explanation.split(entry.word)).toHaveLength(2);
    expect(reviewItemView(item)).toEqual({
      id: item.id, prompt: entry.sentence, dueOn: item.dueOn, skill: item.skill,
      check: { word: entry.word, explanation, nextDays: 2 },
    });
    expect(reviewItemView({ ...item, prompt: "Another ______." })).not.toHaveProperty("check");
    expect(reviewItemView({ ...item, contentItemId: "changed" })).not.toHaveProperty("check");
    expect(reviewItemView({ ...item, contentRef: { contentType: "writing_prompt", contentId: writing.id } })).not.toHaveProperty("check");
    expect(repos.review.listAll(owner)).toEqual([item]);
  });

  it("重开部分作答保留原题号和选择，只读本人记录且不重复计分、生成错题", async () => {
    using db = createTestDb();
    const { repos, owner, vocab } = setup(db);
    const [first, second, third] = words.entries;
    const wrong = third.choices.find(choice => choice.id !== third.correctChoiceId)!;
    const answers = [
      { questionId: third.id, choiceId: wrong.id },
      { questionId: second.id, choiceId: null },
      { questionId: first.id, choiceId: first.correctChoiceId },
    ];
    expect(getVocabularyRecap(repos, owner, getTaskDetail(repos, vocab)!)).toBeNull();
    const result = await submitTask(repos, owner, { taskId: vocab, answers, elapsedMinutes: 3 });
    if (!result.ok) throw Error(result.error);
    const detail = getTaskDetail(repos, vocab)!;
    const priorEvidence = repos.records.getSkillEvidence(owner);
    const recap = getVocabularyRecap(repos, owner, detail);
    expect(recap).toMatchObject({
      summary: result.feedback.summary,
      feedback: {
        taskId: vocab, score: 0.5, durationMinutes: 3, totalCount: 2, correctCount: 1,
        unanswered: words.entries.length - 2, reviewItemsCreated: 0,
        details: [
          { questionId: first.id, correct: true, prompt: first.sentence },
          { questionId: third.id, correct: false, explanation: result.feedback.details[1].explanation },
        ],
      },
    });
    expect(recap?.choices).toEqual({ [first.id]: first.correctChoiceId, [third.id]: wrong.id });
    expect(getVocabularyRecap(repos, owner, detail)).toEqual(recap);
    expect(getVocabularyRecap(repos, "other", detail)).toBeNull();
    expect(repos.records.listTaskAttempts("other", vocab)).toEqual([]);
    expect(repos.records.listTaskAttempts(owner, "other")).toEqual([]);
    expect((await submitTask(repos, owner, { taskId: vocab, answers })).ok).toBe(false);
    expect(repos.records.listRecentSessions(owner, 10)).toHaveLength(1);
    const attempts = repos.records.listTaskAttempts(owner, vocab);
    expect(attempts).toHaveLength(2);
    expect(attempts.every(attempt => attempt.answerText === null)).toBe(true);
    expect(repos.review.listAll(owner)).toHaveLength(1);
    expect(repos.records.getSkillEvidence(owner)).toEqual(priorEvidence);
  });

  it("摘要可独立回看，题目更新、老版本缺少选项或作答证据不完整时不推算原选项", async () => {
    using db = createTestDb();
    const { repos, owner, vocab } = setup(db);
    const first = words.entries[0];
    const answers = [{ questionId: first.id, choiceId: first.correctChoiceId }];
    const result = await submitTask(repos, owner, { taskId: vocab, answers });
    if (!result.ok) throw Error(result.error);
    const detail = getTaskDetail(repos, vocab)!;
    const summary = { summary: result.feedback.summary, feedback: null, choices: {} };
    const read = () => getVocabularyRecap(repos, owner, detail);
    expect(read()?.feedback?.details).toHaveLength(1);
    for (const content of [null,
      { ...words, entries: [...words.entries].reverse() },
      { ...words, entries: [{ ...first, sentence: "Updated ____." }, ...words.entries.slice(1)] },
      { ...words, entries: [{ ...first, choices: [...first.choices].reverse() }, ...words.entries.slice(1)] },
    ]) {
      expect(getVocabularyRecap(repos, owner, { ...detail, content })).toEqual(summary);
    }
    const [attempt] = repos.records.listTaskAttempts(owner, vocab);
    const query = vi.spyOn(repos.records, "listTaskAttempts");
    for (const records of [[], [attempt, attempt], [{ ...attempt, createdAt: "2020-01-01T00:00:00Z" }],
      [{ ...attempt, contentItemId: words.id, choiceId: null }], [{ ...attempt, choiceId: "invalid" }],
      [{ ...attempt, choiceId: first.choices.find(choice => choice.id !== first.correctChoiceId)!.id }],
    ]) {
      query.mockReturnValueOnce(records);
      expect(read()).toEqual(summary);
    }
    query.mockRestore();
    expect(read()?.feedback?.details).toHaveLength(1);
  });

  it("没有有效答案、重复题号或题目已变化时不能保存", async () => {
    using db = createTestDb();
    const { repos, owner, vocab } = setup(db);
    const first = words.entries[0];
    const choice = { questionId: first.id, choiceId: first.correctChoiceId };
    for (const answers of [[], [{ ...choice, choiceId: null }], [choice, choice], [{ ...choice, questionId: "other" }], [{ ...choice, choiceId: "missing" }]]) {
      expect(await submitTask(repos, owner, { taskId: vocab, answers })).toMatchObject({ ok: false });
      expect(repos.plan.getTask(vocab)?.status).toBe("pending");
    }
  });
});
