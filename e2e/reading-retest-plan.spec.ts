import { expect, test } from "@playwright/test";
import { E2E_PLANNED_REVIEW_BASE_URL } from "./config";
import { attachErrorCollectors, expectNoHorizontalOverflow } from "./helpers";

test.use({ baseURL: E2E_PLANNED_REVIEW_BASE_URL });

test("今日只安排预算内的阅读错题，逐题反馈后回到下一项练习", async ({ page }) => {
  const { pageErrors, consoleErrors } = attachErrorCollectors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/review");
  const dueReviewLinks = page.getByRole("region", { name: "到期的阅读错题" }).getByRole("link", { name: /^复做 / });
  await expect(dueReviewLinks).toHaveCount(3);

  await page.goto("/today");
  const completedTasks = page.getByRole("progressbar", { name: "今日任务完成进度" });
  await expect(completedTasks).toHaveText(/^已完成 0 \/ \d+$/);
  const nextAction = page.getByRole("region", { name: "接下来做什么" });
  const plannedReview = nextAction.locator('a[href^="/review?taskId="]');
  await expect(plannedReview).toBeVisible();
  await plannedReview.click();
  await expect(page.getByRole("heading", { name: "今日阅读复做" })).toBeVisible();
  const planReviewUrl = page.url();
  const taskId = new URL(planReviewUrl).searchParams.get("taskId");
  expect(taskId).toBeTruthy();
  await expect(page.getByText(/今日安排 2 题 · 已做 0 题 · 全组预计 6 分钟/)).toBeVisible();
  await expectNoHorizontalOverflow(page, "planned review at 390px");
  await page.getByRole("link", { name: "开始今日复做" }).click();
  await expect(page.getByText("今日已做 0/2 题")).toBeVisible();
  const firstQuestion = new URL(page.url());
  expect(firstQuestion.searchParams.get("taskId")).toBe(taskId);

  await expect(page.getByText("回原文找依据")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "提交复做" })).toBeDisabled();
  await page.getByRole("radio").first().check();
  await page.getByRole("tab", { name: "查看原文" }).click();
  await expect(page.getByRole("region", { name: "阅读材料" })).toBeVisible();
  await expect(page.getByRole("region", { name: "作答区" })).toBeHidden();
  await page.getByRole("tab", { name: "作答" }).click();
  await expect(page.getByRole("radio").first()).toBeChecked();
  await page.getByRole("button", { name: "提交复做" }).click();
  await expect(page.getByRole("heading", { name: /这次答[对错]了/ })).toBeFocused();
  await expect(page.getByText(/可以再次复做/)).toBeVisible();
  await expect(page.getByText(/夹具解析/)).toBeVisible();
  await page.getByText("回原文找依据").click();
  await expect(page.getByText(/先用题干|核对选项的主体|这么强的限定/)).toBeVisible();
  await expectNoHorizontalOverflow(page, "reading guide at 390px");
  await page.getByRole("link", { name: "做下一题" }).click();
  await expect(page.getByText("今日已做 1/2 题")).toBeVisible();
  const secondQuestion = new URL(page.url());
  expect(secondQuestion.pathname).not.toBe(firstQuestion.pathname);
  expect(secondQuestion.searchParams.get("taskId")).toBe(taskId);
  await expectNoHorizontalOverflow(page, "review question at 390px");

  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: "提交复做" }).click();
  await expect(page.getByText("正确答案")).toBeVisible();
  await expect(page.getByText("今日安排的阅读复做已完成。")).toBeVisible();
  await page.getByRole("link", { name: "回到今日计划" }).click();
  await expect(completedTasks).toHaveText(/^已完成 1 \/ \d+$/);
  await expect(nextAction.locator('a[href*="/train/"]')).toBeVisible();
  await page.reload();
  await expect(completedTasks).toHaveText(/^已完成 1 \/ \d+$/);

  await page.getByRole("button", { name: "今天就到这里" }).click();
  await expect(nextAction.getByRole("heading", { name: "今天休息" })).toBeVisible();
  await page.reload();
  await expect(nextAction.getByRole("heading", { name: "今天休息" })).toBeVisible();
  await expect(completedTasks).toHaveText("已完成 1 / 1");
  await expect(completedTasks).toHaveAttribute("aria-valuenow", "1");
  await expect(completedTasks).toHaveAttribute("aria-valuemax", "1");
  await page.getByRole("button", { name: "恢复常规时间" }).click();
  await expect(nextAction.locator('a[href*="/train/"]')).toBeVisible();
  await expect(completedTasks).toHaveText(/^已完成 1 \/ \d+$/);

  await page.goto(planReviewUrl);
  await expect(page.getByText("今日阅读复做已完成")).toBeVisible();
  await page.goto("/review");
  await expect(dueReviewLinks).toHaveCount(1);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
