import { join } from "node:path";

/**
 * E2E 环境常量。
 *
 * 单一来源，供 playwright.config.ts 与测试文件共用，
 * 避免端口 / 路径在配置与测试里各写一份而漂移。
 */

export const E2E_PORT = 3199;
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

export const E2E_EMPTY_PORT = 3200;
export const E2E_EMPTY_BASE_URL = `http://127.0.0.1:${E2E_EMPTY_PORT}`;

/** 独立数据库：与日常开发库 data/cet6.db 完全隔离。 */
export const E2E_DB_PATH = join(process.cwd(), ".e2e", "cet6-e2e.db");

/** 空库实例的独立数据库（需要单独完成 onboarding 才能进入真题库页面）。 */
export const E2E_EMPTY_DB_PATH = join(process.cwd(), ".e2e", "cet6-e2e-empty.db");

/** 主实例的内容根：由 e2e-server 在启动前写入测试夹具包。 */
export const E2E_CONTENT_ROOT = join(process.cwd(), ".e2e", "content");

/** 空库实例的内容根：刻意不存在，用于验证"目录都不存在"的真实分支。 */
export const E2E_EMPTY_CONTENT_ROOT = join(process.cwd(), ".e2e", "empty-content");

export const E2E_REAL_PORT = 3210;
export const E2E_REAL_BASE_URL = `http://127.0.0.1:${E2E_REAL_PORT}`;
export const E2E_REAL_DB_PATH = join(process.cwd(), ".e2e", "cet6-real.db");

/**
 * **只在真实内容实例上**有意义的 spec 文件（相对仓库根的路径）。
 *
 * ── 这份清单是"默认配置安全"的载体，不是注释 ──
 *
 * - 默认配置 `playwright.config.ts` 把它用作 `testIgnore`：
 *   正常 `pnpm e2e` / `npx playwright test` **不会**选中它们，
 *   因此也不会有人期待那个会读私有内容的实例存在。
 * - 显式配置 `playwright.real.config.ts` 把它用作 `testMatch`：
 *   只有人主动 `--config playwright.real.config.ts` 时才会跑。
 *
 * 两者必须来自**同一份清单**。若各写一份，新增一个真实 spec 时
 * 很可能只加到一个配置里 —— 那样它会在默认套件里跑到一个不存在的服务上，
 * 或者反过来在默认套件里意外要求真实内容实例。
 *
 * 由 `tests/e2e-privacy-config.test.ts` 断言两个配置消费同一份清单。
 */
export const E2E_REAL_ONLY_SPECS = [
  "real-paper.local.spec.ts",
  "visual-v2.local.spec.ts",
] as const;

/** 截图与 trace 等验收产物目录。 */
export const E2E_ARTIFACTS_DIR = join(process.cwd(), ".e2e", "artifacts");

/**
 * **布局测试专用**实例（`review-visual.spec.ts`）。
 *
 * 它用**长文本合成夹具**拍一套"接近真实布局、但可以安全提交 Git"的截图
 * （见 `scripts/e2e-server-review.ts` 的说明）。与另外三个实例完全隔离：
 * 独立内容根、独立数据库、独立端口，因此不会干扰其余门禁。
 */
export const E2E_REVIEW_PORT = 3220;
export const E2E_REVIEW_BASE_URL = `http://127.0.0.1:${E2E_REVIEW_PORT}`;
export const E2E_REVIEW_DB_PATH = join(process.cwd(), ".e2e", "cet6-review.db");
export const E2E_REVIEW_CONTENT_ROOT = join(process.cwd(), ".e2e", "review-content");

/** 测试实例里那份长文本夹具试卷的 id（来源恒为 test_fixture）。 */
export const E2E_REVIEW_PAPER_ID = "fixture-cet6-2024-12-set1-review";

/** 今日阅读复做专用实例，复做完成记录不影响其它 spec。 */
export const E2E_PLANNED_REVIEW_PORT = 3287;
export const E2E_PLANNED_REVIEW_BASE_URL = `http://127.0.0.1:${E2E_PLANNED_REVIEW_PORT}`;
export const E2E_PLANNED_REVIEW_DB_PATH = join(process.cwd(), ".e2e", "cet6-planned-review.db");
export const E2E_PLANNED_REVIEW_CONTENT_ROOT = join(process.cwd(), ".e2e", "planned-review-content");

export const E2E_LEGACY_PORT = 3230;
export const E2E_LEGACY_BASE_URL = `http://127.0.0.1:${E2E_LEGACY_PORT}`;
export const E2E_LEGACY_DB_PATH = join(process.cwd(), ".e2e", "cet6-legacy.db");
export const E2E_LEGACY_CONTENT_ROOT = join(process.cwd(), ".e2e", "legacy-content");

