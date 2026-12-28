import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { mkdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:net";
import { createHash, randomBytes } from "node:crypto";
import { spawnNextProcess } from "../scripts/next.mjs";
import { chooseFirstOptionPerGroup, choosePracticeOnWeeklyRest, expectNoHorizontalOverflow, hasChoices, hasTextarea, SAMPLE_ESSAY } from "./helpers";

const random = () => randomBytes(16).toString("hex");
const credentials = () => ({ email: random().slice(0, 10) + "@example.com", password: random() });
const management = random().toUpperCase();
let origin: string;
let root: string;
let child: import("node:child_process").ChildProcess;

test.beforeAll(async () => {
  mkdirSync(".e2e", { recursive: true });
  root = mkdtempSync(resolve(".e2e", "account-instance-"));
  const portGuard = createServer();
  portGuard.listen(0, "127.0.0.1");
  await once(portGuard, "listening");
  const addr = portGuard.address();
  if (!addr || typeof addr === "string") throw Error("Missing local test port");
  origin = "http://127.0.0.1:" + addr.port;
  await new Promise<void>(done => portGuard.close(() => done()));
  child = spawnNextProcess(["start", "-H", "127.0.0.1", "-p", String(addr.port)], {
    env: {
      NODE_ENV: "production",
      SUMMIT_MODE: "accounts",
      SUMMIT_ACCOUNTS_DIR: join(root, "accounts"),
      SUMMIT_OWNER_DIGEST: createHash("sha256").update(management).digest("hex"),
      CET6_CONTENT_ROOT: join(root, "content"),
      CET6_DB_PATH: join(root, "unused.db"),
      CET6_LOCAL_ORIGIN: origin,
    },
  });
  await expect.poll(async () => {
    try { return (await fetch(origin + "/login")).status; } catch { return 0; }
  }).toBe(200);
});

test.afterAll(async () => {
  if (child && child.exitCode == null && !child.signalCode) {
    const done = once(child, "exit");
    child.kill();
    await done;
  }
  if (root) {
    const untouched = !existsSync(join(root, "unused.db"));
    rmSync(root, { recursive: true, force: true });
    expect(untouched).toBe(true);
  }
});

async function identity(context: BrowserContext) {
  return (await (await context.request.get(origin + "/api/account")).json()).session as string | null;
}

async function send(context: BrowserContext, data: object, source?: string) {
  return context.request.post(origin + "/api/account", {
    headers: { origin, "x-study-session": source ?? (await identity(context)) ?? "" }, data,
  });
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function createMember(page: Page, entry: ReturnType<typeof credentials>, name?: string) {
  await page.goto(origin + "/register");
  await page.fill("#email", entry.email);
  await page.fill("input[name=password]", entry.password);
  await button(page, "免费注册").click();
  const recovery = await page.locator(".member-secret code").innerText();
  await button(page, "我已保存，继续").click();
  await expect(page).toHaveURL(/\/onboarding$/);
  if (name) {
    await page.fill("#displayName", name);
    await button(page, "开始诊断").click();
    await expect(page).toHaveURL(/\/diagnostic$/);
  }
  return recovery;
}

async function signIn(page: Page, entry: ReturnType<typeof credentials>) {
  await page.goto(origin + "/login");
  await page.fill("#email", entry.email);
  await page.fill("input[name=password]", entry.password);
  await button(page, "登录").click();
  await expect(page).toHaveURL(/\/(onboarding|diagnostic|today)$/);
}

async function signOut(page: Page) {
  await page.goto(origin + "/account");
  await button(page, "退出登录").click();
  await expect(page).toHaveURL(/\/login$/);
}

test("anonymous routes, origin, validation and account cookies", async ({ page, context }) => {
  for (const path of ["/", "/today", "/review", "/settings", "/progress", "/plan", "/practice", "/onboarding", "/admin", "/insights"]) {
    await page.goto(origin + path);
    await expect(page).toHaveURL(origin + "/login");
  }
  expect((await context.request.get(origin + "/api/report")).status()).toBe(401);
  const entry = credentials();
  const data = { action: "register", ...entry };
  expect((await context.request.post(origin + "/api/account", { data, headers: { origin: "https://example.org" } })).status()).toBe(403);
  expect((await send(context, { ...data, password: "short" })).status()).toBe(400);
  expect((await send(context, { ...data, extra: "x".repeat(4200) })).status()).toBe(413);
  expect((await send(context, { action: "issue", days: 30, count: 1 })).status()).toBe(401);
  await createMember(page, entry);
  const cookie = (await context.cookies()).find(c => c.name.startsWith("summit_"));
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/" });
  expect(await page.evaluate(() => document.cookie)).not.toContain("summit_");
  expect((await send(context, { action: "logout" }, random())).status()).toBe(401);
  expect(await identity(context)).toBeTruthy();
  await signOut(page);
  expect(await identity(context)).toBeNull();
  expect((await send(context, { ...data, email: entry.email.toUpperCase() })).status()).toBe(409);
});

async function finishDiagnostic(page: Page) {
  for (let i = 0; i < 40; i++) {
    if (await hasChoices(page)) await chooseFirstOptionPerGroup(page);
    else if (await hasTextarea(page)) await page.locator("textarea").fill(SAMPLE_ESSAY);
    if (await button(page, "提交诊断").isVisible()) break;
    await button(page, "下一题").click();
  }
  await button(page, "提交诊断").click();
  await expect(page).toHaveURL(/\/diagnostic\/result$/);
  await page.goto(origin + "/today");
  await expect(page).toHaveURL(/\/today$/);
}

test("a new member can use paper materials, complete a task and continue after signing in again", async ({ page }) => {
  const entry = credentials();
  await page.setViewportSize({ width: 390, height: 844 });
  await createMember(page, entry);
  await button(page, "600+ 冲刺").click();
  await button(page, "开始诊断").click();
  await expect(page).toHaveURL(/\/diagnostic$/);
  await finishDiagnostic(page);
  await choosePracticeOnWeeklyRest(page);
  await expect(page.locator("body")).not.toContainText("导入真题包");
  await page.getByRole("link", { name: "练阅读短课", exact: true }).click();
  await expect(page).toHaveURL(origin + "/practice/coach?track=reading");
  await page.goto(origin + "/practice");
  await expect(page.locator("body")).not.toContainText("查看导入步骤");
  await page.getByRole("link", { name: "纸质真题", exact: true }).click();
  await expect(page.getByRole("heading", { name: "只做一篇阅读" })).toBeVisible();
  await expect(page.getByRole("link", { name: "了解阶段计划" })).toHaveAttribute("href", "/plan");
  await expectNoHorizontalOverflow(page, "纸质真题");
  await page.goto(origin + "/practice/courses");
  await page.getByRole("link", { name: "查看阶段计划", exact: true }).click();
  await expect(page).toHaveURL(origin + "/plan");
  await page.goto(origin + "/today");
  const task = page.locator("li").filter({ has: page.getByRole("link", { name: "开始" }) }).first();
  await task.getByRole("link", { name: "开始" }).click();
  await expect(page).toHaveURL(/\/practice\/[^/]+$/);
  const previous = page.url();
  if (await hasChoices(page)) await chooseFirstOptionPerGroup(page);
  else if (await hasTextarea(page)) await page.locator("textarea").fill(SAMPLE_ESSAY);
  await button(page, "提交作答").click();
  await button(page, "返回今日计划").click();
  await expect(page.getByText(/已完成 1 \/ \d+/).first()).toBeVisible();
  await signOut(page);
  await createMember(page, credentials(), "Emery");
  expect((await page.goto(previous))?.status()).toBe(404);
  await signOut(page);
  await signIn(page, entry);
  await expect(page.getByText(/已完成 1 \/ \d+/).first()).toBeVisible();
  await page.goto(origin + "/settings");
  await expect(page.locator("#study-goal-score")).toHaveValue("600");
});

test("separate learners keep their own diagnoses, goals and browser timers after account switching", async ({ page, browser }) => {
  const [a, b] = [credentials(), credentials()];
  await createMember(page, a, "Mina");
  await finishDiagnostic(page);
  const same = await browser.newPage();
  await signIn(same, a);
  await same.goto(origin + "/account");
  await expect(same.locator("h1")).toHaveText("Mina");
  const firstSpace = await page.locator("html").getAttribute("data-study-space");
  expect(firstSpace).toBeTruthy();
  await page.evaluate(space => {
    const now = Date.now();
    localStorage.setItem("summit-six:study-clocks:v1:" + space, JSON.stringify([
      { id: "task", mode: "drill", since: now, updated: now, spent: 0 },
    ]));
  }, firstSpace);
  await page.reload();
  await expect(button(page, "暂停计时")).toBeVisible();
  const otherTab = await page.context().newPage();
  await otherTab.goto(origin + "/account");
  await expect(otherTab.getByText("Mina", { exact: true })).toBeVisible();
  await signOut(page);
  await expect(otherTab).toHaveURL(/\/login$/);
  await createMember(page, b, "Lee");
  await expect(page.locator("html")).not.toHaveAttribute("data-study-space", firstSpace!);
  await page.goto(origin + "/account");
  await expect(page.locator("h1")).toHaveText("Lee");
  await expect(page.locator("body")).not.toContainText("Mina");
  await page.goto(origin + "/settings");
  await expect(button(page, "暂停计时")).toHaveCount(0);
  await page.goto(origin + "/today");
  await expect(page).toHaveURL(/\/diagnostic$/);
  await same.reload();
  await expect(same.locator("h1")).toHaveText("Mina");
  await same.close();
  await signOut(page);
  await signIn(page, a);
  await expect(page).toHaveURL(/\/today$/);
  await expect(button(page, "暂停计时")).toBeVisible();
});

test("renaming keeps study settings, and stale tabs cannot change a different account", async ({ page, context }) => {
  const first = credentials();
  await createMember(page, first, "Jo");
  const reference = (await identity(context))!;
  await page.goto(origin + "/account");
  await button(page, "修改称呼").click();
  await page.locator("#profileName").fill("  Flora  ");
  await button(page, "保存称呼").click();
  await expect(page.locator("h1")).toHaveText("Flora");
  await page.goto(origin + "/settings");
  await expect(page.locator(".member-settings-link")).toContainText("Flora");
  await signOut(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText("Flora", { exact: true })).toHaveCount(0);
  await createMember(page, credentials(), "Ann");
  expect((await send(context, { action: "logout" }, reference)).status()).toBe(401);
  await page.goto(origin + "/account");
  await expect(page.locator("h1")).toHaveText("Ann");
  await signOut(page);
  await signIn(page, first);
  await page.goto(origin + "/account");
  await expect(page.locator("h1")).toHaveText("Flora");
});

test("password change and recovery revoke other browsers and consume old recovery keys", async ({ page, browser, context }) => {
  const original = credentials();
  const recovery = await createMember(page, original);
  const second = await browser.newPage();
  await signIn(second, original);
  await page.goto(origin + "/account");
  await button(page, "退出设备").click();
  await expect(button(page, "退出设备")).toHaveCount(0);
  expect(await identity(second.context())).toBeNull();
  await signIn(second, original);
  const next = { ...original, password: random() };
  await button(page, "修改密码").click();
  await page.fill("input[name=password]", original.password);
  await page.fill("input[name=replacement]", next.password);
  await button(page, "保存新密码").click();
  const updated = await page.locator(".member-secret code").innerText();
  expect(updated === recovery).toBe(false);
  expect(await identity(second.context())).toBeNull();
  await button(page, "我已保存，继续").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await second.goto(origin + "/recover");
  const replacement = random();
  await second.fill("#email", original.email);
  await second.fill("[name=code]", recovery);
  await second.fill("[name=password]", replacement);
  await button(second, "重置密码").click();
  await expect(second.locator(".member-error")).toContainText("不匹配");
  await second.fill("[name=code]", updated);
  await button(second, "重置密码").click();
  await button(second, "我已保存，继续").click();
  await expect(second).toHaveURL(/\/onboarding$/);
  expect(await identity(context)).toBeNull();
  expect((await send(context, { action: "recover", email: next.email, code: updated, password: random() })).status()).toBe(400);
  await second.close();
});

test("owner approval, code issuance, competing redemptions, export access and account suspension", async ({ page, context, browser }) => {
  const owner = credentials();
  await createMember(page, owner);
  await page.goto(origin + "/admin");
  await expect(page).toHaveURL(/\/account$/);
  await button(page, "激活管理员").click();
  await page.fill("[name=code]", management);
  await page.fill("[name=password]", owner.password);
  await button(page, "确认激活").click();
  await button(page, "我已保存，继续").click();
  await expect(page).toHaveURL(/\/admin$/);
  await button(page, "生成兑换码").click();
  await page.locator("#count").selectOption("5");
  await button(page, "生成").click();
  const codes = await page.locator(".member-secret code").evaluateAll(nodes => nodes.map(n => n.textContent!));
  expect(codes).toHaveLength(5);
  await button(page, "已保存").click();
  const a = await browser.newPage(), b = await browser.newPage();
  const entry = credentials();
  await createMember(a, entry, "Lily");
  await createMember(b, credentials(), "Kris");
  await a.goto(origin + "/admin");
  await expect(a).toHaveURL(/\/account$/);
  const report = origin + "/api/report";
  expect((await a.request.get(report)).status()).toBe(403);
  expect((await send(a.context(), { action: "issue", days: 7, count: 5 })).status()).toBe(403);
  expect((await send(b.context(), { action: "lookup", page: 1, search: "" })).status()).toBe(403);
  await a.goto(origin + "/membership");
  await button(a, "兑换 Pro").click();
  await a.fill("input[name=code]", codes[0]);
  await button(a, "确认兑换").click();
  await expect(a.getByText("已增加 30 天 Pro 权益")).toBeVisible();
  await a.getByRole("link", { name: "查看深度分析" }).click();
  await expect(a.getByRole("heading", { name: "四周学习报告" })).toBeVisible();
  const csv = await a.request.get(report);
  expect(csv.ok()).toBe(true);
  expect((await csv.text()).trim().split("\n")).toHaveLength(29);
  expect((await b.request.get(report)).status()).toBe(403);
  const competition = await Promise.all([a, b].map(p => send(p.context(), { action: "redeem", code: codes[1] })));
  expect(competition.map(r => r.status()).sort()).toEqual([200, 409]);
  await page.goto(origin + "/admin?tab=codes");
  const unused = page.getByRole("listitem").filter({ hasText: codes[2].slice(-4) });
  await unused.getByRole("button", { name: "作废" }).click();
  await button(page, "确认作废").click();
  await expect(unused).toContainText("已作废");
  expect((await send(a.context(), { action: "redeem", code: codes[2] })).status()).toBe(409);
  const db = new DatabaseSync(join(root, "accounts", "accounts.sqlite"));
  try {
    db.prepare("UPDATE member SET pro_until=? WHERE email=?").run(Date.now() - 1, entry.email);
  } finally { db.close(); }
  expect((await a.request.get(report)).status()).toBe(403);
  await a.reload();
  await expect(a.getByRole("link", { name: "查看 Pro 方案" })).toBeVisible();
  await page.goto(origin + "/admin");
  await page.fill("#member-search", entry.email);
  await button(page, "查找").click();
  const match = page.getByRole("listitem").filter({ hasText: entry.email });
  await match.getByRole("button", { name: "暂停" }).click();
  await button(page, "确认暂停").click();
  await expect(match).toContainText("已暂停");
  expect(await identity(a.context())).toBeNull();
  expect((await send(a.context(), { action: "login", ...entry })).status()).toBe(401);
  await match.getByRole("button", { name: "恢复" }).click();
  await button(page, "确认恢复").click();
  await expect(match).toContainText("正常");
  await signIn(a, entry);
  expect(await identity(context)).toBeTruthy();
  await a.close();
  await b.close();
});

test("new passwords show the same minimum as the account form and can be reviewed before submitting", async ({ page }) => {
  await page.goto(origin + "/register");
  await page.fill("#email", credentials().email);
  const password = page.locator("input[name=password]");
  await password.fill("   12345678   ");
  await expect(page.getByText("还差 4 个字符")).toBeVisible();
  expect(await password.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
  await button(page, "免费注册").click();
  await expect(page).toHaveURL(origin + "/register");
  await expect(password).toBeFocused();
  await button(page, "显示密码").click();
  await expect(password).toHaveAttribute("type", "text");
  await button(page, "隐藏密码").click();
  await expect(password).toHaveAttribute("type", "password");
  await password.fill(credentials().password);
  await expect(page.getByText("长度符合要求")).toBeVisible();
  expect(await password.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(true);
});

test("access forms and member pages fit narrow mobile and wide screens", async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/login", "/register", "/recover"]) {
      await page.goto(origin + path);
      await expectNoHorizontalOverflow(page, path);
    }
  }
  await createMember(page, credentials(), "Alex");
  for (const width of [320, 390, 640, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/diagnostic", "/account", "/membership", "/insights", "/settings", "/practice"]) {
      await page.goto(origin + path);
      await expectNoHorizontalOverflow(page, path);
    }
  }
});

test("a lost diagnostic reply and a second tab cannot duplicate or overwrite the first assessment", async ({ page, context }) => {
  const entry = credentials();
  await page.setViewportSize({ width: 390, height: 844 });
  await createMember(page, entry, "June");
  const second = await context.newPage();
  await second.setViewportSize({ width: 360, height: 740 });
  await second.goto(origin + "/diagnostic");
  await second.getByRole("radio").nth(1).check();
  const first = page.getByRole("radio").first();
  await first.check();

  const submit = async (tab: Page) => {
    await button(tab, "提前提交诊断").click();
    await button(tab, "仍然提交").click();
  };
  let dropped = false;
  await page.route("**/diagnostic", async route => {
    const request = route.request();
    if (dropped || request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    dropped = true;
    await route.abort("failed");
  });
  await submit(page);
  await expect(page.getByText(/暂时无法确认提交结果/)).toBeVisible();
  await expect(first).toBeChecked();
  expect(dropped).toBe(true);

  using directory = new DatabaseSync(join(root, "accounts", "accounts.sqlite"), { readOnly: true });
  const id = directory.prepare("SELECT id FROM member WHERE email = ?").get(entry.email)!.id;
  using db = new DatabaseSync(join(root, "accounts", "study", id + ".sqlite"), { readOnly: true });
  const records = () => db.prepare("SELECT id, completed_at FROM diagnostic_session").all();
  const saved = records();
  expect(saved).toHaveLength(1);
  expect(saved[0].completed_at).toBeTruthy();
  await submit(page);
  await expect(page).toHaveURL(origin + "/diagnostic/result");
  await expect(page.getByRole("heading", { name: "你的能力画像" })).toBeVisible();

  await submit(second);
  await expect(second.getByText("已有一份初诊结果")).toBeVisible();
  await expect(second.getByRole("radio").nth(1)).toBeChecked();
  await expect(button(second, "提前提交诊断")).toBeDisabled();
  await expectNoHorizontalOverflow(second, "diagnostic conflict");
  const result = context.waitForEvent("page");
  await second.getByRole("link", { name: "在新窗口查看已保存的结果" }).click();
  await expect(await result).toHaveURL(origin + "/diagnostic/result");
  expect(records()).toEqual(saved);
  expect(db.prepare("SELECT choice_id FROM diagnostic_answer WHERE skipped = 0").all()).toEqual([{ choice_id: "a" }]);
});

test("a partial vocabulary recap keeps the original choices private and never submits twice", async ({ page }) => {
  const entry = credentials();
  await createMember(page, entry, "Kai");
  await finishDiagnostic(page);
  await choosePracticeOnWeeklyRest(page);
  await page.getByRole("slider", { name: "调整今天可用的分钟数" }).press("End");
  await button(page, "应用").click();
  await expect(page.getByText("已更新今天的计划。", { exact: true })).toBeVisible();
  const row = page.locator("li[data-task]").filter({ hasText: "词汇巩固" });
  await row.getByRole("link", { name: "开始" }).click();
  await expect(page.getByRole("heading", { name: "词汇巩固" })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 667 });
  const task = page.url();
  await page.getByRole("radio", { name: "B contribute" }).check();
  await button(page, "下一题").click();
  await button(page, "下一题").click();
  await page.getByRole("radio", { name: "C undermine" }).check();
  await button(page, "提交作答").click();
  await button(page, "仍然提交").click();

  async function expectRecap() {
    await expect(page.getByRole("heading", { name: "词汇复盘" })).toBeVisible();
    await expect(page.getByRole("region", { name: "练习反馈" })).toContainText("实际作答 2 题，答对 1 题");
    await expect(button(page, "第 1 题，答错")).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("article")).toContainText("你选了 contribute");
    await expect(page.getByRole("article")).toContainText("正确答案 attribute");
    await expect(page.locator("[data-cell]")).toHaveCount(2);
    await button(page, "第 3 题，正确").click();
    await expect(page.getByRole("article")).toContainText("你选了 undermine");
    await expect(button(page, "提交作答")).toHaveCount(0);
    await expectNoHorizontalOverflow(page, "词汇复盘");
  }

  await expectRecap();
  await page.reload();
  await expectRecap();
  await button(page, "返回今日计划").click();
  await row.getByRole("link", { name: "回看记录" }).click();
  await expectRecap();
  await signOut(page);
  await createMember(page, credentials(), "Jules");
  expect((await page.goto(task))?.status()).toBe(404);
  await expect(page.locator("body")).not.toContainText("你选了");
  await signOut(page);
  await signIn(page, entry);
  await expect(page.getByText(/已完成 1 \/ \d+/).first()).toBeVisible();
  await page.goto(origin + "/progress?tab=records");
  const records = page.getByRole("region", { name: "词汇练习记录" }).getByRole("link");
  await expect(records).toHaveCount(1);
  await records.click();
  await expect(page).toHaveURL(task);
  await expectRecap();
});

