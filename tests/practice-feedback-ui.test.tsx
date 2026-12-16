// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskRunner } from "@/app/practice/[taskId]/task-runner";
import { submitTaskAction } from "@/app/actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ submitTaskAction: vi.fn() }));
afterEach(cleanup);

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
      word, id: word, phonetic: "test", sentence: "Choose ______.", choices: [{ id: "a", label: word }],
    })),
  }} unavailableReason={null} dueItems={[]} />);
  await user.click(screen.getByText("first"));
  expect(screen.getByText(/提交后.*未答/)).toBeDefined();
  await user.click(screen.getByRole("button", { name: "提交作答" }));
  await screen.findByText(/另有 1 题未作答/);
  expect(screen.queryByText(/100|完成得不错/)).toBeNull();
});