export const E2E_LEGACY_RESERVED_PORT = 3231;
export const E2E_LEGACY_RESERVED_BASE_URL = `http://127.0.0.1:${E2E_LEGACY_RESERVED_PORT}`;
export const E2E_LEGACY_RESERVED_DB_PATH = join(process.cwd(), ".e2e", "cet6-legacy-reserved.db");
export const E2E_LEGACY_RESERVED_CONTENT_ROOT = join(
  process.cwd(),
  ".e2e",
  "legacy-reserved-content",
);

/**
 * 历史遗留阅读任务引用的**合成**素材。
 *
 * 这两个值刻意写死：它们就是 使用者 库里那一行的 `contentRef`
 * （`src/content/practice-library.ts` 的 `read-city-trees`，
 * 标题「为什么城市需要树」）。验收要证明的正是"引用这个合成条目的
 * 历史任务不再渲染合成内容"。
 */
export const E2E_LEGACY_SYNTHETIC_TITLE = "为什么城市需要树";
export const E2E_LEGACY_SYNTHETIC_BODY = "City planners once treated trees as decoration";
export const E2E_LEGACY_SYNTHETIC_CONTENT_ID = "read-city-trees";

export const E2E_FIXTURE_PAPERS = [
  { id: "fixture-cet6-2023-06-set1", year: 2023, session: "June", variant: "set1" },
  { id: "fixture-cet6-2024-12-set1", year: 2024, session: "December", variant: "set1" },
  { id: "fixture-cet6-2024-12-set2", year: 2024, session: "December", variant: "set2" },
] as const;

export const E2E_ANNOTATION_PORT = 3240;
export const E2E_ANNOTATION_BASE_URL = `http://127.0.0.1:${E2E_ANNOTATION_PORT}`;
export const E2E_ANNOTATION_HANDOFF_PATH = join(process.cwd(), ".e2e", "annotation-handoff.json");
export const E2E_ANNOTATION_PLAN_PATH = join(process.cwd(), ".e2e", "annotation-plan.json");

/** 使用者 历史状态实例里那份可训练夹具试卷的 id。 */
export const E2E_LEGACY_PAPER_ID = "fixture-cet6-2024-12-set1";

/**
 * **重复逾期别名专用**实例（端口 3260）。
 *
 * ── 为什么需要它 ──
 *
 * 缺陷的**症状是用户可见的**：库里存在多条指向同一份真实材料的逾期历史条目时，
 * 系统会把"当天可用时间"算成"不够用"，Today 于是在明明还有时间与内容的情况下
 * 显示一个被压空（或几乎压空）的计划 —— 实测 10 条别名把 60 分钟日压到只剩 7 分钟，
 * 30 分钟日直接归零。
 *
 * 复现这个症状需要"同一目标有多条逾期别名"这一**精确状态**：
 * 主实例由 planner 生成任务（不会产生这种重复别名），
 * 而 legacy 实例刻意只写一条别名（它的断言是围绕单条历史行建立的）。
 *
 * 因此这里按相同的纪律给它**独立内容根 + 独立数据库 + 独立端口**，
 * 状态在启动时写死，与其它 spec 之间零共享。
 *
 * 全部内容为**合成夹具**：试卷 `sourceKind` 恒为 `test_fixture`。
 * 它不碰 `private-content/`，也不碰 `data/cet6.db`。
 */
export const E2E_DUPLICATE_PORT = 3260;
export const E2E_DUPLICATE_BASE_URL = `http://127.0.0.1:${E2E_DUPLICATE_PORT}`;
export const E2E_DUPLICATE_DB_PATH = join(process.cwd(), ".e2e", "cet6-duplicate.db");
export const E2E_DUPLICATE_CONTENT_ROOT = join(process.cwd(), ".e2e", "duplicate-content");

/**
 * 重复别名实例写入的逾期别名条数。
 *
 * 取 10：它是回归测试里被压得最狠的一档（60 分钟日 → 7 分钟，30 分钟日 → 0）。
 * 值随实例一起固定在配置里，spec 直接引用，避免两处各写一个数字而漂移。
 */
export const E2E_DUPLICATE_ALIAS_COUNT = 10;

/**
 * 重复别名实例里"今天"的可用分钟数。
 *
 * 取 30：回归测试的三档里**症状最极端**的一档 ——
 * 30 分钟日 + 10 条别名时计划占用降到 **0**，系统声称时间不够。
 * 因此浏览器断言"计划占用 > 0"在这个实例上是**因果紧致**的：
 * 它正是缺陷会打破的那条线，而不是随手挑的下界。
 *
 * （60 分钟日时缺陷只会把计划压到 7 分钟，`> 0` 拦不住它。）
 */
