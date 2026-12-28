// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DiagnosticRunner } from "@/app/diagnostic/diagnostic-runner";
import { DayGrid } from "@/app/plan/day-grid";
import { submitDiagnosticAction } from "@/app/actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/actions", () => ({
  submitDiagnosticAction: vi.fn().mockResolvedValue({ ok: true, data: { sessionId: "s", conflict: false } }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const writing = {
  id: "writing", type: "short_text" as const, dimension: "writing" as const, difficulty: 1 as const,
  prompt: "Write a note", passage: null, choices: null, estimatedSeconds: 60,
};
const question = {
  ...writing, id: "vocab", dimension: "vocabulary" as const, type: "mcq" as const,
  choices: [{ id: "a", label: "accept" }, { id: "b", label: "refuse" }],
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });

it("已选答案和标记互不影响，跳过的原稿能从答题卡恢复", async () => {
  const user = userEvent.setup();
  render(<DiagnosticRunner items={[question, writing]} />);
  await user.click(button("标记"));
  expect(screen.getByText("已作答 0/2")).toBeDefined();
  await user.click(screen.getAllByRole("radio")[0]);
  await user.click(button("下一题"));
  await user.type(screen.getByRole("textbox"), "I’m ready. 中文 2027");
  expect(screen.getByText("2 词 · 目标 60–90 词")).toBeDefined();
  await user.click(button("跳过这题"));
  expect(screen.getByText("已作答 1/2")).toBeDefined();
  await user.click(button("提交诊断"));
  expect(submitDiagnosticAction).not.toHaveBeenCalled();
  await user.click(button("返回补答"));
  await user.click(button("答题卡"));
  expect(button(/第 1 题，词汇，已作答，已标记/)).toBeDefined();
  await user.click(button(/第 2 题，写作，已跳过/));
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("I’m ready. 中文 2027");
  await user.click(button("恢复作答"));
  expect(screen.getByText("已作答 2/2")).toBeDefined();
  await user.click(button("提交诊断"));
  expect(vi.mocked(submitDiagnosticAction).mock.calls[0][0].answers[1].text).toBe("I’m ready. 中文 2027");
});

it("初诊请求中断后，保留草稿并允许原样重试", async () => {
  const action = submitDiagnosticAction;
  vi.mocked(action).mockRejectedValueOnce(new Error("offline"));
  const user = userEvent.setup();
  render(<DiagnosticRunner items={[writing]} />);
  const draft = screen.getByRole("textbox") as HTMLTextAreaElement;
  await user.type(draft, "Hello");
  await user.click(button("提交诊断"));
  expect(await screen.findByText(/你的作答还在本页/)).toBeDefined();
  expect(draft.value).toBe("Hello");
  // 提示先出现，React 可能仍在结束上次提交。等按钮真正恢复，再验证重试。
  const retry = await screen.findByRole("button", { name: "提交诊断" });
  expect((retry as HTMLButtonElement).disabled).toBe(false);
  await user.click(retry);
  expect(action).toHaveBeenCalledTimes(2);
  expect(vi.mocked(action).mock.calls[1]).toEqual(vi.mocked(action).mock.calls[0]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("另一窗口交卷后保留本页文字，允许复制并在新窗口查看原结果", async () => {
  vi.mocked(submitDiagnosticAction).mockResolvedValueOnce({ ok: true, data: { sessionId: "s", conflict: true } });
  const user = userEvent.setup();
  render(<DiagnosticRunner items={[writing]} />);
  const draft = screen.getByRole("textbox") as HTMLTextAreaElement;
  await user.type(draft, "My second draft");
  await user.click(button("提交诊断"));
  const result = await screen.findByRole("link", { name: "在新窗口查看已保存的结果" });
  expect(result.getAttribute("href")).toBe("/diagnostic/result");
  expect(result.getAttribute("target")).toBe("_blank");
  expect(draft.value).toBe("My second draft");
  expect(draft.readOnly).toBe(true);
  const lockedSubmit = await screen.findByRole("button", { name: "提交诊断" });
  expect((lockedSubmit as HTMLButtonElement).disabled).toBe(true);
  await user.click(lockedSubmit);
  expect(submitDiagnosticAction).toHaveBeenCalledTimes(1);
});

it("只在有作答时提醒离开，取消后不跳转，下载和本页锚点不受影响", async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const checkUnload = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  const { unmount } = render(<>
    <a href="/today">今日</a><a href="#main">跳到正文</a>
    <DiagnosticRunner items={[writing]} />
  </>);
  expect(checkUnload()).toBe(true);
  await user.type(screen.getByRole("textbox"), "draft");
  expect(checkUnload()).toBe(false);
  await user.click(screen.getByText("跳到正文"));
  expect(confirm).not.toHaveBeenCalled();
  await user.click(screen.getByText("今日"));
  expect(confirm).toHaveBeenCalledOnce();
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("draft");
  unmount();
  expect(checkUnload()).toBe(true);
});

it("单日编辑里初一可见且锁定，按右键到下一天，按下键到下周同一天", async () => {
  const user = userEvent.setup();
  const days = Array.from({ length: 8 }, (_, index) => ({
    date: "2027-02-" + String(index + 5).padStart(2, "0"),
    availableMinutes: index === 1 ? 0 : 180, holiday: index === 1,
  }));
  const select = vi.fn();
  render(<DayGrid days={days} selected={days[0]} onSelect={select} lockHolidays />);
  const holiday = button(/大年初一休息/);
  expect((holiday as HTMLButtonElement).disabled).toBe(true);
  await user.click(holiday);
  expect(select).not.toHaveBeenCalled();
  screen.getAllByRole("button")[0].focus();
  await user.keyboard("{ArrowRight}");
  expect(select).toHaveBeenLastCalledWith("2027-02-07");
  screen.getAllByRole("button")[0].focus();
  await user.keyboard("{ArrowDown}");
  expect(select).toHaveBeenLastCalledWith("2027-02-12");
});
