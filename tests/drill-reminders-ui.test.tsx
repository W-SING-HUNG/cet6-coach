// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PAPER_CAUSES } from "@/domain/paper-practice";
import { GuidedDrill, GuidedRecap } from "@/app/practice/[taskId]/guided-drill";
import { saveGuidedDrillAction, startDrillClockAction } from "@/app/practice/[taskId]/guided-actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("@/app/plan/mock-log", () => ({ MockForm: () => null }));
vi.mock("@/app/practice/[taskId]/guided-actions", () => ({
  saveGuidedDrillAction: vi.fn().mockResolvedValue({ ok: true }),
  startDrillClockAction: vi.fn().mockResolvedValue(true),
}));
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});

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

it("分项停点连同视频位置和草稿一起提交，不需要编造练习收获", async () => {
  vi.mocked(saveGuidedDrillAction).mockClear();
  const user = userEvent.setup();
  const { courseProgress, COURSE_GUIDES } = await import("@/domain/course-guide");
  render(<GuidedDrill kind="reading" task={{
    id: "reading", planId: "today", kind: "guided_drill", skill: "reading", priority: "core",
    title: "阅读", rationale: "先限时，再核对", estimatedMinutes: 30,
    contentRef: { contentType: "guided_drill", contentId: "reading" }, status: "pending", completedAt: null, order: 0,
  }} reminders={[]} course={{ track: "reading", progress: courseProgress([], "reading") }} />);
  expect(screen.getByText("练习 22 分钟 · 复盘 8 分钟")).toBeDefined();
  await user.click(screen.getByText("瑞斯拜 · 讲义与视频"));
  const video = screen.getByLabelText("看到");
  await user.type(video, "99:00");
  expect(screen.getByText(/请填本讲/)).toBeDefined();
  await user.clear(video);
  await user.type(video, "08:42");
  await user.click(screen.getByRole("button", { name: "直接记录" }));
  await user.type(screen.getByLabelText(/实际用时/), "55");
  await user.type(screen.getByLabelText(/这次学到了什么/), "还没看最后一段");
  await user.click(screen.getByRole("button", { name: "待复盘" }));
  await user.type(screen.getByLabelText(/下次复盘哪一题/), "第 3 题");
  expect(saveGuidedDrillAction).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "保存进度，下次继续" }));
  expect(saveGuidedDrillAction).toHaveBeenCalledExactlyOnceWith({
    taskId: "reading", elapsedMinutes: 55,
    resume: { stage: "review", position: "第 3 题", reflection: "还没看最后一段", nextStep: "" },
    bookmark: { video: COURSE_GUIDES.reading.videos[0].id, seconds: 522, watched: false },
  });
});

it("确认交卷时可扣除中断用时，越界分钟禁止提交", async () => {
  const user = userEvent.setup();
  const { SubmitDialog } = await import("@/app/practice/papers/[paperId]/train/[sectionId]/submit-dialog");
  const confirm = vi.fn();
  render(<SubmitDialog total={3} answered={3} marked={0} unansweredIndexes={[]} pending={false}
    onJump={vi.fn()} onCancel={vi.fn()} onConfirm={confirm} plannedMinutes={45} />);
  const time = screen.getByLabelText("实际用时（分钟）");
  const submit = screen.getByRole("button", { name: /确认交卷/ });
  await user.clear(time);
  await user.type(time, "601");
  await user.click(submit);
  expect(confirm).not.toHaveBeenCalled();
  await user.clear(time);
  await user.type(time, "35");
  await user.click(submit);
  expect(confirm).toHaveBeenCalledExactlyOnceWith(35);
});

