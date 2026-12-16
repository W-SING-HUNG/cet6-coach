import { defineConfig, devices } from "@playwright/test";
import { E2E_ARTIFACTS_DIR, E2E_REAL_BASE_URL, E2E_REAL_ONLY_SPECS } from "./e2e/config";
import { REAL_CONTENT_WEB_SERVER } from "./e2e/web-servers";

export default defineConfig({
  testDir: "./e2e",
  /*
   * **只**选真实内容专用的 spec —— 与默认配置的 `testIgnore` 互补，
   * 且两者消费**同一份**清单 `E2E_REAL_ONLY_SPECS`。
   *
   * 前缀 `**` + `/`（写成 glob）：Playwright 的 testMatch / testIgnore
   * 是按**路径**匹配的，裸文件名在不同版本上不是可靠形态。
   * 清单本身仍是唯一来源。
   */
  testMatch: E2E_REAL_ONLY_SPECS.map((name) => `**/${name}`),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  outputDir: `${E2E_ARTIFACTS_DIR}/test-results-real`,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: E2E_REAL_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  /*
   * 真实内容启动器**只在这里**出现。默认配置引用它是缺陷 ——
   * 由 `tests/e2e-privacy-config.test.ts` 判定为失败。
   */
  webServer: [REAL_CONTENT_WEB_SERVER],
});
