import { defineConfig, devices } from "@playwright/test";
import { E2E_ARTIFACTS_DIR, E2E_BASE_URL, E2E_REAL_ONLY_SPECS } from "./e2e/config";
import { SYNTHETIC_WEB_SERVERS } from "./e2e/web-servers";

export default defineConfig({
  testDir: "./e2e",
  /*
   * 只在真实内容实例上才有意义的 spec 从默认套件中排除。
   *
   * 它们引用的服务在默认配置里**根本不启动**，因此若不排除，
   * 它们会在每个断言上都失败（探针连不上服务）—— 那既是噪声，
   * 也会诱使人"顺手把真实启动器加回默认配置"，正是我们要避免的方向。
   *
   * 清单来自 `e2e/config.ts` 的 `E2E_REAL_ONLY_SPECS`，与显式配置
   * 用的是**同一份** —— 由 tests/e2e-privacy-config.test.ts 守护。
   */
  testIgnore: E2E_REAL_ONLY_SPECS.map((name) => `**/${name}`),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  outputDir: `${E2E_ARTIFACTS_DIR}/test-results`,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  /*
   * 只挂合成启动器。**不要**在这里添加任何读取 `private-content/` 的服务器 ——
   * 那会立刻让 `tests/e2e-privacy-config.test.ts` 失败，并重新打开这个缺陷。
   */
  webServer: [...SYNTHETIC_WEB_SERVERS],
});
