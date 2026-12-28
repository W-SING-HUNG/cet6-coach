import { test, expect } from "@playwright/test";
import { addDays, todayISO } from "@/lib/date";
import { attachErrorCollectors } from "./helpers";


test.describe("学习设置 · 保存 → 刷新 → 仍在", () => {
  /* 多项设置共用同一个已完成初诊的实例。 */
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto("/today");
      await page.waitForLoadState("networkidle");
      if (/\/today$/.test(new URL(page.url()).pathname)) return;

      /* ── onboarding ── */
      await expect(page.getByRole("heading", { name: "先确认三件事" })).toBeVisible();
      await page.getByRole("button", { name: /开始诊断|保存并进入诊断/ }).click();
      await expect(page).toHaveURL(/\/diagnostic$/, { timeout: 30_000 });

      /* ── diagnostic：逐题作答到最后一题 ── */
      for (let guard = 0; guard < 40; guard += 1) {
        const progressText = await page.getByText(/第 \d+ \/ \d+ 题/).first().textContent();
        const match = progressText?.match(/第 (\d+) \/ (\d+) 题/);
        if (!match) break;
        const current = Number(match[1]);
        const total = Number(match[2]);

        const isPending = (await page.getByText(/音频素材待补/).count()) > 0;
        if (!isPending) {
          const groups = page.locator("fieldset");
          const groupCount = await groups.count();
          if (groupCount > 0) {
            for (let index = 0; index < groupCount; index += 1) {
              const label = groups.nth(index).locator("label:has(input[type='radio'])").first();
              if ((await label.count()) === 0) continue;
              await label.click();
            }
          } else if ((await page.locator("textarea").count()) > 0) {
            await page.locator("textarea").fill(
              "A short but complete answer for the assessment, with a clear point and a reason.",
            );
          }
        }

        if (current >= total) break;
        await page.getByRole("button", { name: "下一题" }).click();
      }

      await page.getByRole("button", { name: "提交诊断" }).click();
      await expect(page).toHaveURL(/\/diagnostic\/result$/, { timeout: 60_000 });
    } finally {
      await context.close();
    }
  });

  test("考试目标保存后刷新仍在，且不会悄悄改掉学习时间", async ({ page }) => {
    const { pageErrors, consoleErrors } = attachErrorCollectors(page);

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();

    const goalSection = page.locator("section", { has: page.getByRole("heading", { name: "考试目标" }) });
    const preferences = page.locator("section", { has: page.getByRole("heading", { name: "常规可投入时间" }) });

    /* ── 记录学习时间的当前值，用于证明两组设置互相独立 ── */
    const weekday = preferences.getByRole("slider", { name: "工作日每天" });
    const weekdayBefore = await weekday.getAttribute("aria-valuenow");
    if (!weekdayBefore) throw new Error("缺少工作日时间");

    /* ── 确定了下一场考试后，可以恢复按日期备考 ── */
    const studyMode = goalSection.getByLabel("备考方式");
    const newExamDate = addDays(todayISO(), 120);
    const scoreInput = goalSection.locator('input[type="number"]');
    const scoreBefore = await scoreInput.inputValue();
    const newScore = scoreBefore === "620" ? "635" : "620";

    // 保存键在未修改时不可用 —— 这本身就是一条断言
    const saveGoal = goalSection.getByRole("button", { name: "保存目标" });
    await expect(saveGoal, "未修改时保存键应不可用").toBeDisabled();

    await studyMode.selectOption("exam");
    await goalSection.getByLabel("考试日期").fill(newExamDate);
    await scoreInput.fill(newScore);
    await expect(saveGoal, "修改后保存键应可用").toBeEnabled();
    await saveGoal.click();

    await expect(goalSection.getByText("考试目标已保存，今日计划已按新目标重建。")).toBeVisible({
      timeout: 30_000,
    });

    /* ── 刷新：值必须来自数据库，而不是客户端 state ── */
    await page.reload();
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
    const goalSectionAfter = page.locator("section", { has: page.getByRole("heading", { name: "考试目标" }) });
    await expect(
      goalSectionAfter.locator('input[type="number"]'),
      "刷新后目标分数应仍为新值 —— 否则保存没有落库",
    ).toHaveValue(newScore);

    await expect(goalSectionAfter.getByLabel("备考方式")).toHaveValue("exam");
    await expect(goalSectionAfter.getByLabel("考试日期")).toHaveValue(newExamDate);

    /* ── 学习时间没有被这次保存影响 ── */
    await expect(weekday, "改考试目标不应改动学习时间").toHaveAttribute("aria-valuenow", weekdayBefore);

    await goalSectionAfter.getByLabel("备考方式").selectOption("ongoing");
    await goalSectionAfter.getByRole("button", { name: "保存目标" }).click();
    await expect(goalSectionAfter.getByText("考试目标已保存，今日计划已按新目标重建。")).toBeVisible();
    await page.reload();
    await expect(goalSectionAfter.getByLabel("备考方式")).toHaveValue("ongoing");
    await expect(goalSectionAfter.getByLabel("考试日期")).toHaveCount(0);

    expect(pageErrors, `浏览器 pageerror：\n${pageErrors.join("\n")}`).toHaveLength(0);
    expect(consoleErrors, `浏览器 console error：\n${consoleErrors.join("\n")}`).toHaveLength(0);
  });

  test("常规学习时间保存后刷新仍在", async ({ page }) => {
    const { pageErrors, consoleErrors } = attachErrorCollectors(page);

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();

    const preferences = page.locator("section", { has: page.getByRole("heading", { name: "常规可投入时间" }) });
    const saveTimes = preferences.getByRole("button", { name: "保存时间" });
    await expect(saveTimes, "未修改时保存键应不可用").toBeDisabled();

    const weekday = preferences.getByRole("slider", { name: "工作日每天" });
    const weekend = preferences.getByRole("slider", { name: "周末每天" });
    const before = await weekday.getAttribute("aria-valuenow");
    const weekendBefore = await weekend.getAttribute("aria-valuenow");
    if (!before || !weekendBefore) throw new Error("常规时间未显示");
    await weekday.press(before === "0" ? "ArrowRight" : "ArrowLeft");
    await expect(saveTimes).toBeEnabled();
    await preferences.getByRole("button", { name: "撤销修改" }).click();
    await expect(weekday).toHaveAttribute("aria-valuenow", before);
    await expect(saveTimes).toBeDisabled();

    // 手输支持非整档分钟数。越界、空值和取消都不能写入。
    const edit = preferences.getByRole("button", { name: /工作日每天.*手动输入/ });
    const dialog = page.getByRole("dialog");
    const input = dialog.getByRole("textbox");
    const apply = dialog.getByRole("button", { name: "应用" });
    await edit.click();
    await expect(input).toHaveValue(before);
    for (const invalid of ["", "-1", "1.5", "601"]) {
      await input.fill(invalid);
      await expect(apply).toBeDisabled();
    }
    await input.fill("600");
    await expect(apply).toBeEnabled();
    await input.press("Escape");
    await expect(weekday).toHaveAttribute("aria-valuenow", before);
    await expect(saveTimes).toBeDisabled();
    const target = before === "77" ? "83" : "77";
    await edit.click();
    await input.fill(target);
    await apply.click();
    await expect(weekday).toHaveAttribute("aria-valuenow", target);
    await expect(saveTimes).toBeEnabled();
    await saveTimes.click();
    await expect(preferences.getByText("常规时间已保存，今日计划已重建。")).toBeVisible({ timeout: 30_000 });

    await page.reload();
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();

    await expect(weekday, "刷新后保留手输的精确分钟数").toHaveAttribute("aria-valuenow", target);
    await expect(weekend).toHaveAttribute("aria-valuenow", weekendBefore);

    expect(pageErrors, `浏览器 pageerror：\n${pageErrors.join("\n")}`).toHaveLength(0);
    expect(consoleErrors, `浏览器 console error：\n${consoleErrors.join("\n")}`).toHaveLength(0);
  });

  test("设置进入编辑和撤销时，刷新提醒与画面同步切换", async ({ page }) => {
    await page.goto("/settings");
    const name = page.getByLabel("考试名称");
    const original = await name.inputValue();
    // 在浏览器第一次观察到编辑状态变化时检查，避免等待下一帧掩盖时序问题。
    const watcher = await page.locator(".preference-grid").evaluateHandle((grid) => {
      const results: boolean[] = [];
      const observer = new MutationObserver(() => {
        results.push(!window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
      });
      observer.observe(grid, { subtree: true, attributeFilter: ["data-dirty"] });
      return { observer, results };
    });
    await name.fill(original === "寒假学习" ? "冬季学习" : "寒假学习");
    await page.getByRole("button", { name: "撤销修改" }).click();
    await expect(name).toHaveValue(original);
    const guarded = await watcher.evaluate(({ observer, results }) => {
      observer.disconnect();
      return results;
    });
    await watcher.dispose();
    expect(guarded).toEqual([true, false]);
  });

  test("单日休息可直接保存，离开前提醒一次，取消后保留另一组草稿", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings");
    const restDate = addDays(todayISO(), 11);
    const date = page.getByLabel("提前安排休息日期");
    const name = page.getByLabel("考试名称");
    const previousName = await name.inputValue();
    const save = page.getByRole("button", { name: "保存时间" });
    const remove = page.getByRole("button", { name: `移除 ${restDate} 的休息安排` });
    await name.fill("冬季学习");
    await page.getByRole("link", { name: "时间与休息日" }).click();
    await date.fill(restDate);
    await expect(save).toBeEnabled();
    await expect(page.getByText(/保存时间会包含这一天/)).toBeVisible();

    const prompts: string[] = [];
    page.on("dialog", async (dialog) => {
      prompts.push(dialog.message());
      // 意外的刷新提示也要记为失败，同时让导航完成并报告实际提示次数。
      if (dialog.type() === "beforeunload") return dialog.accept();
      await dialog.dismiss();
    });
    await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "今日" }).click();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("设置尚未保存");
    await expect(date).toHaveValue(restDate);
    await save.click();
    await expect(page.getByText("常规时间已保存，今日计划已重建。")).toBeVisible();
    await expect(name).toHaveValue("冬季学习");
    await expect(date).toHaveValue("");
    await expect(remove).toBeVisible();
    await expect(save).toBeDisabled();
    await page.getByRole("button", { name: "撤销修改" }).click();
    await expect(name).toHaveValue(previousName);
    await page.reload();
    await expect(remove).toBeVisible();
    await expect(name).toHaveValue(previousName);
    await date.fill(restDate);
    await expect(page.getByText("这一天已在休息安排中。")).toBeVisible();
    await expect(save).toBeDisabled();
    await remove.click();
    await expect(date).toHaveValue("");
    await save.click();
    await expect(page.getByText("常规时间已保存，今日计划已重建。")).toBeVisible();
    await page.reload();
    await expect(remove).toHaveCount(0);
    expect(prompts).toHaveLength(1);
  });

  test("可保存每周休息日并添加、移除单独的休息日期", async ({ page }) => {
    await page.goto("/settings");
    const section = page.locator("section", { has: page.getByRole("heading", { name: "常规可投入时间" }) });
    const weekly = section.getByLabel("每周固定休息");
    const initialWeekly = await weekly.inputValue();
    const updatedWeekly = initialWeekly === "3" ? "2" : "3";
    const restDate = addDays(todayISO(), 13);

    await weekly.selectOption(updatedWeekly);
    await section.getByLabel("提前安排休息日期").fill(restDate);
    await section.getByRole("button", { name: "添加", exact: true }).click();
    await section.getByRole("button", { name: "保存时间" }).click();
    await expect(section.getByText("常规时间已保存，今日计划已重建。")).toBeVisible();
    await page.reload();
    await expect(weekly).toHaveValue(updatedWeekly);
    const remove = section.getByRole("button", { name: `移除 ${restDate} 的休息安排` });
    await expect(remove).toBeVisible();

    await remove.click();
    await weekly.selectOption(initialWeekly);
    await section.getByRole("button", { name: "保存时间" }).click();
    await expect(section.getByText("常规时间已保存，今日计划已重建。")).toBeVisible();
    await page.reload();
    await expect(weekly).toHaveValue(initialWeekly);
    await expect(remove).toHaveCount(0);
  });

  test("非法目标分数被拒绝，且库里的旧值不被覆盖", async ({ page }) => {
    /*
     * 负向路径。目标分数的 schema 是 220–710，因此 100 一定被拒。
     *
     * ── 为什么要断言旧值不变，而不只是"出现错误文案" ──
     *
     * 一个只在前端拦住的实现会显示错误、但服务端仍可能已经写入了非法值；
     * 反过来，一个只在服务端拦住的实现可能不显示错误。两条一起断言才说明
     * "拒绝"这件事是完整的：既没有写入，也如实告诉了用户。
     *
     * ── 拒绝文案的判据必须是**本次出现的** ──
     *
     * 页面上本来就有静态提示「220 - 710」（那是 `Field` 的 hint）。用
     * `/220|710|无效|范围/` 去匹配会立刻命中那条静态提示，于是断言无论保存是否
     * 被拒都会通过 —— 一条永远为真的断言比没有断言更糟。
     *
     * 因此这里：先修改输入，再读取页面上**错误文案的区域**（`role="alert"`
     * 与两个状态 span），要求其中出现一段在点击前**不存在**的新文本。
     */
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();

    const goalSection = page.locator("section", { has: page.getByRole("heading", { name: "考试目标" }) });
    const scoreInput = goalSection.locator('input[type="number"]');
    const validBefore = await scoreInput.inputValue();

    const savedMessagesBefore = await goalSection.locator("span.text-danger, span.text-accent").allInnerTexts();

    // 绕过 min/max 属性直接置值，模拟真实用户手动输入越界数字
    await scoreInput.fill("100");
    await goalSection.getByRole("button", { name: "保存目标" }).click();

    /*
     * 断言拒绝发生了。两种可能都接受，但必须有其一：
     *   - 出现了一条点击前不存在的错误文案；或
     *   - 保存键变回不可用（客户端 schema 直接拦下，根本没发请求）。
     */
    await expect
      .poll(
        async () => {
          const spans = await goalSection.locator("span.text-danger").allInnerTexts();
          const fresh = spans.filter((text) => !savedMessagesBefore.includes(text) && text.trim() !== "");
          if (fresh.length > 0) return `message:${fresh.join("|")}`;
          const disabled = await goalSection.getByRole("button", { name: "保存目标" }).isDisabled();
          return disabled ? "disabled" : null;
        },
        { timeout: 30_000, message: "越界的目标分数必须被拒绝（出现新的错误文案，或保存键不可用）" },
      )
      .not.toBeNull();

    await page.reload();
    await expect(page.getByRole("heading", { name: "设置" })).toBeVisible();
    const goalSectionAfter = page.locator("section", { has: page.getByRole("heading", { name: "考试目标" }) });
    await expect(
      goalSectionAfter.locator('input[type="number"]'),
      "被拒绝的值不得写入数据库：刷新后应仍是原来的合法值",
    ).toHaveValue(validBefore);
  });
});
