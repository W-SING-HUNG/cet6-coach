import { expect, test } from "@playwright/test";
import { E2E_PLANNED_REVIEW_BASE_URL } from "./config";
import { attachErrorCollectors, expectNoHorizontalOverflow } from "./helpers";

test.use({ baseURL: E2E_PLANNED_REVIEW_BASE_URL, viewport: { width: 375, height: 812 } });

test("原创短课从练习进入，先答后讲，换题、刷新和进度统计保持一致", async ({ page }) => {
  const { pageErrors, consoleErrors } = attachErrorCollectors(page);
  await page.goto("/practice");
  await page.getByRole("link", { name: "全部短课" }).click();
  await expect(page.getByRole("heading", { name: "三分钟短课" })).toBeVisible();
  await expectNoHorizontalOverflow(page, "原创课目录");
  await page.getByRole("link", { name: /识破选项里多出来的结论/ }).click();
  const panel = page.getByRole("region", { name: "短课练习" });
  await expect(panel.getByText(/Only two of the eight/)).toBeVisible();
  await expect(panel.getByText(/正确答案/)).toHaveCount(0);
  await panel.getByRole("button", { name: /Most cafés/ }).click();
  await expect(panel.getByText(/most 要超过一半/)).toBeVisible();
  await expect(panel.locator("mark")).toHaveText("Only two of the eight");
  await expect(panel.getByText(/正确答案 B/)).toBeVisible();
  await expect(page.locator('[data-saved-mark="draw"]')).toBeVisible();
  const other = panel.locator("summary");
  // The disclosure chevron must have a box so its rotation is visible.
  await expect(other).toHaveCSS("display", "flex");
  await other.press("Enter");
  await expect(panel.locator("details[open]")).toHaveCount(1);
  await expectNoHorizontalOverflow(page, "单项错因");
  await page.reload();
  await expect(page.locator('[data-saved-mark="still"]')).toBeVisible();
  await panel.getByRole("button", { name: "换一句试试" }).click();
  await expect(panel.getByText(/A new filter/)).toBeVisible();
  await expect(panel.getByText(/most 要超过一半/)).toHaveCount(0);
  await panel.getByRole("button", { name: /Indoor recordings/ }).click();
  await expect(panel.getByText("本轮答对 1 / 2 题")).toBeVisible();
  await expect(panel.getByText(/起可复练/)).toBeVisible();
  await page.reload();
  await expect(panel.getByText("本轮答对 1 / 2 题")).toBeVisible();
  await expect(panel.getByRole("button", { name: /换一句/ })).toHaveCount(0);
  await page.goto("/progress");
  await page.getByRole("link", { name: "训练记录", exact: true }).click();
  await expect(page.getByRole("region", { name: "短课进度" })).toContainText("通过两轮复练 0 / 30 课");
  await expectNoHorizontalOverflow(page, "短课进度");
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("没有设备英文语音也能用原文练习，直接看讲解不计答对", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "speechSynthesis", { value: undefined }));
  await page.goto("/practice/coach/listening-pivot");
  const panel = page.getByRole("region", { name: "短课练习" });
  await expect(panel.getByText(/I wanted to go/)).toHaveCount(0);
  await panel.getByRole("button", { name: "播放英文" }).click();
  await expect(panel.getByText(/暂时找不到设备/)).toBeVisible();
  await panel.getByRole("button", { name: "展开原文" }).click();
  await expect(panel.getByText(/I wanted to go/)).toBeVisible();
  await panel.getByRole("button", { name: /没把握/ }).click();
  await expect(panel.getByText(/跟着示范找依据/)).toBeVisible();
  await panel.getByRole("button", { name: "再听一遍" }).click();
  await expect(panel.getByText(/暂时找不到设备/)).toBeVisible();
  await panel.getByRole("button", { name: "换一句试试" }).click();
  await panel.getByRole("button", { name: /没把握/ }).click();
  await expect(panel.getByText("本轮答对 0 / 2 题")).toBeVisible();
});

test("隔天复练连答两题后再揭晓，刷新不丢失两次选择", async ({ page }) => {
  const { pageErrors, consoleErrors } = attachErrorCollectors(page);
  await page.goto("/practice/coach/listening-detail");
  const panel = page.getByRole("region", { name: "短课练习" });
  await expect(panel.getByText(/两题都答完再看讲解/)).toBeVisible();
  await panel.getByRole("button", { name: "展开原文" }).click();
  await expect(panel.getByText(/The usual fee/)).toBeVisible();
  await panel.getByRole("button", { name: /十八英镑/ }).click();
  await expect(panel.getByText(/今天上午实际到货/)).toBeVisible();
  await expect(panel.getByText(/We ordered sixty/)).toHaveCount(0);
  await expect(panel.locator("mark")).toHaveCount(0);
  await page.reload();
  await expect(panel.getByText(/今天上午实际到货/)).toBeVisible();
  await expect(panel.getByText(/正确答案|答对了|Students pay/)).toHaveCount(0);
  await panel.getByRole("button", { name: /十六把/ }).click();
  await expect(panel.getByText("本轮答对 2 / 2 题")).toBeVisible();
  await expect(panel.locator("mark")).toHaveText("Students pay eighteen pounds");
  await page.reload();
  await panel.getByRole("button", { name: /第 2 题 · 答对/ }).click();
  await expect(panel.locator("mark")).toHaveText("only sixteen arrived");
  await expectNoHorizontalOverflow(page, "两题复练反馈");
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
