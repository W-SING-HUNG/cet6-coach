import { expect, type ConsoleMessage, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { E2E_ARTIFACTS_DIR } from "./config";

/**
 * E2E 共享工具。
 *
 * 放在独立模块而不是某个 spec 里：Playwright 禁止 spec 之间互相 import
 * （会破坏它的测试收集），因此共享代码必须有非 spec 的宿主文件。
 */

export const SHOT_DIR = join(E2E_ARTIFACTS_DIR, "screenshots");
mkdirSync(SHOT_DIR, { recursive: true });

/**
 * 收集浏览器侧错误。
 * pageerror（未捕获异常）与 console.error 都视为关键流程失败。
 */
export function attachErrorCollectors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // 忽略与业务无关的噪音（被 devtools 探测的 favicon 请求等）
    if (/favicon|Download the React DevTools/i.test(text)) return;
    consoleErrors.push(text);
  });

  return { pageErrors, consoleErrors };
}

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), fullPage: true });
}

/**
 * 只截**当前视口**（不滚动扩展）。
 *
 * ── 为什么工作区必须用这个而不是 `shot` ──
 * `fullPage: true` 会让 Playwright 把视口临时放大到整个文档高度。
 * 而回答工作区的高度是 `calc(100dvh - header)` —— `dvh` 会跟着这个放大的
 * 视口一起变大，于是截图变成"页面被拉长"的假象：
 * 实测 1440×900 的仔细阅读工作区被拍成 **1440×2407**，
 * 下半部分是整片空白，看起来像布局坏了，实际上视口内的布局是好的。
 *
 * 这对"固定高度 + 内部滚动"的界面是系统性失真，因此工作区一律用本函数：
 * 它拍下的正是学习者实际看到的那一屏。
 */
export async function shotViewport(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), fullPage: false });
}

/** 断言没有明显横向溢出（移动端布局硬性要求）。 */
export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
  });
  expect(
    overflow.scrollWidth,
    `${label}: 出现横向溢出 (scrollWidth=${overflow.scrollWidth} > clientWidth=${overflow.clientWidth})`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

/**
 * 选择每个选择题组的第一个选项。
 *
 * 为什么点 label 而不是 input：产品里的 radio input 是 `sr-only`（视觉隐藏，
 * 只用于无障碍与键盘操作），真实用户点击的是外层 label。
 * 直接 `input.check()` 会被 label 拦截指针事件而超时 —— 那是测试写法错误，
 * 不是产品缺陷。点 label 既符合真实交互，也真实触发 radio 变更。
 */
export async function chooseFirstOptionPerGroup(page: Page): Promise<number> {
  const groups = page.locator("fieldset");
  const groupCount = await groups.count();
  let chosen = 0;

  if (groupCount > 0) {
    for (let index = 0; index < groupCount; index += 1) {
      const label = groups.nth(index).locator("label:has(input[type='radio'])").first();
      if ((await label.count()) === 0) continue;
      await label.click();
      chosen += 1;
    }
    return chosen;
  }

  // 没有 fieldset 时退化为"整页第一个可选项"
  const fallback = page.locator("label:has(input[type='radio'])").first();
  if ((await fallback.count()) > 0) {
    await fallback.click();
    return 1;
  }
  return 0;
}

/** 是否当前屏幕存在可作答的选择题。 */
export async function hasChoices(page: Page): Promise<boolean> {
  return (await page.locator("label:has(input[type='radio'])").count()) > 0;
}

/** 是否当前屏幕是主观题输入。 */
export async function hasTextarea(page: Page): Promise<boolean> {
  return (await page.locator("textarea").count()) > 0;
}

/** 填充主观题用的作答文本（足够长以触发 rubric 覆盖）。 */
export const SAMPLE_ESSAY =
  "Tea drinking has a long history in China and reflects a daily habit, and it carries the social interaction " +
  "between people as ways of communication. As cities continue to expand outward, many people face increasingly " +
  "long commutes, which not only drains their energy but also changes the way family life is organised. " +
  "In conclusion, however, both tendencies deserve attention, and therefore a balanced approach is preferable.";

export async function ensureOnboardedForLayout(page: Page): Promise<boolean> {
  /*
   * 先探一次 /today：若已经 onboarded 且完成诊断，它会停在 /today；
   * 否则会被重定向。用 URL 判断，而不是去查数据库 —— 那才是
   * 学习者实际看到的判据。
   */
  await page.goto("/today");
  await page.waitForLoadState("networkidle");

  if (/\/today$/.test(new URL(page.url()).pathname)) {
    return true;
  }

  // ── onboarding ──
  if (/\/onboarding$/.test(new URL(page.url()).pathname)) {
    const heading = page.getByRole("heading", { name: "先确认三件事" });
    if (!(await heading.isVisible().catch(() => false))) return false;

    // 长期备考、目标分和时间档位都有默认值，可以直接开始摸底。
    await page.getByRole("button", { name: "开始诊断" }).click();
    await page.waitForURL(/\/diagnostic$/, { timeout: 30_000 });
  }

  // ── diagnostic ──
  if (!/\/diagnostic$/.test(new URL(page.url()).pathname)) {
    /*
     * 既不是 /today 也不是 /onboarding：可能是 /diagnostic/result
     * （已确诊）—— 那种情况下再去 /today 试一次即可。
     */
    await page.goto("/today");
    await page.waitForLoadState("networkidle");
    return /\/today$/.test(new URL(page.url()).pathname);
  }

  // 逐题作答直到最后一题（与 flow.spec.ts 同一套界面操作）。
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

  await page.getByRole("button", { name: "提交诊断" }).click();
  await page.waitForURL(/\/diagnostic\/result$/, { timeout: 60_000 });

  // 收尾：回到常规页面，确认状态真的可用了。
  await page.goto("/today");
  await page.waitForLoadState("networkidle");
  return /\/today$/.test(new URL(page.url()).pathname);
}

/** 在真实的每周休息日，先验证没有自动派课，再由测试学习者主动临时加练。 */
export async function choosePracticeOnWeeklyRest(page: Page) {
  await expect(page.getByRole("heading", { name: "六级长期备考" })).toBeVisible();
  if (!await page.getByRole("heading", { name: "今天休息" }).isVisible()) return;
  await expect(page.getByText("下一步", { exact: true })).toHaveCount(0);
  await page.getByText("今天想学一会儿", { exact: true }).click();
  const settings = page.getByRole("complementary", { name: "今日时间设置" });
  await expect(settings.getByRole("slider", { name: "调整今天可用的分钟数" })).toBeVisible();
  await expect(settings.getByRole("button", { name: "调整今日时间" })).toHaveCount(0);
  await settings.getByRole("button", { name: "90 分钟", exact: true }).click();
  await expect(page.getByRole("heading", { name: "今天休息" })).toHaveCount(0);
}
