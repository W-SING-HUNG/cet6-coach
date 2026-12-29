// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { startExerciseAction, submitDiagnosticAction } from "@/app/actions";
import { DiagnosticRunner } from "@/app/diagnostic/diagnostic-runner";
import { TaskRunner } from "@/app/practice/[taskId]/task-runner";
import { decodeTaskDraft } from "@/app/practice/[taskId]/task-draft";
import { answerDraftStore, clearAnswerDrafts } from "@/lib/answer-draft";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ startExerciseAction: vi.fn().mockResolvedValue(true), submitTaskAction: vi.fn(), submitDiagnosticAction: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  sessionStorage.clear();
});

const identity = { slot: "one", revision: "v1" };
const writing = {
  id: "writing", type: "short_text" as const, dimension: "writing" as const, difficulty: 1 as const,
  prompt: "Write a memo", passage: null, choices: null, estimatedSeconds: 60,
};
const choice = {
  ...writing, id: "word", dimension: "vocabulary" as const, type: "mcq" as const,
  choices: [{ id: "a", label: "receive" }, { id: "b", label: "refuse" }],
};
const task = {
  id: "review", kind: "review", title: "今日复习", skill: "reading" as const, status: "pending", rationale: "巩固",
  priority: "core" as const, estimatedMinutes: 8,
};
const review = { kind: "review" as const, title: task.title, estimatedMinutes: 8 };
const items = [0, 1].map(i => ({
  id: "term" + i, skill: "reading" as const, dueOn: "2027-01-08", prompt: "Please _____ the door.",
  check: { word: "close", explanation: "把门关上", nextDays: 3 },
}));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const field = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const diagnostic = () => render(<StrictMode><DiagnosticRunner items={[choice, writing]} identity={identity} /></StrictMode>);

it("刷新后回到当前题，保留标记、选择和跳过的写作原稿，成功交卷后清理暂存", async () => {
  const user = userEvent.setup();
  const page = diagnostic();
  await user.click(screen.getAllByRole("radio")[1]);
  await user.click(button("下一题"));
  await user.click(button("标记"));
  fireEvent.change(field(), { target: { value: "My first response." } });
  await user.click(button("跳过这题"));
  expect(sessionStorage.length).toBe(1);
  const raw = sessionStorage.getItem(sessionStorage.key(0)!)!;
  expect(raw).not.toMatch(/Write a memo|receive|refuse/);
  page.unmount();

  diagnostic();
  expect(field().value).toBe("My first response.");
  expect(button("已标记").getAttribute("aria-pressed")).toBe("true");
  expect(button(/已恢复上次作答/)).toBeTruthy();
  await user.click(button("恢复作答"));
  vi.mocked(submitDiagnosticAction).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ok: true, data: { conflict: false, sessionId: "one" } });
  await user.click(button("提交诊断"));
  await screen.findByText(/暂时无法确认/);
  expect(sessionStorage.length).toBe(1);
  await waitFor(() => expect((button("提交诊断") as HTMLButtonElement).disabled).toBe(false));
  await user.click(button("提交诊断"));
  await waitFor(() => expect(sessionStorage.length).toBe(0));
  expect(vi.mocked(submitDiagnosticAction).mock.calls[1][0].answers).toMatchObject([
    { itemId: "word", choiceId: "b" }, { itemId: "writing", text: "My first response." },
  ]);
});

it("浏览器拒绝写入时删除旧缓存，当前输入和离开提醒仍可用", async () => {
  const user = userEvent.setup();
  diagnostic();
  await user.click(button("下一题"));
  expect(sessionStorage.length).toBe(1);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
  fireEvent.change(field(), { target: { value: "Newest words" } });
  expect(button(/无法保存草稿/)).toBeTruthy();
  expect(sessionStorage.length).toBe(0);
  expect(field().value).toBe("Newest words");
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
});

