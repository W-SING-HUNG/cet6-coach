// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { NoteLibrary } from "@/app/review/note-library";
import { Outlook } from "@/app/review/outlook";
import { ReviewList } from "@/app/review/review-list";
import { reviewOutlook } from "@/domain/review-outlook";

vi.mock("@/app/review/note-actions", () => ({ saveNoteCheckAction: vi.fn(), addToReviewAction: vi.fn() }));

const today = "2027-02-05";
const tomorrow = "2027-02-06";
const entries = Array.from({ length: 8 }, (_, index) => ({
  id: "id-" + index, date: "2027-02-02", title: `模拟卷 ${index + 1} · 第 46 题`, note: "转折后的范围限定",
  dueOn: index === 6 ? null : index === 7 ? tomorrow : today, journal: index === 6, checkOn: null,
  round: 3, complete: false, verified: false, retained: false, history: [],
}));
const schedule = reviewOutlook(today, {
  notes: entries, reading: { due: [], upcoming: [] }, lessons: [], exercises: [{ dueOn: today }],
});
const panels = {
  notes: <NoteLibrary notes={entries} today={today} mode="available" />,
  exercises: <ReviewList label="专项复习清单" rows={[{ id: "1", label: "独立填词", detail: "已复习 1 次" }]} />,
};

afterEach(() => {
  cleanup();
  history.replaceState(null, "", location.pathname);
});

it("只显示一个类别，切换日期时不把今天的练习当成预告中的任务", async () => {
  const user = userEvent.setup();
  render(<Outlook schedule={schedule} mode="available" panels={panels}
    previews={{ [tomorrow]: { mode: "locked", examples: { notes: "模拟卷 8" } } }} />);
  const categories = screen.getByRole("navigation", { name: "复习内容" });
  expect(within(categories).getByRole("link", { name: /重点笔记.*6 项/ }).getAttribute("aria-current")).toBe("true");
  expect(screen.queryByRole("list", { name: "专项复习清单" })).toBeNull();
  await user.click(within(categories).getByRole("link", { name: /专项复习.*1 项/ }));
  expect(location.hash).toBe("#other-review-heading");
  expect(screen.getByRole("list", { name: "专项复习清单" })).toBeTruthy();
  expect(screen.queryByRole("searchbox")).toBeNull();
  const days = within(screen.getByRole("group", { name: "按日期查看复习量" })).getAllByRole("button");
  await user.click(days[1]);
  expect(screen.queryByRole("list", { name: "专项复习清单" })).toBeNull();
  expect(screen.getByText("初一，安心过年")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "复习预览" })).getByText("模拟卷 8")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  await user.click(screen.getByRole("button", { name: "回到今天" }));
  expect(document.activeElement).toBe(days[0]);
  expect(screen.getByRole("list", { name: "专项复习清单" })).toBeTruthy();
});

it("翻页、切换类别和搜索之后，未提交的换题依据仍在原来的笔记中", async () => {
  const user = userEvent.setup();
  render(<Outlook schedule={schedule} mode="available" panels={panels} />);
  const first = entries[0].title;
  await user.click(screen.getByText(first));
  await user.click(within(screen.getByText(first).closest("li")!).getByRole("button", { name: "新题做对" }));
  await user.type(screen.getByLabelText("判断依据"), "限定的是少数人");
  await user.click(screen.getByRole("button", { name: "下一页" }));
  expect(screen.queryByText(first)).toBeNull();
  expect(screen.getByText("5–6 / 6 项")).toBeTruthy();
  await user.click(screen.getByRole("link", { name: /专项复习/ }));
  await user.click(screen.getByRole("link", { name: /重点笔记/ }));
  expect(screen.getByText("5–6 / 6 项")).toBeTruthy();
  const box = screen.getByRole("searchbox");
  await user.type(box, "模拟卷７");
  expect(screen.getByText("没有找到匹配的笔记。")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /查看全部匹配/ }));
  expect(screen.getByText(entries[6].title)).toBeTruthy();
  await user.clear(box);
  await user.selectOptions(screen.getByRole("combobox", { name: "筛选复习笔记" }), "due");
  await user.click(screen.getByText(first));
  expect(screen.getByDisplayValue("限定的是少数人")).toBeTruthy();
  await user.click(screen.getByText(entries[1].title));
  expect(screen.getAllByDisplayValue("限定的是少数人")).toHaveLength(1);
});

it("回看未到期笔记，与练习回执使用相同的明日提醒", () => {
  render(<NoteLibrary notes={entries} today={today} mode="available" initialId={entries[7].id} />);
  expect(screen.getByText("第 3 轮 · 明天到期")).toBeTruthy();
  expect(screen.getByText("当前练习")).toBeTruthy();
  expect(screen.queryByText("这次表现如何？")).toBeNull();
});

it("从练习记录打开存档，优先定位该条，初一不可加入复习或提交自评", async () => {
  const user = userEvent.setup();
  render(<NoteLibrary notes={entries} today={tomorrow} mode="locked" initialId={entries[6].id} />);
  expect(screen.getByDisplayValue(/练习存档/)).toBeTruthy();
  expect(screen.getByText("当前练习")).toBeTruthy();
  await user.click(screen.getByText(entries[6].title));
  expect(screen.queryByRole("button", { name: "加入明日复习" })).toBeNull();
  await user.selectOptions(screen.getByRole("combobox"), "due");
  await user.click(screen.getByText(entries[0].title));
  expect(screen.queryByText("这次表现如何？")).toBeNull();
});

it("缩短队列后回到有效页，清单中的链接只对应当前显示的题", async () => {
  const user = userEvent.setup();
  const rows = entries.map(item => ({
    id: item.id, label: item.title, detail: "到期", action: { href: "/review/reading/" + item.id, name: item.title, text: "复做" },
  }));
  const { rerender } = render(<ReviewList rows={rows} label="阅读复做" />);
  expect(screen.getAllByRole("link")).toHaveLength(5);
  await user.click(screen.getByRole("button", { name: "下一页" }));
  expect(screen.getAllByRole("link")).toHaveLength(3);
  expect(screen.getByRole("link", { name: entries[5].title }).getAttribute("href")).toBe("/review/reading/id-5");
  rerender(<ReviewList rows={rows.slice(0, 1)} label="阅读复做" />);
  expect(screen.getByRole("link", { name: entries[0].title })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "下一页" })).toBeNull();
});