test("saved answers survive a refresh in one tab and expire with the account session", async ({ page }) => {
  const member = credentials();
  await createMember(page, member, "小岚");
  await page.setViewportSize({ width: 320, height: 640 });
  const drafts = () => page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith("summit-six:answers:")));
  const option = page.getByRole("radio").first();
  await option.check();
  await button(page, "下一题").click();
  await expect(page.getByRole("button", { name: /草稿已暂存/ })).toBeVisible();
  expect(await drafts()).toHaveLength(1);
  await page.reload();
  const restored = page.getByRole("button", { name: /已恢复上次作答/ });
  await expect(restored).toBeVisible();
  await expect(page.getByRole("heading", { name: /第 2 \/ / })).toBeVisible();
  await expectNoHorizontalOverflow(page, "restored diagnostic");
  await restored.click();
  await expect(page.getByRole("dialog", { name: "已恢复上次作答" })).toBeVisible();
  await button(page, "继续作答").click();
  await button(page, "上一题").click();
  await expect(option).toBeChecked();
  await signOut(page);
  expect(await drafts()).toHaveLength(0);
  await createMember(page, credentials(), "阿林");
  await expect(option).not.toBeChecked();
  await expect(restored).toHaveCount(0);
  await signOut(page);
  await signIn(page, member);
  await expect(option).not.toBeChecked();
  expect(await drafts()).toHaveLength(0);
});
