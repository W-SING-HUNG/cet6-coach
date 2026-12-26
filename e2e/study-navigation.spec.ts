import { expect, test } from "@playwright/test";
import { E2E_PLANNED_REVIEW_BASE_URL } from "./config";
import { expectNoHorizontalOverflow } from "./helpers";

test.use({ baseURL: E2E_PLANNED_REVIEW_BASE_URL });

test("用键盘查找短课，关闭后回到入口，重新搜索能直达休息日", async ({ page }) => {
  await page.goto("/today");
  const trigger = page.getByRole("button", { name: "查找功能和短课" });
  const search = page.getByRole("searchbox");
  const dialog = page.getByRole("dialog");
  await trigger.click();
  await expect(search).toBeFocused();
  await search.fill("识破选项");
  const lesson = dialog.getByRole("link", { name: /识破选项里多出来的结论/ });
  await expect(lesson).toHaveAttribute("href", "/practice/coach/reading-scope");
  await search.press("ArrowDown");
  await expect(lesson).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(search).toHaveValue("");
  await search.fill("休息日");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/settings#time-preferences$/);
  await expect(page.locator("#time-preferences")).toBeInViewport();
  await expect(dialog).toHaveCount(0);
});

test("窄屏上可以查找讲义、切换复习日期，保留日期选择状态", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/review");
  const days = page.getByRole("group", { name: "按日期查看复习量" }).getByRole("button");
  await expect(days).toHaveCount(7);
  await days.last().click();
  await expect(days.last()).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "查找功能和短课" }).click();
  const search = page.getByRole("searchbox");
  await search.fill("无此课程");
  await expect(page.getByRole("dialog")).toContainText("没有匹配项");
  await search.fill("瑞斯拜");
  await expect(page.getByRole("dialog").getByRole("link")).toHaveAttribute("href", "/practice/courses");
  await expectNoHorizontalOverflow(page, "查找课程");
  await page.getByRole("button", { name: "关闭查找" }).click();
  await expect(days.last()).toHaveAttribute("aria-pressed", "true");
  await expectNoHorizontalOverflow(page, "复习日历");
});
