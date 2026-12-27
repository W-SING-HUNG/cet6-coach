// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskRunner } from "@/app/practice/[taskId]/task-runner";
import { submitTaskAction } from "@/app/actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ submitTaskAction: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const base = {
  id: "practice-1", title: "个人练习", priority: "core" as const, rationale: "巩固", estimatedMinutes: 8, status: "pending",
};
const feedback = {
  taskId: base.id, score: 1, totalCount: 0, correctCount: 0, details: [],
  gradedBy: "local-rubric" as const, disclaimer: "本地规则评分仅用于客观题。",
  durationMinutes: 4, newWeaknesses: [], reviewItemsCreated: 0, errorTags: [], summary: "逐条核对。",
};

it("主观练习显示原稿和对照，即使逐字一致也不展示分数或正确题数", async () => {
  const user = userEvent.setup();
  const source = "欢迎回来。";
  const response = "Welcome back.";
  vi.mocked(submitTaskAction).mockResolvedValueOnce({ ok: true, data: {
    ...feedback,
    selfCheck: { kind: "translation", words: 2, source, reference: response, identical: true, points: ["Welcome"] },
  } });
  render(<TaskRunner task={{ ...base, kind: "translation_drill", skill: "translation" }} content={{
    kind: "translation", title: base.title, estimatedMinutes: 8, sourceText: source,
  }} unavailableReason={null} dueItems={[]} />);
  await user.type(screen.getByRole("textbox"), response);
  expect(screen.queryByText("参考译文")).toBeNull();
  await user.click(screen.getByRole("button", { name: "提交作答" }));
  await screen.findByText("参考译文");
  expect(screen.getByText(source)).toBeDefined();
  expect(screen.getAllByText(response)).toHaveLength(2);
  expect(screen.getByText("Welcome")).toBeDefined();
  expect(screen.queryByText(/正确 \d|100|完成得不错|自动批改/)).toBeNull();
  expect(screen.getByText(/离开/)).toBeDefined();
});

it("词汇未答完时提前说明提交影响，部分作答只显示实际答对数", async () => {
  const user = userEvent.setup();
  vi.mocked(submitTaskAction).mockResolvedValueOnce({ ok: true, data: {
    ...feedback, totalCount: 1, correctCount: 1, unanswered: 1, disclaimer: null,
    summary: "实际作答 1 题，答对 1 题。另有 1 题未作答，未计分，也未加入错题。",
  } });
  render(<TaskRunner task={{ ...base, kind: "vocabulary_recall", skill: "reading" }} content={{
    kind: "vocabulary", title: base.title, estimatedMinutes: 8,
    entries: ["first", "second"].map((word) => ({
      id: word, sentence: "Choose ______.", choices: [{ id: "a", label: word }],
    })),
  }} unavailableReason={null} dueItems={[]} />);
  await user.click(screen.getByText("first"));
  expect(screen.getByText(/提交后.*未答/)).toBeDefined();
  await user.click(screen.getByRole("button", { name: "提交作答" }));
  expect(submitTaskAction).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog").textContent).toContain("不进入错题复习");
  await user.click(screen.getByRole("button", { name: "仍然提交" }));
  expect(submitTaskAction).toHaveBeenCalledTimes(1);
  await screen.findByText(/另有 1 题未作答/);
  expect(screen.queryByText(/100|完成得不错/)).toBeNull();
});

function renderVocabulary() {
  render(<TaskRunner task={{ ...base, kind: "vocabulary_recall", skill: "reading" }} content={{
    kind: "vocabulary", title: base.title, estimatedMinutes: 8,
    entries: ["one", "two", "three"].map(id => ({
      id, sentence: `Choose ${id} ______.`,
      choices: [{ id: "a", label: "accept" }, { id: "b", label: "receive" }],
    })),
  }} unavailableReason={null} dueItems={[]} />);
}

