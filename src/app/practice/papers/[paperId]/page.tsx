import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, Clock, Headphones, Info, Languages, Lock, PenLine, Play } from "lucide-react";
import { getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { getPaperDetailView } from "@/services/papers";
import { isTrainableReadingSection } from "@/domain/expert-training";
import type { PaperDetail } from "@/content/paper";
import {
  SECTION_QUESTION_COUNTS,
  SECTION_SCORE_WEIGHTS,
  WRITTEN_EXAM_DURATION_MINUTES,
  isPaperReservedForMock,
  isPaperStartableForPractice,
  sectionSkill,
  type PaperSectionType,
} from "@/domain/paper";
import {
  explainStrictMockIneligibility,
  isPaperEligibleForStrictMock,
  describeFreshnessTargets,
} from "@/domain/paper-freshness";
import { SKILL_LABELS } from "@/domain/types";
import { PageHeader, Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { PACKAGE_STATUS_LABELS } from "@/content/paper";
import { percent } from "@/lib/utils";
import { StrictMockEligibility, PackageStatusBadge, PoolBadge, SourceKindBadge, VerificationBadge } from "../badges";
import { PoolSwitch } from "./pool-switch";

export const dynamic = "force-dynamic";


const PARTS = {
  写作: { icon: PenLine, id: "paper-writing" },
  听力: { icon: Headphones, id: "paper-listening" },
  阅读: { icon: BookOpen, id: "paper-reading" },
  翻译: { icon: Languages, id: "paper-translation" },
};
const JUMPS = [
  { title: "调整用途", id: "paper-pool" },
  { title: "核对来源", id: "paper-source" },
];

const GROUP_LABELS: Record<PaperSectionType, string> = {
  writing: "作文",
  "listening.long_conversation": "长对话",
  "listening.passage": "听力篇章",
  "listening.talk_report_lecture": "讲话 / 报道 / 讲座",
  "reading.banked_cloze": "选词填空",
  "reading.matching": "长篇阅读（匹配）",
  "reading.careful_reading": "仔细阅读",
  translation: "段落翻译",
};

export default async function PaperDetailPage({ params }: { params: Promise<{ paperId: string }> }) {
  const { paperId } = await params;
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const detailView = getPaperDetailView(repos, paperId, state.profile.id);
  if (!detailView) notFound();

  const { detail, freshness } = detailView;
  const { record, content, packageStatus, packageIssue, warnings } = detail;
  const presentTypes = new Set(content?.sections.map((section) => section.type) ?? []);
  /*
   * 训练池策略的**唯一判据**（domain 层纯函数）。
   * 页面不自己写 `pool === "mock_reserve"` —— 那样必然与别处漂移，
   * 而这次缺口的成因正是"同一条规则只有部分入口遵守"。
   */
  const startable = isPaperStartableForPractice(record);
  const readingTypes = (Object.keys(GROUP_LABELS) as PaperSectionType[])
    .filter((type) => presentTypes.has(type) && isTrainableReadingSection(type));
  const strictMockEligible = freshness ? isPaperEligibleForStrictMock(freshness) : null;

  return (
    <div>
      <Link
        href="/practice/papers"
        className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-content-soft transition-colors hover:text-content"
      >
        <ArrowLeft className="size-3.5" />
        返回真题库
      </Link>

      <PageHeader
        eyebrow={`${record.examType} · ${record.year}`}
        title={`${record.year} 年 ${
          record.session === "June" ? "6 月" : record.session === "September" ? "9 月" : "12 月"
        }${record.variant !== "single" ? ` · ${record.variant}` : ""}`}
        lead={
          record.provenance.note ||
          "这份试卷没有记录来源说明 —— 缺少来源说明的内容不应被视为可用的真题。"
        }
        aside={
          <div className="flex flex-wrap items-center gap-1.5">
            <SourceKindBadge kind={record.sourceKind} />
            <VerificationBadge status={record.verificationStatus} />
            <PoolBadge pool={record.pool} />
            <PackageStatusBadge status={packageStatus} />
          </div>
        }
      />

      {/* 内容包异常时，先如实说明，再展示结构 —— 而不是展示一个半成品 */}
      {packageStatus !== "ok" ? (
        <Notice tone={packageStatus === "drifted" ? "warn" : "danger"} className="mt-5" title={PACKAGE_STATUS_LABELS[packageStatus]}>
          <p>{packageIssue ?? "内容包状态异常。"}</p>
          {packageStatus === "drifted" ? (
            <p className="mt-1.5 font-mono text-[12px] text-content-faint">pnpm content:import --commit</p>
          ) : null}
        </Notice>
      ) : null}

      {content === null && packageStatus === "ok" ? (
        <Notice tone="warn" className="mt-5" title="无法解析试卷内容">
          暂时无法读取题目。请检查本机试卷包的格式并重新校验。
        </Notice>
      ) : null}

      {warnings.length > 0 ? (
        <Notice tone="info" className="mt-5" title="内容提醒">
          <ul className="space-y-0.5">
            {warnings.map((warning) => (
              <li key={warning}>· {warning}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      {isPaperReservedForMock(record) && freshness && !strictMockEligible ? (
        <Notice
          tone="warn"
          className="mt-5"
          title={freshness.state === "exposed" ? "这不是一份严格未见的模考卷" : "无法确认这份卷子是否仍未接触"}
        >
          <p>{explainStrictMockIneligibility(freshness)}</p>
          {freshness.state === "exposed" ? (
            <p className="mt-1.5 text-[12px] text-content-faint">
              已接触的目标：{describeFreshnessTargets(freshness.matches)}
            </p>
          ) : null}
        </Notice>
      ) : null}

      <section className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div>
            <h2 className="font-semibold text-content">试卷结构</h2>
            <p className="text-xs text-content-faint">笔试共 {WRITTEN_EXAM_DURATION_MINUTES} 分钟</p>
          </div>
          <div className="flex items-center gap-3">
            {JUMPS.map(({ title, id }) => (
              <a href={`#${id}`} key={id}
                className="inline-flex min-h-10 items-center text-[13px] font-medium text-accent hover:underline">
                {title}
              </a>
            ))}
          </div>
        </div>
        <div className="grid items-start gap-3 lg:gap-4">
          <StructureBlock
            title="写作"
            types={["writing"]}
            paperId={record.id}
            content={content}
            presentTypes={presentTypes}
            startable={startable}
          />
          <StructureBlock
            title="听力"
            types={["listening.long_conversation", "listening.passage", "listening.talk_report_lecture"]}
            paperId={record.id}
            content={content}
            presentTypes={presentTypes}
            startable={startable}
          />
          <StructureBlock
            title="阅读"
            types={["reading.banked_cloze", "reading.matching", "reading.careful_reading"]}
            paperId={record.id}
            content={content}
            presentTypes={presentTypes}
            startable={startable}
          />
          <StructureBlock
            title="翻译"
            types={["translation"]}
            paperId={record.id}
            content={content}
            presentTypes={presentTypes}
            startable={startable}
          />
        </div>
      </section>

      <section id="paper-pool" className="mt-6 grid scroll-mt-24 gap-5 lg:grid-cols-2">
        <Panel>
          <h2 className="text-[15px] font-semibold tracking-tight text-content">备考归属</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-content-soft">
            近期没做过的真题可以留作模考。切换到「模考保留」后，系统会关闭这套卷的训练入口。
          </p>
          <div className="mt-3">
            <PoolSwitch paperId={record.id} pool={record.pool} />
          </div>

          {/*
            ── 策略与事实必须并排可见（Invariant 3）──

            `pool` 是 使用者的**策略选择**；新鲜度是**内容事实**。两者可以互相矛盾，
            而矛盾必须被如实呈现，不能被系统悄悄消解掉：
            系统**不会**因为"已接触"就把池改成训练池。

            这里刻意放在策略控件的正下方：用户刚做完策略选择，
            紧接着就能看到"这个选择当前意味着什么"。

            ── 三态共用**唯一**呈现组件（实测缺陷修正）──

            这里原先在合格分支里**自己写了一段 pristine 文案**，而
            `FreshnessNotice` 对 pristine 返回 `null` —— 于是 domain 的那句
            **证据范围限定**（"依据是本系统内的课程记录…不代表你在系统之外
            从未见过这份材料"）永远不会被渲染，学习者看到的是一段读起来像
            绝对断言的说法。

            现在三态一律交给 `StrictMockEligibility`：它直接渲染 domain 的
            权威措辞，页面不再自带任何新鲜度文案。层级保持不变
            （小标题 + 一段说明），也没有为合格卷新增徽标。
          */}
          {freshness ? (
            <div className="mt-3 border-t border-edge pt-3">
              <StrictMockEligibility freshness={freshness} />
            </div>
          ) : null}
        </Panel>

        <Panel>
          <h2 className="text-[15px] font-semibold tracking-tight text-content">题目与作答</h2>
          {/*
            ── 这段文案必须跟着池归属变（实测缺陷）──
            它原先无条件说"阅读部分的三个大题现在可以直接作答"。
            但一份被设为模考保留的卷子**不能**开始训练（策略在服务层强制），
            于是这句话在保留卷上就是假的 —— 用户会看到一个说可以、
            却怎么点都进不去的页面。
          */}
          {readingTypes.length === 0 ? (
            <p className="mt-1.5 text-sm text-content-soft">这份卷子暂时没有可训练的阅读大题。</p>
          ) : startable ? (
            <p className="mt-1.5 text-sm leading-relaxed text-content-soft">
              这份卷子有 {readingTypes.length} 个阅读大题<strong className="font-medium text-content">现在可以直接作答</strong>，交卷后可对照答案。
            </p>
          ) : (
            <p className="mt-1.5 text-[13px] leading-relaxed text-content-soft">
              这份试卷被设为<strong className="font-medium text-content">模考保留</strong>，
              不提供作答训练。想现在练习，可在「备考归属」中移回训练池。
            </p>
          )}
          <ul className="mt-3 space-y-1 text-[12px] text-content-faint">
            {readingTypes.length > 0 ? (
              <li>· {startable ? "可作答" : "可作答（移回训练池后）"}：{readingTypes.map((type) => GROUP_LABELS[type]).join("、")}</li>
            ) : null}
            <li>· 仅浏览：听力、写作与翻译。可在纸上作答，听力请配合原声。</li>
            <li>· 整卷模考：在「计划」安排日期，完成后记录用时与各项表现。</li>
          </ul>
        </Panel>
      </section>
      <PaperMeta detail={detail} />
    </div>
  );
}

function PaperMeta({ detail }: { detail: PaperDetail }) {
  const { record: paper, assets } = detail;
  const audioCount = assets.filter((asset) => asset.kind === "audio").length;
  const totalBytes = assets.reduce((sum, asset) => sum + asset.bytes, 0);

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    { label: "内容版本", value: <span className="font-mono">v{paper.contentVersion}</span> },
    {
      label: "完整性",
      value: paper.partial ? (
        <span className="text-warn">部分内容（缺少部分大题）</span>
      ) : (
        "完整卷（8 个大题）"
      ),
    },
    { label: "题目总数", value: `${paper.questionCount} 题` },
    {
      label: "媒体资产",
      value:
        assets.length === 0
          ? "无"
          : `${assets.length} 个（音频 ${audioCount}） · ${(totalBytes / 1024 / 1024).toFixed(1)} MB`,
    },
    { label: "内容包", value: <span className="font-mono text-[12px]">private-content/cet6/papers/{paper.packagePath}</span> },
    {
      label: "来源引用",
      value: paper.provenance.reference ? (
        <span className="font-mono text-[12px] break-all">{paper.provenance.reference}</span>
      ) : (
        "未记录"
      ),
    },
    {
      label: "核验说明",
      value: paper.provenance.verificationNote ?? <span className="text-content-faint">未记录</span>,
    },
    { label: "导入时间", value: <span className="font-mono text-[12px]">{paper.importedAt}</span> },
  ];

  return (
    <details className="group mt-5 rounded-xl border border-edge bg-surface-raised px-4 open:pb-4 sm:px-6">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 text-[15px] font-semibold tracking-tight text-content hover:text-accent">
        <Info className="size-4 text-content-faint" />
        来源与版本
        <ChevronDown className="ml-auto size-4 text-content-soft group-open:rotate-180 motion-safe:transition-transform" aria-hidden />
      </summary>
      <dl id="paper-source" className="grid scroll-mt-36 gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3 border-b border-edge pb-2 text-[13px]">
            <dt className="shrink-0 text-content-faint">{row.label}</dt>
            <dd className="min-w-0 text-right text-content-soft [overflow-wrap:anywhere]">{row.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function StructureBlock({
  title,
  types,
  paperId,
  content,
  presentTypes,
  startable,
}: {
  title: keyof typeof PARTS;
  types: PaperSectionType[];
  paperId: string;
  content: PaperDetail["content"];
  presentTypes: Set<PaperSectionType>;
  /** 这份试卷当前是否可以作为日常训练材料（池策略）。 */
  startable: boolean;
}) {
  const sections = (content?.sections ?? []).filter((section) => types.includes(section.type));

  const { icon: Icon, id } = PARTS[title];
  return (
    <details id={id} open={title === "阅读" && sections.length > 0}
      className="group min-w-0 scroll-mt-24 rounded-lg border border-edge bg-surface-raised open:border-accent/30">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg px-4 py-2 transition-colors hover:bg-surface-sunken sm:px-5">
        <span className="track-glyph task-icon" aria-hidden data-track={sectionSkill(types[0])}>
          <Icon className="size-5" />
        </span>
        <h3 className="text-base font-semibold text-content">{title}</h3>
        <span className="ml-auto text-xs text-content-soft">
          {sections.length === 0 ? "暂无内容" : title === "阅读" && startable ? sections.length + " 大题可训练" : sections.length + " 大题"}
        </span>
        <ChevronDown className="size-4 text-content-soft group-open:rotate-180 motion-safe:transition-transform" aria-hidden />
      </summary>
      <ul className="overflow-hidden rounded-b-lg border-t border-edge">
        {types.map((type) => {
          const section = sections.find((item) => item.type === type);
          const present = presentTypes.has(type);
          const questionCount = section
            ? section.groups.reduce((sum, group) => sum + group.questions.length, 0)
            : 0;

          return (
            <li key={type} className="border-b border-edge px-4 py-3 transition-colors last:border-b-0 sm:px-5 hover:bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <p className="text-[14px] text-content">
                    {GROUP_LABELS[type]}
                    <span className="ml-2 text-xs text-content-faint">
                      官方 {SECTION_QUESTION_COUNTS[type]} 题 · 占卷面 {percent(SECTION_SCORE_WEIGHTS[type])} ·{" "}
                      {SKILL_LABELS[sectionSkill(type)]}
                    </span>
                  </p>
                  {present && section ? (
                    <p className="mt-1 text-[12px] text-content-faint">
                      {section.groups.length} 组 · {questionCount} 题
                      {section.groups.some((group) => group.audioAssetId) ? " · 含音频" : ""}
                    </p>
                  ) : (
                    <p className="mt-1 text-[12px] text-warn">
                      {present ? "内容包里解析不到这一部分" : "这份内容包里没有这一部分"}
                    </p>
                  )}
                </div>

                {present && section ? (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {/*
                      阅读三题型可直接进入作答训练 —— 但**仅当这份试卷可练**。
                      保留卷结构仍然可见（用户需要知道库里有什么、为什么被保留），
                      只是不给"开始训练"入口，改为显示它为什么现在不能练。
                      "查看结构"对保留卷依然保留：那是浏览，不是消耗材料。
                    */}
                    {isTrainableReadingSection(section.type) ? (
                      startable ? (
                        <Link
                          href={`/practice/papers/${paperId}/train/${section.id}`}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-sm bg-accent px-3 text-[13px] font-medium text-surface-raised transition-colors hover:bg-accent-hover"
                        >
                          <Play className="size-3" />
                          开始训练
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-sm border border-warn/25 bg-warn-soft px-2.5 py-1.5 text-[12px] font-medium text-warn">
                          <Lock className="size-3" />
                          模考保留
                        </span>
                      )
                    ) : null}
                    <Link
                      href={`/practice/papers/${paperId}/section/${section.id}`}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-sm border border-edge-strong bg-surface-raised px-3 text-[13px] font-medium text-content transition-colors hover:border-content-faint"
                    >
                      查看结构
                      <ArrowRight className="size-3" />
                    </Link>
                  </div>
                ) : (
                  <span className="shrink-0 rounded-sm border border-edge bg-surface-sunken px-2.5 py-1.5 text-[12px] text-content-faint">
                    无内容
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {title === "听力" ? (
        <p className="mt-2 flex items-start gap-1.5 text-[12px] leading-relaxed text-content-faint">
          <Clock className="mt-px size-3.5 shrink-0" />
          听力占卷面 35%。若试卷附带音频，进入对应部分即可播放。
        </p>
      ) : null}
    </details>
  );
}
