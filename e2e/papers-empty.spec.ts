import { test, expect } from "@playwright/test";
import { attachErrorCollectors, expectNoHorizontalOverflow, chooseFirstOptionPerGroup, hasChoices, hasTextarea, SAMPLE_ESSAY, shot } from "./helpers";
import { E2E_EMPTY_BASE_URL } from "./config";


const EMPTY = E2E_EMPTY_BASE_URL;

/** 在空库实例上完成 onboarding + 诊断，否则 /practice 会重定向。 */
async function onboardOnEmptyInstance(page: import("@playwright/test").Page): Promise<void> {
  await page.goto(`${EMPTY}/`);
  await page.waitForLoadState("networkidle");

  if (page.url().includes("/onboarding")) {
    await expect(page.getByRole("radio", { name: "先学习，日期待定" })).toBeChecked();
    await page.getByRole("button", { name: "开始诊断" }).click();
    await expect(page).toHaveURL(/\/diagnostic$/, { timeout: 30_000 });

    for (let guard = 0; guard < 40; guard += 1) {
      const progressText = await page.getByText(/第 \d+ \/ \d+ 题/).first().textContent();
      const match = progressText?.match(/第 (\d+) \/ (\d+) 题/);
      if (!match) break;
      const current = Number(match[1]);
      const total = Number(match[2]);

      const isPending = (await page.getByText(/音频素材待补/).count()) > 0;
      if (!isPending) {
        if (await hasChoices(page)) await chooseFirstOptionPerGroup(page);
        else if (await hasTextarea(page)) await page.locator("textarea").fill(SAMPLE_ESSAY);
      }

      if (current >= total) break;
      await page.getByRole("button", { name: "下一题" }).click();
    }

    await page.getByRole("button", { name: "提交诊断" }).click();
    await expect(page).toHaveURL(/\/diagnostic\/result$/, { timeout: 60_000 });
  }
}

test.describe("空私有内容库：诚实的空状态", () => {
  test("真题库显示空状态、说明内容目录位置，且不出现任何伪造试卷", async ({ page }) => {
    const { pageErrors, consoleErrors } = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await onboardOnEmptyInstance(page);

    await page.goto(`${EMPTY}/practice/papers`);
    await page.waitForLoadState("networkidle");

    await expect(page.locator("h1").first()).toContainText("真题库");
    await expect(page.getByText("还没有导入任何试卷")).toBeVisible();
    // 说明纸质卷可以直接练，在线答题需先导入。默认收起命令行步骤。
    await expect(page.getByText("纸质卷可以直接练。在线答题需先导入试卷包。")).toBeVisible();
    await expect(page.getByText("pnpm content:validate")).toBeHidden();
    // 必须给出可操作的下一步与目录位置
    await page.getByText("查看试卷包导入步骤").click();
    await expect(page.getByText("pnpm content:validate")).toBeVisible();
    await expect(page.getByText("pnpm content:import", { exact: true })).toBeVisible();
    await expect(page.getByText("pnpm content:import --commit", { exact: true })).toBeVisible();
    const emptyStateText = await page.locator("body").innerText();
    // ① 产品级指引：内容根下的固定子路径。
    await expect(page.getByText(/cet6[\\/]?papers|private-content/).first()).toBeVisible();
    // ② 一个绝对路径都不许有。
    expect(emptyStateText, "空状态不得渲染 Windows 盘符绝对路径").not.toMatch(/[A-Za-z]:\\[^\s]+/);
    expect(emptyStateText, "空状态不得渲染 POSIX 用户主目录路径").not.toMatch(/\/(?:home|Users)\/[^\s]+/);
    expect(emptyStateText, "空状态不得渲染 UNC 路径").not.toMatch(/\\\\[^\s]+/);
    // ③ 本实例真实内容根的目录名不得出现（它是临时目录，名字随机）。
    //    这一条证明"配置值没有直传"，而不只是"我们选了不渲染它"。
    expect(emptyStateText).not.toContain("empty-content");
    await expect(page.getByText("docs/past-paper-package.md")).toBeVisible();

    // 关键断言：不得出现任何被当作真题展示的内容
    const body = await page.locator("body").innerText();
    expect(body, "空库不得出现伪造的试卷标题").not.toMatch(/\d{4} 年 \d+ 月/);
    expect(body).not.toContain("打开试卷");
    // 来源徽标级别的检查：页面上不存在标为"历年真题"的试卷。
    // 用 exact 匹配，避免误伤底部策略说明里的"训练内容优先使用真实历年真题"这句话
    // —— 那是产品声明，不是伪造的试卷。
    expect(await page.getByText("历年真题", { exact: true }).count()).toBe(0);
    expect(await page.getByText("测试夹具", { exact: true }).count()).toBe(0);
    // 没有任何指向试卷详情的链接
    expect(await page.locator('a[href^="/practice/papers/"]').count()).toBe(0);
    // 不得出现计数为 0 之外的筛选控件（空库不展示筛选）
    expect(await page.getByText("模考保留", { exact: true }).count()).toBe(0);
    expect(await page.getByText("训练池", { exact: true }).count()).toBe(0);

    await expectNoHorizontalOverflow(page, "empty papers desktop");
    await shot(page, "papers-empty-desktop");

    expect(pageErrors, pageErrors.join("\n")).toHaveLength(0);
    expect(consoleErrors, consoleErrors.join("\n")).toHaveLength(0);
  });

  test("移动端空状态同样清晰且无横向溢出", async ({ page }) => {
    const { pageErrors, consoleErrors } = attachErrorCollectors(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto(`${EMPTY}/practice/papers`);
    await page.waitForLoadState("networkidle");

    await expect(page.locator("h1").first()).toContainText("真题库");
    await expect(page.getByText("还没有导入任何试卷")).toBeVisible();
    await expectNoHorizontalOverflow(page, "empty papers mobile");
    await shot(page, "papers-empty-mobile");

    expect(pageErrors, pageErrors.join("\n")).toHaveLength(0);
    expect(consoleErrors, consoleErrors.join("\n")).toHaveLength(0);
  });

  test("Practice 页在空库时如实说明需要自行导入，而不是显示 0 份并无解释", async ({ page }) => {
    const { pageErrors, consoleErrors } = attachErrorCollectors(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(`${EMPTY}/practice`);
    await page.waitForLoadState("networkidle");
    await expect(page.locator("h1").first()).toContainText("练习");

    const librarySection = page.locator("section", { hasText: "真题库" }).first();
    await expect(librarySection).toBeVisible();
    await expect(librarySection).toContainText("还没有导入真题");
    await expect(librarySection).toContainText("0 份");

    // 不得暗示已有真题
    const text = await librarySection.innerText();
    expect(text).not.toContain("已导入");

    expect(pageErrors, pageErrors.join("\n")).toHaveLength(0);
    expect(consoleErrors, consoleErrors.join("\n")).toHaveLength(0);
  });

  test("空库时直接访问不存在的试卷返回 404，而不是空壳页面", async ({ page }) => {
    const response = await page.goto(`${EMPTY}/practice/papers/fixture-does-not-exist`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "页面不存在" })).toBeVisible();
    const back = page.getByRole("link", { name: "回到今日计划" });
    await expect(back).toHaveAttribute("href", "/today");
    await back.click();
    await expect(page).toHaveURL(`${EMPTY}/today`);
    await expect(page.locator(".today-view")).toBeVisible();
  });
});
