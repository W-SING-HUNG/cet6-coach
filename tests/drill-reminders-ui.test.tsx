// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GuidedDrill } from "@/app/practice/[taskId]/guided-drill";
import { saveGuidedDrillAction } from "@/app/practice/[taskId]/guided-actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/app/plan/mock-log", () => ({ MockForm: () => null }));
vi.mock("@/app/practice/[taskId]/guided-actions", () => ({
  saveGuidedDrillAction: vi.fn().mockResolvedValue({ ok: true }),
}));
afterEach(cleanup);

it("展开答案不记进度，保存练习只提交勾选过的笔记", async () => {
  const user = userEvent.setup();
  render(<GuidedDrill kind="recall" task={{
    id: "today-recall", planId: "today", kind: "guided_drill", skill: "reading", priority: "core",
    title: "闭卷回忆与错词复现", rationale: "先回忆再核对", estimatedMinutes: 10,
    contentRef: { contentType: "guided_drill", contentId: "recall" }, status: "pending", completedAt: null, order: 0,
  }} reminders={[
    { id: "first", title: "听力练习", note: "转折词", round: 1, overdue: true },
    { id: "second", title: "翻译练习", note: "搭配", round: 2, overdue: false },
  ]} />);
  await user.click(screen.getByText(/补练.+听力练习/));
  await user.type(screen.getByLabelText(/实际用时/), "7");
  await user.type(screen.getByLabelText(/这次学到了什么/), "漏掉转折词");
  await user.type(screen.getByLabelText(/下次怎么做/), "重听前后文");
  const save = screen.getByRole("button", { name: "保存练习记录" });
  await user.click(save);
  expect(screen.getByText(/勾选至少一条/)).toBeDefined();
  expect(saveGuidedDrillAction).not.toHaveBeenCalled();
  await user.click(screen.getByRole("checkbox", { name: /已回忆并核对这条笔记.*听力练习/ }));
  await user.click(save);
  expect(saveGuidedDrillAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    taskId: "today-recall", recalledTaskIds: ["first"], elapsedMinutes: 7,
  }));
});