it("直接记录也保留任务，刷新能继续补全纸质错题，保存失败后仍可重试", async () => {
  const user = userEvent.setup();
  const activity = <GuidedDrill kind="reading" identity={{ slot: "example", revision: "v1" }} reminders={[]}
    noteLimit={2} task={{
      id: "task", planId: "day", kind: "guided_drill", skill: "reading", priority: "core",
      title: "阅读", rationale: "先限时，再核对", estimatedMinutes: 30,
      contentRef: { contentType: "guided_drill", contentId: "reading" }, status: "pending", completedAt: null, order: 0,
    }} />;
  const button = (name: string) => screen.getByRole("button", { name });
  const { unmount } = render(activity);
  await user.click(button("直接记录"));
  await user.type(screen.getByLabelText(/实际用时/), "27");
  await user.type(screen.getByLabelText(/这次学到了什么/), "漏看范围");
  await user.selectOptions(screen.getByLabelText("复习安排"), "pin");
  await user.click(button("记录纸质卷题号和错因"));
  await user.type(screen.getByLabelText("卷名"), "春季练习");
  await user.click(button("首答有误"));
  await user.click(button("忽略限定范围"));
  expect(startDrillClockAction).toHaveBeenCalledExactlyOnceWith("task");
  expect(saveGuidedDrillAction).not.toHaveBeenCalled();
  unmount();
  render(activity);
  expect(screen.getByText("已恢复")).toBeDefined();
  expect(screen.getByText(/待补全/)).toBeDefined();
  await user.click(button("编辑纸质卷记录"));
  expect((screen.getByLabelText("卷名") as HTMLInputElement).value).toBe("春季练习");
  await user.type(screen.getByLabelText("题号"), "46");
  await user.click(button("填入「下次怎么做」"));
  await user.click(button("带回复盘"));
  expect(saveGuidedDrillAction).not.toHaveBeenCalled();
  vi.mocked(saveGuidedDrillAction).mockResolvedValueOnce({ ok: false, error: "请重试" });
  await user.click(button("保存练习记录"));
  expect(await screen.findByText("请重试")).toBeDefined();
  expect(screen.queryByRole("button", { name: "正在保存…" })).toBeNull();
  expect(saveGuidedDrillAction).toHaveBeenCalledTimes(1);
  expect(sessionStorage.length).toBe(1);
  await user.click(button("保存练习记录"));
  expect(saveGuidedDrillAction).toHaveBeenCalledTimes(2);
  expect(saveGuidedDrillAction).toHaveBeenLastCalledWith(expect.objectContaining({
    taskId: "task", elapsedMinutes: 27, reviewIntent: "pin", reflection: "漏看范围",
    nextStep: expect.stringContaining("范围词"),
    paperPractice: { skill: "reading", paper: "春季练习", question: "46", result: "wrong", cause: "scope" },
  }));
  expect(sessionStorage.length).toBe(0);
}, 20000);

it("回看续练同时列出两段用时，同一条练法只显示一次并保留短课和复习入口", () => {
  const action = PAPER_CAUSES.scope.action;
  const finished = "2027-01-18T04:00:00.000Z";
  const recap = (recordedMinutes: number | undefined, nextStep: string) => (
    <GuidedRecap slot="reading" schedule="第 1 轮复习 · 明天到期" task={{
      id: "r1", planId: "today", kind: "guided_drill", skill: "reading", priority: "core",
      title: "阅读 · 接着复盘", rationale: "核对依据", estimatedMinutes: 12,
      contentRef: {
        contentType: "guided_drill", contentId: "reading",
        continuation: { stage: "review", position: "第 8 页", recordedMinutes },
        paperPractice: { skill: "reading", paper: "冬季练习", question: "46", result: "wrong", cause: "scope" },
      }, status: "completed", completedAt: finished, order: 0,
    }} session={{
      id: "run", taskId: "r1", kind: "guided_drill", skill: "reading", profileId: "learner",
      startedAt: finished, finishedAt: finished, durationMinutes: 9, correctCount: 0, totalCount: 0, score: 0,
      feedbackSummary: "漏看范围\n下次练习 · " + nextStep,
    }} />
  );
  const { rerender } = render(recap(18, action));
  expect(screen.getByText(/累计 27 分钟/)).toBeTruthy();
  expect(screen.getByText(/此前 18 分钟，本次新增 9 分钟/)).toBeTruthy();
  expect(screen.getAllByText(/圈出原句和选项的范围词/)).toHaveLength(1);
  expect(screen.getByRole("link", { name: "对应短课" }).getAttribute("href")).toContain("reading-scope");
  expect(screen.getByRole("link", { name: "查看复习笔记" }).getAttribute("href")).toBe("/review?note=r1#notes");
  rerender(recap(undefined, "标出 some"));
  expect(screen.queryByText(/累计/)).toBeNull();
  expect(screen.getByText(/自报 9 分钟/)).toBeTruthy();
  expect(screen.getByText(/标出 some/)).toBeTruthy();
  expect(screen.getByText(action)).toBeTruthy();
});
