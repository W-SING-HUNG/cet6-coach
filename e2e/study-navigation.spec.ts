import { expect, test } from "@playwright/test";
import { E2E_PLANNED_REVIEW_BASE_URL } from "./config";
import { expectNoHorizontalOverflow } from "./helpers";

test.use({ baseURL: E2E_PLANNED_REVIEW_BASE_URL });

test("今日与复习按需打开，不在显示任务时预取其他学习页", async ({ page }) => {
  const prefetched: string[] = [];
  page.on("request", request => {
    if (request.headers()["next-router-prefetch"]) prefetched.push(new URL(request.url()).pathname);
  });
  await page.goto("/today");
  const search = page.getByRole("button", { name: "查找功能和短课" });
  await search.click();
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await page.getByRole("link", { name: "复习", exact: true }).first().click();
  await expect(page).toHaveURL(/\/review$/);
  await expect(page.getByRole("heading", { name: /复习队列/ })).toBeVisible();
  await page.goBack();
  await expect(page.locator(".today-view")).toBeVisible();
  expect(prefetched).toEqual([]);
});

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

test("复习日期连续切换时中断旧动效，减弱动态效果立即生效", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/review");
  const group = page.getByRole("group", { name: "按日期查看复习量" });
  const days = group.getByRole("button");
  const moving = group.locator(".selection-mark");
  // 固定过渡的第一帧，不依赖测试机的渲染速度。
  await group.evaluate(el => {
    const observer = new MutationObserver(() => {
      for (const marker of el.querySelectorAll(".selection-mark")) {
        marker.getAnimations().forEach(animation => animation.pause());
      }
    });
    observer.observe(el, { subtree: true, attributeFilter: ["aria-pressed"] });
  });
  const movingCount = () => moving.evaluateAll(nodes => nodes.flatMap(node => node.getAnimations()).length);
  // 按压时若按钮创建新的层叠上下文，滑过相邻日期的底色会遮住文字。
  await days.last().hover();
  await page.mouse.down();
  try {
    await expect(days.last()).toHaveCSS("transform", "none");
  } finally {
    await page.mouse.up();
  }
  await expect.poll(movingCount).toBe(1);
  await days.nth(2).click();
  await expect(days.nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(movingCount).toBe(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(movingCount).toBe(0);
  await days.first().click();
  await expect(group.locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(days.first()).toHaveAttribute("aria-pressed", "true");
  await expect(days.first()).toBeFocused();
  expect(await movingCount()).toBe(0);
  expect(await moving.evaluateAll(nodes => nodes.some(el => el.getAttribute("style")))).toBe(false);
});

test("没有浏览器动画接口时复习日历和进度导航仍可操作", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Element.prototype, "animate", { value: undefined }));
  await page.goto("/review");
  const days = page.getByRole("group", { name: "按日期查看复习量" }).getByRole("button");
  await days.nth(1).press("Enter");
  await expect(days.nth(1)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("navigation", { name: "学习导航" }).getByRole("link", { name: "进度" }).click();
  const records = page.getByRole("link", { name: "训练记录", exact: true });
  await records.click();
  await expect(records).toHaveAttribute("aria-current", "page");
  await expectNoHorizontalOverflow(page, "进度导航");
});
