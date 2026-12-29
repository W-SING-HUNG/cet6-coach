// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { WRITING_PROMPTS } from "@/content/practice-library";
import { TaskRunner } from "@/app/practice/[taskId]/task-runner";
import { taskLabel } from "@/components/task-label";
import { MockTimeline, mockStage } from "@/app/practice/[taskId]/mock-timeline";
import { WeekPulse } from "@/app/today/week-pulse";
import { Outlook } from "@/app/review/outlook";
import { ActivityHeat } from "@/app/progress/activity-heat";
import { reviewOutlook } from "@/domain/review-outlook";
import { TimeAdjuster } from "@/app/today/time-adjuster";
import { addDays } from "@/lib/date";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ setTodayMinutesAction: vi.fn(), regeneratePlanAction: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("今日任务标题", () => {
  it.each([
    ["词汇巩固：8 分钟", 8, "词汇巩固"],
    ["补做：写作训练 25 分钟（第二篇）", 25, "补做：写作训练（第二篇）"],
    ["翻译训练 6 分钟（第二项）", 6, "翻译训练（第二项）"],
    ["阅读训练 15 分钟", 12, "阅读训练 15 分钟"],
    ["词汇训练 10 分钟", null, "词汇训练 10 分钟"],
    ["阅读训练 20 分钟（续练）", 20, "阅读训练 20 分钟（续练）"],
    ["讲义第 6 课 10 分钟", 10, "讲义第 6 课 10 分钟"],
  ] as const)("%s 在当前时长为 %s 时只拆出匹配的系统时长", (title, minutes, expected) => {
    expect(taskLabel(title, minutes)).toBe(expected);
  });
});

const budget = {
  date: "2027-01-30", availableMinutes: 120, regularMinutes: 120,
  plannedMinutes: 45, completedMinutes: 0, isShortDay: false,
};

// The slider reads its rendered size with ResizeObserver, which jsdom lacks.
function mockSliderSize() {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
}

it("时间预览、可用余量和剩余任务各有含义", async () => {
  mockSliderSize();
  const user = userEvent.setup();
  const { rerender } = render(<TimeAdjuster {...budget} />);
  expect(screen.getByText("可自由安排").nextElementSibling?.textContent).toBe("1 小时 15 分");
  await user.click(screen.getByRole("button", { name: "调整今日时间" }));
  const slider = screen.getByRole("slider");
  slider.focus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("原计划占用").nextElementSibling?.textContent).toBe("45 分钟");
  expect(screen.queryByText("可自由安排")).toBeNull();
  await user.keyboard("{Escape}");
  expect(screen.getByText("可自由安排")).toBeTruthy();
  rerender(<TimeAdjuster {...budget} completedMinutes={30} />);
  expect(screen.getByText("剩余任务预计").nextElementSibling?.textContent).toBe("15 分钟");
  rerender(<TimeAdjuster {...budget} completedMinutes={55} />);
  expect(screen.getByText("剩余任务预计").nextElementSibling?.textContent).toBe("0 分钟");
});

it("改短今天的学习时间，原练习的预计用时和今天还可用的时间分开显示", () => {
  mockSliderSize();
  const started = [{ id: "a", title: "翻译", minutes: 6 }, { id: "b", title: "写作", minutes: 25 }];
  const short = { ...budget, availableMinutes: 5, plannedMinutes: 31, started };
  const { rerender } = render(<TimeAdjuster {...short} />);
  const amount = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
  expect(amount("按原计划还需")).toBe("31 分钟");
  expect(amount("今天还可用")).toBe("5 分钟");
  expect(screen.queryByText("计划占用")).toBeNull();
  expect(screen.queryByText("可自由安排")).toBeNull();
  rerender(<TimeAdjuster {...short} completedMinutes={8} plannedMinutes={39} />);
  expect(amount("今天还可用")).toBe("0 分钟");
  expect(amount("按原计划还需")).toBe("31 分钟");
  rerender(<TimeAdjuster {...short} availableMinutes={35} />);
  expect(amount("可自由安排")).toBe("4 分钟");
  expect(screen.queryByText("按原计划还需")).toBeNull();
});

it("七天记录跨月时支持方向键，无记录和有任务但无计时的日期可区分", async () => {
  const user = userEvent.setup();
  const activity = Array.from({ length: 7 }, (_, index) => ({
    date: addDays("2027-01-27", index), minutes: 0, tasksCompleted: 0,
  }));
  const { rerender } = render(<WeekPulse activity={activity} />);
  expect(screen.getByRole("status").textContent).toContain("还没有训练记录");
  const days = within(screen.getByRole("group")).getAllByRole("button");
  expect(days.map(day => day.tabIndex)).toEqual([-1, -1, -1, -1, -1, -1, 0]);
  days[6].focus();
  await user.keyboard("{ArrowLeft}{ArrowLeft}");
  expect(document.activeElement).toBe(days[4]);
  expect(screen.getByRole("status").textContent).toContain("1/31");
  rerender(<WeekPulse activity={activity.map((day, i) => ({ ...day, tasksCompleted: Number(i === 4) }))} />);
  expect(screen.getByRole("status").textContent).toContain("0 分钟，完成 1 项任务");
});

