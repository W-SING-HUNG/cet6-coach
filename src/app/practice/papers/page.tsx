import Link from "@/components/ui/study-link";
import { redirect } from "next/navigation";
import { ArrowRight, FileStack, ShieldCheck } from "lucide-react";
import { accountsEnabled } from "@/repositories/sqlite/accounts";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getPaperLibrary } from "@/services/papers";
import type { PaperSummary } from "@/content/paper";
import { PAPER_POOLS, isPaperReservedForMock, type PaperPool } from "@/domain/paper";
import { PageHeader, Panel } from "@/components/ui/panel";
import { EmptyState, Notice } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import { todayISO } from "@/lib/date";
import { InstallGuide, PaperGuide, ReturnToPractice } from "../library-ui";
import {
  FreshnessBadge,
  FreshnessNotice,
  PackageStatusBadge,
  PoolBadge,
  ProgressBadge,
  SourceKindBadge,
  VerificationBadge,
} from "./badges";
import type { PaperFreshness } from "@/domain/paper-freshness";

export const metadata = { title: "真题" };
export const dynamic = "force-dynamic";

const POOL_FILTERS: Array<{ value: PaperPool | "all"; label: string }> = [
  { value: "all", label: "全部" },
  ...PAPER_POOLS.map((pool) => ({ value: pool, label: pool === "training" ? "训练池" : "模考保留" })),
];

function parsePool(value: string | undefined): PaperPool | "all" {
  if (value === "training" || value === "mock_reserve") return value;
  return "all";
}

