import { expect, test } from "@playwright/test";
import { addDays } from "@/lib/date";
import { E2E_PLANNED_REVIEW_BASE_URL } from "./config";
import { attachErrorCollectors, expectNoHorizontalOverflow } from "./helpers";

test.use({ baseURL: E2E_PLANNED_REVIEW_BASE_URL, viewport: { width: 390, height: 844 } });

test("寒假强化预约、改考期、四周阅读休息和整卷登记均能跨刷新保留", async ({ page }) => {
  const { pageErrors, consoleErrors } = attachErrorCollectors(page);

  const mode = page.getByLabel("备考方式");
  const setExamDate = async (examDate: string | null) => {
    await page.goto("/settings");
    if (!examDate && await mode.inputValue() === "ongoing") return;
    await mode.selectOption(examDate ? "exam" : "ongoing");
    if (examDate) await page.getByLabel("考试日期").fill(examDate);
    await page.getByRole("button", { name: "保存目标" }).click();
    await expect(page.getByText(/考试目标已保存/)).toBeVisible();
  };
  // 夹具设置的考试日可能正是今天。先检查完整的强化计划。
  await setExamDate(null);
  const score = page.locator("#study-goal-score");
  const priorScore = await score.inputValue();
  await page.getByRole("button", { name: "600+ 冲刺" }).click();
  await expect(score).toHaveValue("600");
  if (priorScore !== "600") {
    await page.getByRole("button", { name: "保存目标" }).click();
    await expect(page.getByText(/考试目标已保存/)).toBeVisible();
  }

  const planLink = page.getByRole("link", { name: /阶段计划/ });
  await page.goto("/today");
  await planLink.click();
  await expect(page).toHaveURL(/\/plan$/);
  await expect(page.getByRole("heading", { name: "六级阶段计划" })).toBeVisible();
  const startDate = page.getByLabel("开始日期");
  const startOn = await startDate.getAttribute("min");
  if (!startOn) throw new Error("开始日期缺少当天的最早可选日期。");
  const intensive = page.getByRole("radio", { name: "寒假强化" });
  const dailyMinutes = page.getByLabel("每日学习时间");
  const startButton = page.getByRole("button", { name: "开始本轮计划" });
  const plannedStart = addDays(startOn, 14);
  const plannedEnd = addDays(plannedStart, 41);
  await expect(intensive).toBeChecked();
  const preview = page.getByRole("group", { name: "计划预览" });
  const calendar = page.getByRole("region", { name: "学习日历预览" });
  const stages = page.getByRole("region", { name: "本轮怎么练" });
  await page.getByRole("button", { name: "预览安排" }).click();
  await expect(preview.getByRole("button", { name: "学习日历" })).toBeFocused();
  await expect(calendar).toBeVisible();
  await expect(preview.getByRole("button", { pressed: true })).toHaveText("学习日历");
  await calendar.locator("button[data-day]").first().press("End");
  await expect(calendar.locator("button[data-day]").last()).toBeFocused();
  await calendar.locator("button[data-day]").last().press("Home");
  await expect(calendar.locator("button[data-day]").first()).toBeFocused();
  await preview.getByRole("button", { name: "阶段目标" }).click();
  await expect(calendar).toBeHidden();
  await stages.locator("summary").first().click();
  await expect(stages.locator("details[open] p")).toBeVisible();
  await preview.getByRole("button", { name: "整卷安排" }).click();
  await expect(stages).toBeHidden();
  await expect(page.getByRole("region", { name: "整卷安排" })).toContainText("听力 23/25 · 阅读 27/30");
  await expect(dailyMinutes).toHaveValue("180");
  await dailyMinutes.selectOption("150");
  await startDate.fill(plannedStart);
  await expect(page.getByText(/150 分钟学习日示例/)).toBeVisible();
  await expect(page.getByText(/还需准备 4 套/)).toBeVisible();
  await expect(page.locator(`time[datetime="${plannedEnd}"]`)).toBeVisible();
  await expectNoHorizontalOverflow(page, "寒假强化预览");
  await startButton.click();
  const upcoming = page.getByRole("region", { name: "等待开始" });
  await expect(upcoming.locator(`time[datetime="${plannedEnd}"]`)).toBeVisible();
  await page.reload();
  await expect(upcoming.locator(`time[datetime="${plannedStart}"]`)).toBeVisible();
  await expect(upcoming.locator(`time[datetime="${plannedEnd}"]`)).toBeVisible();
  // 预约后只改单日预算，保存和恢复均需跨刷新生效。选择列表里已经排除春节初一。
  const dayTime = page.locator("#day-time");
  await dayTime.locator("summary").click();
  const budget = dayTime.getByLabel("可用时间（分钟）");
  const adjustedDate = await dayTime.getByLabel("选择日期").inputValue();
  await budget.fill("73");
  await dayTime.getByRole("button", { name: "保存这一天" }).click();
  await expect(dayTime.getByText(/已设为73 分钟/)).toBeVisible();
  await expectNoHorizontalOverflow(page, "单日时长预设");
  await page.reload();
  await dayTime.locator("summary").click();
  await expect(dayTime.getByLabel("选择日期")).toHaveValue(adjustedDate);
  await expect(budget).toHaveValue("73");
  await dayTime.getByRole("button", { name: "恢复原安排" }).click();
  await expect(dayTime.getByText(/已恢复原安排/)).toBeVisible();
  await page.reload();
  await expect(dayTime.locator("summary")).not.toContainText("已调整");
  await page.getByText("调整开始日期", { exact: true }).click();
  await expect(intensive).toBeChecked();
  await expect(dailyMinutes).toHaveValue("150");

  // 考期早于预约时，系统应先暂停。切回长期备考后，改为四周阅读。
  await setExamDate(addDays(startOn, 7));
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "原定的开始日期已赶不上考期" })).toBeVisible();
  await setExamDate(null);
  await page.goto("/today");
  await planLink.click();
  await page.getByRole("radio", { name: "四周阅读" }).check();
  await startDate.fill(startOn);
  const endOn = addDays(startOn, 27);
  await expect(page.locator(`time[datetime="${endOn}"]`)).toBeVisible();
  await startButton.click();

  const currentCycle = page.getByRole("region", { name: "本轮进行中" });
  const checkDates = async () => {
    await expect(currentCycle.locator(`time[datetime="${startOn}"]`)).toBeVisible();
    await expect(currentCycle.locator(`time[datetime="${endOn}"]`)).toBeVisible();
  };
  await checkDates();
  await page.reload();
  await checkDates();
  await expectNoHorizontalOverflow(page, "四周阶段计划");

  await page.goto("/today");
  // 已经交过作业时，按钮文案会随当日完成情况变化。
  await page.getByRole("button", { name: /^(今天没时间|今天就到这里)$/ }).click();
  await expect(page.getByRole("heading", { name: "今天休息" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "今天休息" })).toBeVisible();

  await page.goto("/progress");
  await planLink.click();
  await expect(page).toHaveURL(/\/plan$/);
  await checkDates();
  await expect(currentCycle.getByText(/今天休息/)).toBeVisible();
  // 休息后录入考期。先确认完整周期与考试之间的空档，再把截止日压缩到考前一天。
  for (const examOffset of [31, 12]) {
    await setExamDate(addDays(startOn, examOffset));
    await page.goto("/plan");
    const deadline = addDays(startOn, Math.min(27, examOffset - 1));
    await expect(currentCycle.locator(`time[datetime="${deadline}"]`)).toBeVisible();
    await expect(currentCycle.getByText(examOffset === 31 ? /考前还剩 3 个完整自然日/ : /本轮排到考前一天/)).toBeVisible();
    await expect(currentCycle.getByText(/今天休息/)).toBeVisible();
  }

  // 先解除当天的临时休息，再用今天的考试将四周计划截到昨天。
  // 在同一夹具中开启另一轮，不能把旧计划的期限或时长套用到强化计划上。
  await page.goto("/today");
  await page.getByRole("button", { name: "恢复常规时间" }).click();
  await expect(page.getByRole("heading", { name: "今天休息" })).toBeHidden();
  await setExamDate(startOn);
  await setExamDate(null);
  await page.goto("/plan");
  await intensive.check();
  await startDate.fill(startOn);
  await expect(dailyMinutes).toHaveValue("180");
  await startButton.click();
  const intensiveEnd = addDays(startOn, 41);
  await expect(currentCycle.locator(`time[datetime="${intensiveEnd}"]`)).toBeVisible();
  const details = page.getByRole("group", { name: "本轮计划详情" });
  const activeStages = page.getByRole("region", { name: "阶段目标与进度" });
  const mocks = page.getByRole("region", { name: "整卷安排" });
  await expect(activeStages).toBeVisible();
  await expect(mocks).toBeHidden();
  await details.getByRole("button", { name: "整卷安排" }).click();
  await expect(mocks).toBeVisible();
  await expect(activeStages).toBeHidden();
  await details.getByRole("button", { name: "开学后" }).click();
  await expect(mocks).toBeHidden();
  await expect(page.getByRole("region", { name: "开学后怎么练" })).toBeVisible();
  await expectNoHorizontalOverflow(page, "已开启的强化计划");
  await page.getByRole("link", { name: "登记与核对整卷" }).click();
  await expect(page).toHaveURL(/\/plan\/mocks$/);
  const log = page.locator("#mock-log");
  const criteria = page.getByRole("region", { name: "整卷验收标准" });
  await expect(criteria).toContainText("听力至少答对23 / 25");
  await expect(criteria).toContainText("阅读至少答对27 / 30");
  await expect(criteria).toContainText("120–130");
  const paper = "寒假自测样卷甲";
  await log.getByRole("button", { name: "登记整卷" }).click();
  await log.getByLabel("试卷名称").fill(paper);
  await log.getByLabel("实际用时（分钟）").fill("130");
  await log.getByLabel("听力答对题数").fill("21");
  await log.getByLabel("阅读答对题数").fill("26");
  await log.getByLabel(/首次接触这份试卷/).check();
  await log.getByLabel(/全程按考试要求/).check();
  await log.getByLabel(/作文已复核/).check();
  await log.getByLabel(/翻译已复核/).check();
  await log.getByRole("button", { name: "保存整卷记录" }).click();
  const savedPaper = log.getByRole("heading", { name: paper });
  await expect(savedPaper).toBeVisible();
  await page.reload();
  await expect(savedPaper).toBeVisible();
  await expect(log.getByRole("listitem").getByText(/听力 21\/25/)).toBeVisible();
  await expect(log.getByText(/阅读 26\/30/)).toBeVisible();
  await expect(log.getByText(/听力还差 2 题，阅读还差 1 题/)).toBeVisible();
  // 开始日的单次好成绩只能当作前期练习，不能让学习者误以为已经通过验收。
  await expect(log.getByText(/前期练习/)).toBeVisible();
  await expect(log.getByText(/最近两份中单卷达标 0\/2/)).toBeVisible();
  await expectNoHorizontalOverflow(page, "寒假整卷登记");

  const proof = log.getByRole("region", { name: "训练建议的依据" });
  await expect(proof).toContainText("单次线索");
  await expect(proof).toContainText("训练线 23/25");
  await proof.getByText("为什么这样安排？").click();
  await expect(proof.getByText(/题型分值不同/)).toBeVisible();
  await expectNoHorizontalOverflow(page, "整卷建议依据");

  // 低用时会撤回专项建议，订正并刷新后恢复。练习日期和题数始终保留。
  for (const elapsed of ["30", "130"]) {
    await log.getByRole("button", { name: /订正 .* 的记录/ }).click();
    await log.getByLabel("实际用时（分钟）").fill(elapsed);
    await log.getByRole("button", { name: "保存订正" }).click();
    const expected = elapsed === "30" ? "这份卷只用于复盘" : "单次线索";
    await expect(proof).toContainText(expected);
    await page.reload();
    await expect(proof).toContainText(expected);
    await expect(log.getByRole("listitem")).toHaveCount(1);
    await expect(log.getByRole("listitem")).toContainText("听力 21/25");
    if (elapsed === "30") await expect(proof).not.toContainText("听力还差");
  }

  // 除夕的强化计划默认休息。其余学习日临时改为休息，整卷记录仍应保留。
  await page.goto("/today");
  const rest = page.getByRole("heading", { name: "今天休息" });
  if (!await rest.isVisible()) {
    const correction = page.getByRole("listitem").filter({ hasText: "整卷复盘与订正" });
    await correction.getByRole("link", { name: "开始" }).click();
    await page.getByRole("button", { name: "开始计时" }).click();
    await expect(page.getByRole("button", { name: "暂停" })).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "暂停" }).click();
    await page.getByLabel("实际用时（分钟）").fill("20");
    await page.getByLabel("这次学到了什么，或哪里做错了？").fill("转折词出现后漏掉了结论");
    await page.reload();
    await expect(page.getByLabel("实际用时（分钟）")).toHaveValue("20");
    await expect(page.getByLabel("这次学到了什么，或哪里做错了？")).toHaveValue("转折词出现后漏掉了结论");
    await page.getByLabel("下次怎么做？").fill("复听时专门记录转折后的第一句话");
    await page.getByRole("button", { name: "保存练习记录" }).click();
    await expect(page).toHaveURL(/\/today$/);
    await correction.getByRole("link", { name: "回看记录" }).click();
    await expect(page.getByText(/复听时专门记录/)).toBeVisible();
    await page.goto("/progress");
    await page.getByRole("link", { name: "训练记录", exact: true }).click();
    await expect(page.getByRole("region", { name: "强化复盘笔记" }).getByText("整卷复盘与订正")).toBeVisible();
    await page.goto("/today");
    await page.getByRole("button", { name: /^(今天没时间|今天就到这里)$/ }).click();
    await expect(rest).toBeVisible();
  }
  await page.goto("/plan");
  await expect(currentCycle.getByText(/今天休息/)).toBeVisible();
  await expect(currentCycle.locator(`time[datetime="${intensiveEnd}"]`)).toBeVisible();
  await page.getByRole("link", { name: "登记与核对整卷" }).click();
  await expect(savedPaper).toBeVisible();
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