it("复习日历跨月移动时更新日期，休息日保留到期量并收起练习入口", async () => {
  const user = userEvent.setup();
  const schedule = reviewOutlook("2027-01-31", {
    notes: [],
    reading: { due: [{ dueOn: "2027-01-30" }], upcoming: [] },
    lessons: [{ phase: "waiting", state: { dueOn: "2027-02-01" } }],
    exercises: [],
  });
  const { rerender } = render(<Outlook schedule={schedule} mode="available" />);
  const days = within(screen.getByRole("group", { name: "按日期查看复习量" })).getAllByRole("button");
  expect(days.filter(button => button.tabIndex === 0)).toEqual([days[0]]);
  expect(screen.getByRole("link", { name: "阅读错题 1 项" }).getAttribute("href")).toBe("#reading-due-heading");
  days[0].focus();
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(days[1]);
  expect(days[1].querySelector("time")?.dateTime).toBe("2027-02-01");
  expect(screen.getByText("短课复练 1 项")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  await user.keyboard("{End}");
  expect(document.activeElement).toBe(days[6]);
  expect(screen.getByText("暂无到期项")).toBeTruthy();
  await user.keyboard("{Home}");
  rerender(<Outlook schedule={schedule} mode="rest" />);
  expect(screen.getByText("阅读错题 1 项")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

it("整周没有到期项时保留七个可选日期，不显示空数量标记", () => {
  const schedule = reviewOutlook("2027-02-06", {
    notes: [], reading: { due: [], upcoming: [] }, lessons: [], exercises: [],
  });
  render(<Outlook schedule={schedule} mode="locked" />);
  const week = screen.getByRole("group", { name: "按日期查看复习量" });
  expect(week.querySelectorAll("time")).toHaveLength(7);
  expect(week.querySelector("strong")).toBeNull();
  expect(screen.getByText("初一，安心过年")).toBeTruthy();
  expect(screen.getByText("暂无到期项")).toBeTruthy();
});

it("进度日历只把实际记录显示为训练，跨周方向键保留星期位置", async () => {
  const user = userEvent.setup();
  const days = Array.from({ length: 28 }, (_, index) => ({
    date: addDays("2027-01-10", index), minutes: 0, sessions: 0, tasksCompleted: 0,
  }));
  days[20] = { ...days[20], minutes: 67, sessions: 2, tasksCompleted: 1 };
  const { rerender } = render(<ActivityHeat activity={days} />);
  const dates = screen.getAllByRole("button");
  expect(dates.filter(item => item.tabIndex === 0)).toEqual([dates[27]]);
  expect(screen.getByText(/暂无训练记录/)).toBeTruthy();
  dates[27].focus();
  await user.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(dates[20]);
  expect(screen.getByText(/2 次训练 · 67 分钟 · 完成 1 项任务/)).toBeTruthy();
  await user.keyboard("{Home}");
  expect(document.activeElement).toBe(dates[0]);
  await user.keyboard("{End}");
  expect(document.activeElement).toBe(dates[27]);
  rerender(<ActivityHeat activity={days.map(day => ({ ...day, minutes: 0, sessions: 0, tasksCompleted: 0 }))} />);
  expect(screen.queryByText("少")).toBeNull();
});

it("整卷准备、分段计时和停笔提示使用相同的时间边界", () => {
  const { rerender } = render(<MockTimeline started={false} seconds={0} />);
  const timeline = within(screen.getByRole("list", { name: "整卷作答顺序" }));
  expect(timeline.getAllByRole("listitem").map(row => row.textContent)).toEqual([
    "写作30 分钟", "听力30 分钟", "阅读40 分钟", "翻译30 分钟",
  ]);
  expect(timeline.queryByRole("listitem", { current: "step" })).toBeNull();

  for (const [time, segment, remaining] of [
    [0, "写作", "30:00"], [1799, "写作", "00:01"],
    [1800, "听力", "30:00"], [3599, "听力", "00:01"],
    [3600, "阅读", "40:00"], [5999, "阅读", "00:01"],
    [6000, "翻译", "30:00"], [7799, "翻译", "00:01"],
  ] as const) {
    rerender(<MockTimeline started seconds={time} />);
    expect(timeline.getByRole("listitem", { current: "step" }).textContent).toContain(segment);
    expect(mockStage(time).startsWith(segment)).toBe(true);
    expect(screen.getByRole("heading").textContent).toBe(segment + "剩余 " + remaining);
  }
  for (const time of [7800, 7801]) {
    rerender(<MockTimeline started seconds={time} />);
    expect(screen.getByRole("heading").textContent).toBe("已到停笔时间");
    expect(timeline.queryByRole("listitem", { current: "step" })).toBeNull();
    expect(mockStage(time)).toContain("请停笔");
  }
});

it.each(WRITING_PROMPTS)("写作题 $id 的题头、英文题干和计词提示采用同一范围", (item) => {
  const { id, title, estimatedMinutes, minWords, maxWords, prompt } = item;
  const html = renderToStaticMarkup(
    <TaskRunner task={{ id, title, estimatedMinutes, kind: "writing_drill", skill: "writing",
      priority: "core", rationale: "", status: "pending" }}
      content={{ kind: "writing", title, prompt, estimatedMinutes, minWords, maxWords }}
      unavailableReason={null} dueItems={[]} />,
  );
  expect(html).toContain(`本题 ${minWords}–${maxWords} 词`);
  expect(html).toContain(`${minWords}-${maxWords} words`);
  expect(html).toContain(`本题要求 ${minWords}–${maxWords} 词`);
});
