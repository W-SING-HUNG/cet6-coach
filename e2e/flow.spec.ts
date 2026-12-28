import { test, expect } from "@playwright/test";
import { CET6_EXAM_DATE } from "@/domain/exam-facts";
import {
  SAMPLE_ESSAY,
  attachErrorCollectors,
  chooseFirstOptionPerGroup,
  choosePracticeOnWeeklyRest,
  expectNoHorizontalOverflow,
  hasChoices,
  hasTextarea,
  shot,
} from "./helpers";

/**
 * 关键用户路径 · 真实浏览器端到端验证。
 *
 * 全部通过 UI 操作完成，不直接调用 service / repository 完成业务状态。
 *
 * 数据隔离说明：
 * 本 spec 与 responsive / pwa 共用同一份**独立** E2E 数据库（见 e2e/config.ts），
 * 与日常开发库 data/cet6.db 完全隔离。Playwright 按文件顺序串行执行，
 * 本文件先跑（建立 onboarding + 诊断 + 完成任务），后续文件在此基础上验证布局与 PWA。
 * 单一 chromium project，viewport 在测试内部显式设定 —— 避免两个 project
 * 争用同一份状态而产生与布局无关的假失败。
 */

test.describe("关键路径：onboarding → diagnostic → result → Today → 提交任务 → reload", () => {
  test("完整流程真实可用", async ({ page }) => {
    const { pageErrors, consoleErrors } = attachErrorCollectors(page);

    // ---------------------------------------------------------------- landing
    await page.goto("/");
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole("heading", { name: "先确认三件事" })).toBeVisible();

    // ---------------------------------------------------------------- onboarding
    // 未选定考期的学习者可从长期备考开始，设置考期时需要主动填写日期。
    const longTermMode = page.getByRole("radio", { name: "先学习，日期待定" });
    await expect(longTermMode).toBeChecked();
    await expect(page.locator("#examDate")).toHaveCount(0);
    await page.getByRole("radio", { name: "已确定考试日期" }).check();
    await expect(page.locator("#examDate")).toHaveValue("");
    await expect(page.locator("#examDate")).toHaveAttribute("required", "");
    await longTermMode.check();
    // 中性默认值：不是本项目第一位使用者的私人目标分（曾硬编码为 550）。
    await expect(page.locator("#targetScore")).toHaveValue("500");
    await page.getByRole("button", { name: "600+ 冲刺" }).click();
    await expect(page.locator("#targetScore")).toHaveValue("600");
    await expect(page.getByText(/听力 23.*阅读 27/)).toBeVisible();
    await page.locator("#targetScore").fill("500");

    const weekday = page.getByRole("slider", { name: "工作日每天" });
    const weekend = page.getByRole("slider", { name: "周末每天" });
    await expect(weekday).toHaveAttribute("aria-valuenow", "60");
    await expect(weekend).toHaveAttribute("aria-valuenow", "120");
    await expect(page.getByText("每周约 7 小时", { exact: true })).toBeVisible();
    const rest = page.getByRole("combobox", { name: "每周固定休息" });
    await expect(rest).toHaveValue("0");
    await rest.selectOption("3");
    await expect(page.getByText("每周约 8 小时", { exact: true })).toBeVisible();
    await rest.selectOption("");
    await expect(page.getByText("每周约 9 小时", { exact: true })).toBeVisible();
    await rest.selectOption("0");
    await expect(page.getByText("每周约 7 小时", { exact: true })).toBeVisible();

    // 直接拖动滑杆，检查另一项保持不变。默认周日休息，只计一次周末时长。
    const box = await page.locator("[data-study-slider]").filter({ has: weekday }).boundingBox();
    if (!box) throw new Error("未找到工作日滑杆");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 3, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 6 });
    await page.mouse.up();
    await expect(weekday).toHaveAttribute("aria-valuenow", "90");
    await expect(weekday).toHaveAttribute("aria-valuetext", "1 小时 30 分钟");
    await expect(weekend).toHaveAttribute("aria-valuenow", "120");
    await expect(page.getByText("每周约 9 小时 30 分钟")).toBeVisible();
    await weekday.press("Home");
    await expect(weekday).toHaveAttribute("aria-valuetext", "休息");
    await weekday.press("ArrowRight");
    await expect(weekday).toHaveAttribute("aria-valuenow", "5");
    await weekday.press("PageUp");
    await weekday.press("ArrowRight");
    await expect(weekday).toHaveAttribute("aria-valuenow", "60");

    // 在首次设置的外层表单中，手输回车只确认时长，不能直接进入诊断。
    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: /周末每天.*手动输入/ }).click();
    await dialog.getByRole("textbox").fill("130");
    await dialog.getByRole("textbox").press("Enter");
    await expect(weekend).toHaveAttribute("aria-valuenow", "130");
    await expect(page).toHaveURL(/\/onboarding$/);
    await weekend.press("ArrowLeft");
    await weekend.press("ArrowLeft");
    await expect(weekend).toHaveAttribute("aria-valuenow", "120");

    await shot(page, "flow-01-onboarding");
    await expectNoHorizontalOverflow(page, "onboarding");

    await page.getByRole("button", { name: "开始诊断" }).click();
    await expect(page).toHaveURL(/\/diagnostic$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "能力诊断" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "diagnostic");

    // ---------------------------------------------------------------- diagnostic
    // 先从手机答题卡进入阅读。原文和选项各占一屏，切回时仍在刚读到的位置。
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 667 });
    await page.getByRole("button", { name: "答题卡" }).click();
    const picker = page.getByRole("dialog", { name: "答题卡" });
    await expect(picker).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(picker).toBeHidden();
    await expect(page.getByRole("complementary").getByRole("button", { name: /^第 1 题，/ })).toBeFocused();
    await page.setViewportSize({ width: 390, height: 667 });
    await page.getByRole("button", { name: "答题卡" }).click();
    const progress = page.getByRole("progressbar", { name: "本组作答进度" });
    const reading = picker.getByRole("button", { name: /题，阅读，未作答/ }).first();
    await reading.click();
    await expect(progress).toHaveAttribute("aria-valuenow", "0");
    const option = page.getByRole("radio").first();
    await expect(option).toBeInViewport();
    await option.check();
    await expect(progress).toHaveAttribute("aria-valuenow", "1");
    await page.getByRole("button", { name: "标记", exact: true }).click();
    await page.reload();
    await expect(page.getByRole("button", { name: /已恢复上次作答/ })).toBeVisible();
    await expect(option).toBeChecked();
    await expect(page.getByRole("button", { name: "已标记", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(progress).toHaveAttribute("aria-valuenow", "1");
    const material = page.getByRole("region", { name: "阅读材料" });
    const originalTab = page.getByRole("tab", { name: "查看原文" });
    await expect(material).toBeHidden();
    await originalTab.click();
    await page.getByRole("button", { name: "大字阅读" }).click();
    const top = await material.evaluate(el => { el.scrollTop = 180; return el.scrollTop; });
    expect(top).toBeGreaterThan(50);
    await originalTab.press("ArrowRight");
    await expect(progress).toHaveAttribute("aria-valuenow", "1");
    await expect(option).toBeChecked();
    await originalTab.click();
    expect(await material.evaluate(el => el.scrollTop)).toBe(top);
    await page.getByRole("tab", { name: "作答" }).click();
    await page.getByRole("button", { name: "答题卡" }).click();
    await expect(picker.getByRole("button", { name: /阅读，已作答，已标记/ })).toHaveCount(1);
    await expect(picker.getByRole("button", { name: /缺音频/ })).toHaveCount(0);
    const first = picker.getByRole("button", { name: /^第 1 题，/ });
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(picker).toBeHidden();
    await page.setViewportSize(desktop);

    // 逐题作答直到最后一题。点击 label（真实用户行为）而不是 sr-only 的 radio input。
    for (let guard = 0; guard < 40; guard += 1) {
      const progressText = await page.getByText(/第 \d+ \/ \d+ 题/).first().textContent();
      const match = progressText?.match(/第 (\d+) \/ (\d+) 题/);
      if (!match) break;
      const current = Number(match[1]);
      const total = Number(match[2]);

      const isPending = (await page.getByText(/音频素材待补/).count()) > 0;
      if (!isPending) {
        if (await hasChoices(page)) {
          await chooseFirstOptionPerGroup(page);
        } else if (await hasTextarea(page)) {
          await page.locator("textarea").fill(SAMPLE_ESSAY);
        }
      }

      if (current >= total) break;
      await page.getByRole("button", { name: "下一题" }).click();
    }

    await shot(page, "flow-02-diagnostic");

    await page.getByRole("button", { name: "提交诊断" }).click();
    await expect(page).toHaveURL(/\/diagnostic\/result$/, { timeout: 60_000 });

    // ---------------------------------------------------------------- result
    await expect(page.getByRole("heading", { name: "你的能力画像" })).toBeVisible();

    const unassessedSection = page.getByTestId("unassessed-section");
    await expect(unassessedSection).toBeVisible();
    await expect(unassessedSection).toContainText("听力");
    await expect(unassessedSection).toContainText("尚未有效评估");
    await expect(unassessedSection).toContainText("占卷面 35%");
    await expect(page.getByTestId("unassessed-badge").first()).toBeVisible();

    // 听力不得出现在薄弱项里
    const weaknessSection = page.getByRole("region", { name: "复查建议" });
    await expect(weaknessSection).toBeVisible();
    await expect(weaknessSection).not.toContainText("听力");
    await expect(weaknessSection).toContainText("只看本次初诊");

    await expect(page.getByText("待人工复核", { exact: true })).toHaveCount(2);
    await expect(page.getByText("这是一次部分完成的诊断")).toHaveCount(0);
    const original = page.getByText(/查看我的原文/).first();
    await original.click();
    await expect(page.getByText(SAMPLE_ESSAY, { exact: true }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, "diagnostic-evidence");
    await original.click();
    await shot(page, "flow-03-diagnostic-result");
    await expectNoHorizontalOverflow(page, "diagnostic-result");

    // ---------------------------------------------------------------- Today
    await page.getByRole("link", { name: "去看今天的计划" }).click();
    await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "六级长期备考" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText(CET6_EXAM_DATE);
    await choosePracticeOnWeeklyRest(page);
    await expect(page.getByText("下一步")).toBeVisible();

    const beforeText = await page.getByText(/已完成 \d+ \/ \d+/).first().textContent();
    const beforeMatch = beforeText?.match(/已完成 (\d+) \/ (\d+)/);
    expect(beforeMatch, `无法解析 Today 进度文案：${beforeText}`).not.toBeNull();
    const completedBefore = Number(beforeMatch![1]);

    await shot(page, "flow-04-today");
    await expectNoHorizontalOverflow(page, "today");

    // ---------------------------------------------------------------- 开始任务
    // 真题阅读由独立用例覆盖。这里从今日计划进入第一项可作答的词汇或写译任务。
    const legacyRow = page
      .locator("li")
      .filter({ has: page.getByRole("link", { name: "开始" }) })
      .filter({ hasNotText: "真实历年真题" })
      .first();
    await expect(legacyRow, "旧闭环应仍有一个可作答的任务").toBeVisible();
    await legacyRow.getByRole("link", { name: "开始" }).click();
    await expect(page).toHaveURL(/\/practice\/[^/]+$/, { timeout: 30_000 });

    const vocabulary = await hasChoices(page);
    if (vocabulary) {
      for (let i = 0; i < 40; i++) {
        await chooseFirstOptionPerGroup(page);
        const next = page.getByRole("button", { name: "下一题" });
        if (!await next.isVisible() || await next.isDisabled()) break;
        await next.click();
      }
    } else if (await hasTextarea(page)) {
      await page.locator("textarea").fill(SAMPLE_ESSAY);
    }

    await expectNoHorizontalOverflow(page, "practice-task");
    await shot(page, "flow-05-task");

    const submitButton = page.getByRole("button", { name: "提交作答" });
    await expect(submitButton).toBeEnabled();
    await submitButton.click();

    const feedback = page.getByRole("region", { name: "练习反馈" });
    await expect(feedback.getByRole("heading", { name: "反馈" })).toBeVisible({ timeout: 60_000 });
    if (vocabulary) {
      await expect(feedback).toContainText("本地规则评分");
      await expect(feedback).toContainText(/实际作答 [1-9]\d* 题/);
      const chosen = page.getByText(/你选了/);
      const selectedWord = await chosen.innerText();
      await page.reload();
      await expect(page.getByRole("heading", { name: "词汇复盘" })).toBeVisible();
      await expect(chosen).toHaveText(selectedWord);
      await expect(submitButton).toHaveCount(0);
    } else {
      await expect(feedback).toContainText("自查材料 · 待复核");
      await expect(feedback).toContainText(/\d+ 词/);
      await expect(feedback).not.toContainText("%");
      const check = page.getByRole("region", { name: "对照自查" });
      await expect(check.getByText(SAMPLE_ESSAY, { exact: true })).toBeVisible();
      await expect(check.getByRole("button", { name: "下载原稿" })).toBeEnabled();
    }

    await shot(page, "flow-06-feedback");
    await expectNoHorizontalOverflow(page, "feedback");

    // ---------------------------------------------------------------- 返回今日计划
    await page.getByRole("button", { name: "返回今日计划" }).click();
    await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });

    const afterText = await page.getByText(/已完成 \d+ \/ \d+/).first().textContent();
    const afterMatch = afterText?.match(/已完成 (\d+) \/ (\d+)/);
    expect(afterMatch).not.toBeNull();
    const completedAfter = Number(afterMatch![1]);
    expect(completedAfter, `完成数未变化（${completedBefore} → ${completedAfter}）`).toBeGreaterThan(completedBefore);

    await shot(page, "flow-07-today-after");

    // ---------------------------------------------------------------- reload
    await page.reload();
    await expect(page.getByRole("heading", { name: "六级长期备考" })).toBeVisible({ timeout: 30_000 });

    const reloadText = await page.getByText(/已完成 \d+ \/ \d+/).first().textContent();
    const reloadMatch = reloadText?.match(/已完成 (\d+) \/ (\d+)/);
    expect(reloadMatch).not.toBeNull();
    expect(Number(reloadMatch![1]), "reload 后完成状态丢失").toBe(completedAfter);
    // 长期备考偏好和训练结果在刷新后同时保留。
    await expect(page.locator("body")).not.toContainText(CET6_EXAM_DATE);

    await shot(page, "flow-08-today-reloaded");

    // 预览时不重排，取消恢复，确认后跨刷新保留。
    const range = page.getByRole("slider", { name: "调整今天可用的分钟数" });
    const minutes = Number(await range.getAttribute("aria-valuenow"));
    const key = minutes > 90 ? "ArrowLeft" : "ArrowRight";
    const preview = String(minutes + (minutes > 90 ? -1 : 1));
    await range.press(key);
    await expect(range).toHaveAttribute("aria-valuenow", preview);
    await page.getByRole("button", { name: "取消", exact: true }).click();
    await expect(range).toHaveAttribute("aria-valuenow", String(minutes));
    await range.press(key);
    await expect(page.getByText(/调整后最多还可安排|调整后不再安排/)).toBeVisible();
    const saved = page.locator(".time-control [data-saved-mark]");
    const release = Promise.withResolvers<void>();
    await page.route("**/today", async route => {
      if (route.request().method() === "POST") await release.promise;
      await route.continue();
    });
    try {
      await page.getByRole("button", { name: "应用", exact: true }).click();
      await expect(page.getByText("正在更新今天的计划…")).toBeVisible();
      await expect(saved).toHaveCount(0);
    } finally {
      release.resolve();
    }
    await expect(page.getByText("已更新今天的计划。", { exact: true })).toBeVisible();
    await expect(saved).toBeVisible();
    await page.unroute("**/today");
    await page.reload();
    await expect(range).toHaveAttribute("aria-valuenow", preview);
    await range.press(key === "ArrowLeft" ? "ArrowRight" : "ArrowLeft");
    await page.getByRole("button", { name: "应用", exact: true }).click();
    await expect(page.getByText("已更新今天的计划。", { exact: true })).toBeVisible();
    await expect(range).toHaveAttribute("aria-valuenow", String(minutes));

    expect(pageErrors, `浏览器 pageerror：\n${pageErrors.join("\n")}`).toHaveLength(0);
    expect(consoleErrors, `浏览器 console error：\n${consoleErrors.join("\n")}`).toHaveLength(0);
  });
});
