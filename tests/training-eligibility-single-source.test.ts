import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isPaperReservedForMock,
  isPaperStartableForPractice,
  type PaperPool,
} from "@/domain/paper";


describe("训练资格 · 领域层谓词的语义", () => {
  it("训练池可开始；模考保留不可开始", () => {
    expect(isPaperStartableForPractice({ pool: "training" })).toBe(true);
    expect(isPaperStartableForPractice({ pool: "mock_reserve" })).toBe(false);
  });

  it("两个谓词在同一输入上严格互补", () => {
    const pools: PaperPool[] = ["training", "mock_reserve"];
    for (const pool of pools) {
      const startable = isPaperStartableForPractice({ pool });
      const reserved = isPaperReservedForMock({ pool });
      expect(startable, `${pool}: 可开始 与 保留 必须互补`).toBe(!reserved);
    }
  });

  it("未知池归属一律按不可开始处理（失败关闭）", () => {
    /*
     * 谓词实现是 `pool === "training"` —— 因此任何将来新增的第三种池归属
     * 默认**不能**开始训练，而不是默认可以。这是正确的失败方向：
     * "意外把保留卷当成日常材料"比"意外不能练"代价高得多。
     */
    const unknown = { pool: "future_pool" as PaperPool };
    expect(isPaperStartableForPractice(unknown)).toBe(false);
    expect(isPaperReservedForMock(unknown)).toBe(false);
  });
});

describe("训练资格 · 源码层不得有第二套判据", () => {
  const ROOT = join(__dirname, "..");

  /** 读取若干 `src/` 下的源码，剥掉注释后返回。 */
  function readCode(relative: string): string {
    return readFileSync(join(ROOT, relative), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
  }

  const CONSUMERS = [
    "src/app/practice/page.tsx",
    "src/services/reading-plan.ts",
    "src/services/expert-training.ts",
    "src/app/practice/papers/[paperId]/page.tsx",
    "src/app/practice/papers/[paperId]/train/[sectionId]/page.tsx",
    "src/app/today/page.tsx",
  ] as const;

  for (const file of CONSUMERS) {
    it(`${file} 不使用裸字符串比较判断训练资格`, () => {
      const code = readCode(file);
      /*
       * 匹配的是"拿训练池的字面量做资格判断"这一形态。
       *
       * 允许的例外（不在本判据范围）：
       * - 领域层 `src/domain/paper.ts` 自身（那是唯一权威实现的所在）；
       * - 纯统计/标签用途（`papers.ts` 的计数、`papers/page.tsx` 的池名标签），
       *   它们回答的是"库里各池有多少份 / 这个池叫什么"，不是"能不能开始练"。
       */
      expect(
        code,
        `${file} 出现了训练资格的裸字符串比较。` +
          `请改用 isPaperStartableForPractice({ pool }) / isPaperReservedForMock({ pool })，` +
          `让 planner、Today、Practice 列表与启动守卫共享同一条规则。`,
      ).not.toMatch(/(?:progress|pool)\s*(?:===|!==)\s*["'](?:training|mock_reserve)["']/);
    });
  }

  it("领域层存在且仅存在一个可开始谓词的定义", () => {
    /*
     * 反向保护：不能有人为了方便又在别处 `export function isPaperStartableForPractice`。
     * 判据是"该函数名的实体实现只出现在 domain/paper.ts"。
     */
    const definitionPattern = /export function isPaperStartableForPractice\b/;
    expect(readCode("src/domain/paper.ts")).toMatch(definitionPattern);

    for (const file of CONSUMERS) {
      expect(
        readCode(file),
        `${file} 不得重新定义 isPaperStartableForPractice`,
      ).not.toMatch(definitionPattern);
    }
  });

  it("服务端启动守卫仍然使用权威谓词（不能被界面改动绕过）", () => {
    /*
     * 界面隐藏按钮**不是**安全边界。真正的守卫在服务层：
     * `startReadingRun` 必须在写入 learning_run 之前核对池归属。
     */
    const service = readCode("src/services/expert-training.ts");
    expect(service).toMatch(/isPaperStartableForPractice\s*\(/);
  });
});