it("词汇一次一题，标记与答题互不影响，补答后按题目而非点击顺序提交", async () => {
  const user = userEvent.setup();
  const button = (name: string) => screen.getByRole("button", { name });
  vi.mocked(submitTaskAction).mockResolvedValueOnce({ ok: true, data: { ...feedback, totalCount: 3, correctCount: 2 } });
  renderVocabulary();
  expect(screen.getAllByRole("radio")).toHaveLength(2);
  await user.click(button("标记"));
  expect(screen.getByText("已作答 0/3")).toBeDefined();
  await user.click(button("下一题"));
  await user.click(screen.getByRole("radio", { name: "B receive" }));
  await user.click(button("答题卡"));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("button", { name: "第 2 题，已作答" }).getAttribute("aria-current")).toBe("true");
  expect(dialog.getByRole("button", { name: "第 1 题，未作答，已标记" })).toBeDefined();
  await user.click(dialog.getByRole("button", { name: "第 3 题，未作答" }));
  await user.click(screen.getByRole("radio", { name: "A accept" }));
  await user.click(button("提交作答"));
  expect(submitTaskAction).not.toHaveBeenCalled();
  await user.click(button("返回补答"));
  expect(screen.getByText("Choose one ______.")).toBeDefined();
  expect(button("已标记").getAttribute("aria-pressed")).toBe("true");
  await user.click(screen.getByRole("radio", { name: "A accept" }));
  await user.click(button("下一题"));
  expect((screen.getByRole("radio", { name: "B receive" }) as HTMLInputElement).checked).toBe(true);
  await user.click(screen.getByRole("radio", { name: "A accept" }));
  await user.click(button("提交作答"));
  expect(submitTaskAction).toHaveBeenCalledTimes(1);
  expect(vi.mocked(submitTaskAction).mock.calls[0][0].answers).toEqual(expect.arrayContaining(
    ["one", "two", "three"].map(questionId => ({ questionId, choiceId: "a" })),
  ));
  expect(vi.mocked(submitTaskAction).mock.calls[0][0].answers).toHaveLength(3);
});

it("词汇提交中连接中断后可在原题重试，保留其他题的答案", async () => {
  const user = userEvent.setup();
  vi.mocked(submitTaskAction).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ok: true, data: { ...feedback, totalCount: 3, correctCount: 1 } });
  renderVocabulary();
  for (let i = 0; i < 3; i++) {
    await user.click(screen.getByRole("radio", { name: "B receive" }));
    if (i < 2) await user.click(screen.getByRole("button", { name: "下一题" }));
  }
  await user.click(screen.getByRole("button", { name: "提交作答" }));
  await user.click(await screen.findByRole("button", { name: "返回修改" }));
  expect(screen.queryByText("提交失败")).toBeNull();
  expect(screen.getByText("已作答 3/3")).toBeDefined();
  await user.click(screen.getByRole("button", { name: "上一题" }));
  expect((screen.getByRole("radio", { name: "B receive" }) as HTMLInputElement).checked).toBe(true);
  await user.click(screen.getByRole("button", { name: "提交作答" }));
  const calls = vi.mocked(submitTaskAction).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[1][0].answers).toEqual(calls[0][0].answers);
});

it("部分提交的复盘优先展示错题，并用原题号和实际作答回看", async () => {
  const user = userEvent.setup();
  vi.mocked(submitTaskAction).mockResolvedValueOnce({ ok: true, data: {
    ...feedback, totalCount: 2, correctCount: 1, unanswered: 1, score: .5,
    details: [
      { questionId: "one", correct: true, prompt: "I ______.", correctAnswer: "accept", explanation: "同意接受" },
      { questionId: "three", correct: false, prompt: "We ______ it.", correctAnswer: "receive", explanation: "收到某物" },
    ],
  } });
  renderVocabulary();
  await user.click(screen.getByRole("radio", { name: "A accept" }));
  await user.click(screen.getByRole("button", { name: "下一题" }));
  await user.click(screen.getByRole("button", { name: "下一题" }));
  await user.click(screen.getByRole("radio", { name: "A accept" }));
  await user.click(screen.getByRole("button", { name: "提交作答" }));
  await user.click(screen.getByRole("button", { name: "仍然提交" }));
  await screen.findByRole("heading", { name: "词汇复盘" });
  expect(screen.getByRole("button", { name: "第 3 题，答错" }).getAttribute("aria-current")).toBe("true");
  expect(screen.queryByRole("button", { name: /第 2 题/ })).toBeNull();
  expect(screen.queryByText("50%")).toBeNull();
  expect(screen.getByRole("article").textContent).toContain("We receive it.");
  expect(screen.getByRole("article").textContent).toContain("你选了 accept");
  await user.click(screen.getByRole("button", { name: "第 1 题，正确" }));
  expect(screen.getByRole("article").textContent).toContain("I accept.");
  expect(screen.queryByText("收到某物")).toBeNull();
  await user.click(screen.getByRole("button", { name: "下一道错题" }));
  expect(screen.getByText("收到某物")).toBeDefined();
});