export const E2E_DUPLICATE_DAY_MINUTES = 30;

/** 重复别名实例里那份夹具试卷的 id。 */
export const E2E_DUPLICATE_PAPER_ID = "fixture-cet6-2024-12-set1";

/**
 * **课程伴随界面（Course Companion）专用**实例（端口 3265）。
 *
 * ── 为什么必须是一个独立实例 ──
 *
 * 被验收的对象是"课程材料列表 → 显式揭示某一段 → 正文经 POST 下发"
 * 这条完整链路，以及它的**安全负向**（跨站/缺失 Origin 必须 403）。
 * 它要求库里同时存在：
 *
 * 1. 一份**已导入**的合成课程包（否则列表页是空状态）；
 * 2. 一段**已被揭示过**的材料（用于验证「已看过」标记）；
 * 3. 一份**已漂移**的课程包（用于验证漂移时失败关闭）。
 *
 * 主 E2E 实例的库里根本没有课程包（它只导试卷），因此造不出这个状态；
 * 而它的库被全部 spec 共享、按文件名字母序串行执行 ——
 * 在那里临时造状态会给别的 spec 留副作用，也会让自己变成顺序依赖
 * （同一个根因）。
 *
 * 因此这里给它**独立内容根 + 独立数据库 + 独立端口**，状态在启动时写死。
 *
 * 全部内容都是**合成夹具**：课程 provider 由夹具构造器写死为
 * `test_fixture_provider`，正文是合成字符串。它不碰 `private-content/`，
 * 也不碰 `data/cet6.db`。
 */
export const E2E_COMPANION_PORT = 3265;
export const E2E_COMPANION_BASE_URL = `http://127.0.0.1:${E2E_COMPANION_PORT}`;
export const E2E_COMPANION_DB_PATH = join(process.cwd(), ".e2e", "cet6-companion.db");
export const E2E_COMPANION_CONTENT_ROOT = join(process.cwd(), ".e2e", "companion-content");

/** 主课程夹具 id（合成，provider 恒为 test_fixture_provider）。 */
export const E2E_COMPANION_COURSE_ID = "fixture-course-companion";

/** 已漂移的课程夹具 id —— 用于验证"漂移时不给正文入口"。 */
export const E2E_COMPANION_DRIFTED_COURSE_ID = "fixture-course-companion-drifted";

/** 已被揭示过的那一段。 */
export const E2E_COMPANION_SEGMENT_ID = "reading.a";

export const E2E_LOOPBACK_PROOF_PORT = 3266;
export const E2E_LOOPBACK_PROOF_DEV_PORT = 3267;
export const E2E_LOOPBACK_PROOF_DB_PATH = join(process.cwd(), ".e2e", "cet6-loopback-proof.db");
export const E2E_LOOPBACK_PROOF_CONTENT_ROOT = join(
  process.cwd(),
  ".e2e",
  "loopback-proof-content",
);

/**
 * 伴随实例里那份**已核验链接**的合成真题。
 *
 * 用途：验证"揭示已核验指向真题的段之前给出明确警告"（P1）。
 * 它被设为模考保留，因此警告必须是具体的"这会消耗保留材料"。
 */
export const E2E_COMPANION_LINKED_PAPER_ID = "fixture-cet6-2024-12-set1";

/**
 * **模考新鲜度专用**实例（端口 3250）。
 *
 * ── 为什么必须是一个独立实例 ──
 *
 * 被验收的对象是"一份被标为模考保留的试卷，其内容已经通过课程材料被接触过"
 * 这个**事实状态**，以及界面对它的呈现。它要求同时存在：
 *
 * 1. 一份**已核验**的 canonical 链接（课程段 → 真题大题）；
 * 2. 一条**早于**该链接、且落在同一课程内容版本上的课程曝光；
 * 3. 另一份卷子上有一条**已失效**的链接（课程升版后）—— 用于验证
 *    "无法确认"不会被当成"没见过"。
 *
 * 主 E2E 实例上这三样都不存在（它没有课程包、没有链接、没有曝光），
 * 而主实例的库被全部 spec 共享、按文件名字母序串行执行 ——
 * 在那里临时造状态会给别的 spec 留下副作用，也会让自己变成顺序依赖
 * （同一个根因）。
 *
 * 因此这里给它**独立内容根 + 独立数据库 + 独立端口**，状态在启动时写死，
 * 与其它 spec 之间零共享。
 *
 * 全部内容都是**合成夹具**：试卷 `sourceKind` 由夹具构造器写死为
 * `test_fixture`，课程包的 provider 写死为 `test_fixture_provider`。
 * 它不碰 `private-content/`，也不碰 `data/cet6.db`。
 */