export default async function PastPapersPage({
  searchParams,
}: {
  searchParams: Promise<{ pool?: string }>;
}) {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const params = await searchParams;
  const pool = parsePool(params.pool);
  const library = getPaperLibrary(repos, state.profile.id);

  const paperOnly = library.counts.total === 0 && accountsEnabled();
  const visible = pool === "all" ? library.summaries : library.summaries.filter((s) => s.record.pool === pool);
  const visibleYears = library.years
    .map((group) => ({ year: group.year, papers: group.papers.filter((p) => visible.includes(p)) }))
    .filter((group) => group.papers.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <ReturnToPractice />
      <PageHeader
        title={paperOnly ? "纸质真题" : "真题库"}
        lead={paperOnly ? "平日专项和模考分开用卷，最后两套新卷留到验收。" : "按年份和场次查看本机试卷。先检查来源与核验状态，留几套新卷做模考。"}
      />

      {library.counts.total === 0 ? (
        <div className="grid items-start gap-5 lg:grid-cols-[1.5fr_1fr]">
          <PaperGuide cycle={repos.studyCycles.getLatest(state.profile.id)} today={todayISO()} />
          {paperOnly ? <section className="rounded-md border border-edge bg-surface-raised p-5">
            <h2 className="text-lg font-semibold">只做一篇阅读</h2>
            <p className="mt-2 text-sm leading-relaxed text-content-soft">选一篇自备阅读，限时作答后再看解析。遇到错题，回原文确认依据。寒假强化的阅读专项可以记录卷名、题号和错因。</p>
            <Link className="member-link mt-3 min-h-11" href="/practice/coach?track=reading">练阅读短课</Link>
          </section> : <InstallGuide kind="content" directory={library.papersDirLabel} />}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {POOL_FILTERS.map((filter) => {
              const count =
                filter.value === "all"
                  ? library.counts.total
                  : filter.value === "training"
                    ? library.counts.training
                    : library.counts.mockReserve;
              const active = pool === filter.value;
              return (
                <Link
                  key={filter.value}
                  href={filter.value === "all" ? "/practice/papers" : `/practice/papers?pool=${filter.value}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-1.5 rounded-sm border px-3 text-sm font-medium transition-colors",
                    active
                      ? "border-accent bg-accent text-surface-raised"
                      : "border-edge bg-surface-raised text-content-soft hover:border-content-faint hover:text-content",
                  )}
                >
                  {filter.label}
                  <span className="tabular text-xs">{count}</span>
                </Link>
              );
            })}
            <span className="ml-auto text-[12px] text-content-faint">
              共 {library.counts.total} 份 · 真题 {library.counts.realPapers} 份
            </span>
          </div>

          {library.counts.drifted > 0 || library.counts.unavailable > 0 ? (
            <Notice tone="warn" title="内容包状态需要处理">
              {library.counts.drifted > 0
                ? `有 ${library.counts.drifted} 份试卷的内容包已被改动，索引与磁盘不一致。请先预演导入，确认后运行 pnpm content:import --commit 更新索引。`
                : null}
              {library.counts.unavailable > 0
                ? `${library.counts.drifted > 0 ? " " : ""}有 ${library.counts.unavailable} 份试卷的内容包缺失或校验失败，暂时无法进入。`
                : null}
            </Notice>
          ) : null}

          {library.freshnessCounts.exposed > 0 || library.freshnessCounts.uncertain > 0 ? (
            <Notice tone="warn" title="有模考保留的试卷已不再是严格未见">
              {library.freshnessCounts.exposed > 0
                ? `有 ${library.freshnessCounts.exposed} 份保留卷的内容已通过课程材料接触过。`
                : null}
              {library.freshnessCounts.uncertain > 0
                ? `${library.freshnessCounts.exposed > 0 ? " " : ""}` +
                  `另有 ${library.freshnessCounts.uncertain} 份无法确认是否仍未接触。`
                : null}
              {" "}
              这只说明接触情况，无法判断解题能力。请另选未见过的卷子做严格模考。
            </Notice>
          ) : null}

          {visible.length === 0 ? (
            <EmptyState
              title="这个筛选条件下没有试卷"
              description="换一个筛选条件，或者把更多试卷留在训练池里。"
              action={
                <Link
                  href="/practice/papers"
                  className="text-[13px] text-accent underline-offset-2 hover:underline"
                >
                  查看全部
                </Link>
              }
            />
          ) : (
            /*
              宽画布下的两列布局：年份分组各占一列（lg 以上）。
              1440 下这样能在一屏看到 4–6 份卷子，而不是两份。
            */
            <div className="grid gap-x-6 gap-y-7 lg:grid-cols-2">
              {visibleYears.map((group) => (
                <section key={group.year}>
                  <h2 className="mb-2.5 flex items-baseline gap-2 text-lg font-semibold tracking-tight text-content">
                    {group.year} 年
                    <span className="tabular font-mono text-[11px] font-normal text-content-faint">
                      {group.papers.length} 份
                    </span>
                  </h2>
                  <ul className="overflow-hidden rounded-lg border border-edge bg-surface-raised">
                    {group.papers.map((summary, index) => (
                      <PaperRow
                        key={summary.record.id}
                        summary={summary}
                        freshness={library.freshness?.get(summary.record.id) ?? null}
                        last={index === group.papers.length - 1}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      <Panel>
        <h2 className="flex items-center gap-2 text-base font-semibold text-content">
          <ShieldCheck aria-hidden className="size-5 text-accent" />内容策略说明
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-content-soft">
          试卷和音频只存在本机私有目录。每份试卷标明来源、核验状态和版本，未核验的内容请先自行核对。
        </p>
      </Panel>
    </div>
  );
}

/**
 * 一行一份试卷。
 *
 * 信息分层：身份（年份场次）最重 → 版本与题量次之 → 徽标再次之。
 * 徽标保留全部四种（来源类型、核验状态、备考归属、进度），
 * 因为"内容策略门禁"要求**来源类型与核验状态同时可见** ——
 * 只有核验状态时，"未核验的示例包"会看起来像"还没核对过的真题"。
 *
 * ── 模考新鲜度只加在保留卷上（Invariant 3）──
 *
 * 一份被标为 `mock_reserve` 的试卷**可能**已经在课程中接触过其中内容。
 * 这个矛盾必须被如实呈现：池归属徽标照旧（那是 使用者的策略选择），
 * 旁边再加一条事实（内容是否还新鲜）。系统**不会**因为曝光就把池改掉 ——
 * 那会把"策略"和"事实"两件事悄悄合并成一件。
 */
function PaperRow({
  summary,
  freshness,
  last,
}: {
  summary: PaperSummary;
  freshness: PaperFreshness | null;
  last: boolean;
}) {
  const { record, packageStatus, packageIssue, progress } = summary;
  const readable = packageStatus === "ok" || packageStatus === "drifted";
  /*
   * 只在**模考保留**上呈现新鲜度。
   *
   * 训练池的卷子被接触是正常且预期的 —— 在那里提醒"你见过这部分"只会制造噪声，
   * 而噪声会让保留卷上真正需要注意的那一条也被忽略。
   */
  const showFreshness = isPaperReservedForMock(record) && freshness !== null;

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 transition-colors hover:bg-surface",
        !last && "border-b border-edge",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="text-[15px] font-semibold text-content">
            {record.year} 年
            {record.session === "June" ? " 6 月" : record.session === "September" ? " 9 月" : " 12 月"}
            {record.variant !== "single" ? ` · ${record.variant}` : ""}
          </h3>
          <span className="tabular font-mono text-[11px] text-content-faint">
            v{record.contentVersion} · {record.sectionCount} 个大题 · {record.questionCount} 题
          </span>
          {record.partial ? <span className="text-[11px] font-medium text-warn">部分内容</span> : null}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <SourceKindBadge kind={record.sourceKind} />
          <VerificationBadge status={record.verificationStatus} />
          <PoolBadge pool={record.pool} />
          <ProgressBadge progress={progress} />
          {showFreshness ? <FreshnessBadge freshness={freshness} /> : null}
          {packageStatus !== "ok" ? <PackageStatusBadge status={packageStatus} /> : null}
        </div>

        {packageIssue ? (
          <p className="mt-1.5 text-[12px] leading-relaxed text-warn">{packageIssue}</p>
        ) : null}

        {/*
          徽标只有三五个字，回答不了"为什么它不再是严格未见模考"。
          这块说明与徽标同源（domain 的唯一措辞），因此两处不会说两套话。
        */}
        {showFreshness && freshness.state !== "pristine" ? (
          <FreshnessNotice freshness={freshness} className="mt-1.5" />
        ) : null}
      </div>

      <div className="shrink-0">
        {readable ? (
          <Link
            href={`/practice/papers/${record.id}`}
            className="group inline-flex min-h-11 items-center gap-1.5 rounded-sm border border-edge-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-faint"
          >
            打开试卷
            <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
          </Link>
        ) : (
          <span className="group inline-flex min-h-11 items-center gap-1.5 rounded-sm border border-danger/25 bg-danger-soft px-3 text-[12px] text-danger">
            <FileStack className="size-3.5" />
            内容不可读
          </span>
        )}
      </div>
    </li>
  );
}