it("词汇到期先回忆，再揭晓，只有勾选后才记录，切换题目不会泄露另一题的答案", async () => {
  const user = userEvent.setup();
  const button = (name: string) => screen.getByRole("button", { name });
  vi.mocked(submitTaskAction).mockResolvedValueOnce({ ok: true, data: {
    ...feedback, gradedBy: "self-reported", summary: "本次记录 1 / 2 项。", disclaimer: null,
  } });
  render(<TaskRunner task={{ ...base, kind: "review", skill: "reading" }} content={{
    kind: "review", title: base.title, estimatedMinutes: 6,
  }} unavailableReason={null} dueItems={["reduce", "avoid"].map((word, i) => ({
    id: "word-" + i, prompt: "We can ______ delays.", dueOn: "2027-02-01", skill: "reading",
    check: { word, explanation: word + " /example/", nextDays: 2 },
  }))} />);
  const checked = () => screen.getByRole("checkbox", { name: "我已核对" }) as HTMLInputElement;
  expect(checked().disabled).toBe(true);
  expect(screen.queryByText(/reduce/)).toBeNull();
  await user.click(button("核对答案"));
  expect(screen.getByText("reduce")).toBeDefined();
  expect(screen.getByText(/本次直接看了答案/)).toBeDefined();
  expect(screen.getByText(/明天到期/)).toBeDefined();
  expect(checked().checked).toBe(false);
  expect((button("保存本次复习") as HTMLButtonElement).disabled).toBe(true);
  await user.click(checked());
  await user.click(button("下一项"));
  expect(checked().disabled).toBe(true);
  expect(screen.queryByText(/reduce|avoid/)).toBeNull();
  await user.click(button("第 1 项，已核对"));
  expect(checked().checked).toBe(true);
  await user.click(button("保存本次复习"));
  expect(vi.mocked(submitTaskAction).mock.calls[0][0]).toMatchObject({ reviewedItemIds: ["word-0"], answers: [] });
  await screen.findByText("复习已记录");
  expect(screen.queryByText(/本地规则评分|%/)).toBeNull();
});

it("先填写再核对，逐题保存原先的填词，翻页后不能照着答案重填，只提交勾选项", async () => {
  const user = userEvent.setup();
  const button = (name: string) => screen.getByRole("button", { name });
  const field = () => screen.getByRole("textbox", { name: "回忆原词" }) as HTMLInputElement;
  vi.mocked(submitTaskAction).mockResolvedValueOnce({ ok: true, data: {
    ...feedback, gradedBy: "self-reported", summary: "本次记录 1 / 2 项。", disclaimer: null,
  } });
  render(<TaskRunner task={{ ...base, kind: "review", skill: "reading" }}
    content={{ kind: "review", title: base.title, estimatedMinutes: 6 }}
    unavailableReason={null} dueItems={["reduce", "avoid"].map((word, i) => ({
      id: "word-" + i, prompt: "We can ______ delays.", dueOn: "2027-02-01", skill: "reading",
      check: { word, explanation: word + " /example/", nextDays: 4 },
    }))} />);
  await user.type(field(), "Reduce");
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  await user.click(button("下一项"));
  expect(field().value).toBe("");
  await user.type(field(), "prevent{Enter}");
  expect(screen.getByText(/明天到期/)).toBeDefined();
  expect(screen.getByText("prevent")).toBeDefined();
  expect(screen.queryByRole("textbox")).toBeNull();
  await user.click(button("第 1 项，待核对"));
  expect(field().value).toBe("Reduce");
  await user.click(button("核对答案"));
  expect(screen.getByText(/4 天后到期/)).toBeDefined();
  expect(screen.getByText("与原词一致")).toBeDefined();
  await user.click(screen.getByRole("checkbox", { name: "我已核对" }));
  await user.click(button("下一项"));
  expect(screen.getByText("prevent")).toBeDefined();
  expect(screen.getByText(/还有 1 项已填词、未勾选/)).toBeDefined();
  expect(screen.queryByRole("textbox")).toBeNull();
  await user.click(button("保存本次复习"));
  expect(vi.mocked(submitTaskAction).mock.calls[0][0]).toMatchObject({
    reviewedItemIds: ["word-0"], recallWords: [{ id: "word-0", word: "Reduce", dueOn: "2027-02-01" }],
  });
  await screen.findByText("复习已记录");
});
