import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "accounts.flow.ts",
  outputDir: ".e2e/account-results",
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 90_000,
  expect: { timeout: 12_000 },
  use: {
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    screenshot: "off",
    trace: "off",
    video: "off",
    launchOptions: process.env.SUMMIT_TEST_CHROMIUM ? { executablePath: process.env.SUMMIT_TEST_CHROMIUM } : {},
  },
});