it("无法读取浏览器存储时首题仍可作答", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("disabled"); });
  diagnostic();
  expect(button(/无法保存草稿/)).toBeTruthy();
  const option = screen.getAllByRole("radio")[0] as HTMLInputElement;
  await userEvent.click(option);
  expect(option.checked).toBe(true);
});

it("旧题面、坏数据、越界题号和未知选项均不能恢复", async () => {
  const user = userEvent.setup();
  const page = diagnostic();
  await user.click(screen.getAllByRole("radio")[0]);
  page.unmount();
  const key = sessionStorage.key(0)!;
  const { value } = JSON.parse(sessionStorage.getItem(key)!);
  for (const raw of [
    "{", JSON.stringify({ revision: "v0", value }),
    JSON.stringify({ revision: "v1", value: { ...value, index: 5 } }),
    JSON.stringify({ revision: "v1", value: { ...value, answers: { word: { choiceId: "x", text: "", skipped: false } } } }),
  ]) {
    sessionStorage.setItem(key, raw);
    const next = diagnostic();
    expect(button(/旧草稿无法恢复/)).toBeTruthy();
    expect((screen.getAllByRole("radio")[0] as HTMLInputElement).checked).toBe(false);
    next.unmount();
  }
});

it("不同账号或训练互不读取，清理只影响答题暂存", () => {
  const make = (slot: string) => answerDraftStore({ slot, revision: "v1" }, { text: "" }, raw => raw as { text: string });
  make("one").patch({ text: "answer" });
  expect(make("two").snapshot().value.text).toBe("");
  expect(make("one").snapshot().value.text).toBe("answer");
  sessionStorage.setItem("other", "keep");
  clearAnswerDrafts();
  expect(make("one").snapshot().value.text).toBe("");
  expect(sessionStorage.getItem("other")).toBe("keep");
});

it("复习刷新后保留已揭晓状态和原词，不缓存参考答案", async () => {
  const user = userEvent.setup();
  const show = () => render(<TaskRunner task={task} content={review} dueItems={items} unavailableReason={null} identity={identity} />);
  const page = show();
  await user.click(button("下一项"));
  expect(startExerciseAction).not.toHaveBeenCalled();
  fireEvent.change(field(), { target: { value: "open" } });
  await user.click(button("核对答案"));
  await user.click(screen.getByRole("checkbox"));
  const key = sessionStorage.key(0)!;
  const raw = sessionStorage.getItem(key)!;
  expect(startExerciseAction).toHaveBeenCalledExactlyOnceWith(task.id);
  expect(raw).not.toMatch(/Please|close|把门关上/);
  page.unmount();
  show();
  expect(screen.getByText("第 2 / 2 项")).toBeTruthy();
  expect(screen.getByText("open")).toBeTruthy();
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  expect(screen.queryByRole("textbox")).toBeNull();

  const { value } = JSON.parse(raw);
  expect(decodeTaskDraft({ ...value, reviewed: ["term0"] }, review, items)).toBeNull();
  expect(decodeTaskDraft({ ...value, reviewed: ["term1", "term1"] }, review, items)).toBeNull();
  expect(decodeTaskDraft({ ...value, choices: { unexpected: "x" } }, review, items)).toBeNull();
  expect(decodeTaskDraft({ ...value, recallDrafts: { term1: "x".repeat(81) } }, review, items)).toBeNull();
});

it("失去连接时修改原词不重复请求，主动重试只同步任务号", async () => {
  const user = userEvent.setup();
  vi.mocked(startExerciseAction).mockRejectedValueOnce(new Error("offline"));
  render(<TaskRunner task={task} content={review} dueItems={items} unavailableReason={null} identity={identity} />);
  await user.type(field(), "close");
  expect(startExerciseAction).toHaveBeenCalledExactlyOnceWith(task.id);
  expect(screen.getByRole("alert").textContent).toContain("暂时无法同步");
  await user.click(button("重新同步"));
  expect(startExerciseAction).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(field().value).toBe("close");
});