export const E2E_FRESHNESS_PORT = 3250;
export const E2E_FRESHNESS_BASE_URL = `http://127.0.0.1:${E2E_FRESHNESS_PORT}`;
export const E2E_FRESHNESS_DB_PATH = join(process.cwd(), ".e2e", "cet6-freshness.db");
export const E2E_FRESHNESS_CONTENT_ROOT = join(process.cwd(), ".e2e", "freshness-content");

/** 三份夹具保留卷：分别是 pristine / exposed / uncertain。 */
export const E2E_FRESHNESS_PRISTINE_PAPER_ID = "fixture-cet6-2023-06-set1";
export const E2E_FRESHNESS_EXPOSED_PAPER_ID = "fixture-cet6-2024-12-set1";
export const E2E_FRESHNESS_UNCERTAIN_PAPER_ID = "fixture-cet6-2024-12-set2";

/** 课程夹具 id（合成，provider 恒为 test_fixture_provider）。 */
export const E2E_FRESHNESS_EXPOSED_COURSE_ID = "fixture-course-exposed";
export const E2E_FRESHNESS_STALE_COURSE_ID = "fixture-course-stale";

/**
 * **A1 只读检查工作台专用**实例（端口 3270）。
 *
 * ── 为什么必须是一个独立的 webServer ──
 *
 * 被验收的对象是**真实浏览器**里的完整 A1 流程：打开工作台 → 选文件夹
 * （在本实例上由启动脚本预置一个**合成**源根，因此不需要真的弹出系统对话框）
 * → 勾选范围 → 检查 → 读四步结果，以及键盘可达性、状态播报、窄视口、
 * 加载 / 错误 / 禁用态。
 *
 * 它需要一份**真实的合成源目录**（含嵌套目录、五类材料、对抗性形态），
 * 而那正是主实例没有的东西 —— 主实例只导试卷。
 *
 * 与其它实例同一条纪律：**独立内容根 + 独立端口**，
 * 零共享状态，全部内容为合成夹具。
 *
 * `CET6_A1_E2E_SOURCE` 交给启动脚本：它把源根**预置**进 A1 能力对象，
 * 于是 spec 一打开就有目录树可勾选 —— 而"选取窗口本身"的取消 / 失败形态
 * 由 `tests/course-a1-workbench.test.ts` 与 `course:a1-proof` 在
 * 进程层覆盖（真弹一个模态窗口在自动化里无人可关）。
 */
export const E2E_A1_PORT = 3270;
export const E2E_A1_BASE_URL = `http://127.0.0.1:${E2E_A1_PORT}`;
export const E2E_A1_HANDOFF_PATH = join(process.cwd(), ".e2e", "a1-handoff.json");
export const E2E_A1_SOURCE_ROOT = join(process.cwd(), ".e2e", "a1-source");
/** 合成 canonical 真题库（在 `.e2e/a1-papers/` 下）。 */
export const E2E_A1_PAPERS_ROOT = join(process.cwd(), ".e2e", "a1-papers");

/**
 * A2 人工审核工作台专用实例（端口 3280）。
 */
export const E2E_A2_PORT = 3280;
export const E2E_A2_BASE_URL = `http://127.0.0.1:${E2E_A2_PORT}`;
export const E2E_A2_HANDOFF_PATH = join(process.cwd(), ".e2e", "a2-workbench.json");

export const E2E_A3_PORT = 3285;
export const E2E_A3_BASE_URL = `http://127.0.0.1:${E2E_A3_PORT}`;
export const E2E_A3_HANDOFF_PATH = join(process.cwd(), ".e2e", "a3-workbench.json");
export const E2E_A3_DB_PATH = join(process.cwd(), ".e2e", "cet6-a3.db");
export const E2E_A3_CONTENT_ROOT = join(process.cwd(), ".e2e", "a3-content");
/** 合成源根（供工作台直接预置，不弹原生窗口）。 */
export const E2E_A3_SOURCE_ROOT = join(process.cwd(), ".e2e", "a3-source");
/** 合成 canonical 真题包根（供匹配与建链）。 */
export const E2E_A3_PAPERS_ROOT = join(process.cwd(), ".e2e", "a3-papers");

/** 课程伴随实例（Next.js）：读同一份库与内容根。 */
export const E2E_A3_COMPANION_PORT = 3286;
export const E2E_A3_COMPANION_BASE_URL = `http://127.0.0.1:${E2E_A3_COMPANION_PORT}`;

/** A3 夹具课程标识（合成，provider 恒为 test_fixture_provider）。 */
export const E2E_A3_COURSE_ID = "fixture-course-a3";
/** A3 夹具真题卷标识（sourceKind 恒为 test_fixture）。 */
export const E2E_A3_PAPER_ID = "fixture-cet6-2024-12-set1";

