
import { createHash } from "node:crypto";
import { joinTextLines } from "@/content/pipeline/text-utils";
import { pickStableQuote } from "./pdf-extract";
import { segmentIdOf } from "./segment";
import type {
  ResolvedPlanAssignment,
  ResolvedPlanContent,
  ResolvedPlanUnit,
  SegmentationPlanFile,
} from "./segmentation-plan";
import type {
  ExtractedPage,
  MaterialSegmentation,
  ParsedDocument,
  ProposedSegment,
  SegmentationModeEvidence,
  SourceAnomaly,
} from "./types";

// ---------------------------------------------------------------------------
// 计划里的段 id 作用域
// ---------------------------------------------------------------------------

export function planSegmentScope(planDigest: string): string {
  // 作用域取计划校验和的前 8 位：足够区分，且仍然满足包内 id 的 slug 约束。
  return `p${planDigest.slice(0, 8)}`;
}

// ---------------------------------------------------------------------------
// 行寻址
// ---------------------------------------------------------------------------

/**
 * 可寻址的行流。
 *
 * 与 `segment.ts` 的 `LineRef` 同一套坐标（资产键 + 页号 + 页内行号），
 * 但**刻意独立**：计划的分段路径不得依赖自动分段内部结构的稳定性 ——
 * 那会让"改自动分段"意外改变"计划分段"的结果。
 */
interface PlanLine {
  text: string;
  assetKey: string;
  page: number;
  /** 页内行号（1 起，与计划选择器一致）。 */
  line: number;
}

/** 行坐标 → 行文本的索引键（与 `planLineKey` 同一套坐标语义）。 */
function lineIndexKey(assetKey: string, page: number, line: number): string {
  return `${assetKey}\u0000${page}\u0000${line}`;
}

/** 把抽取产物摊平成可寻址的行流（**只含有文本层的页**）。 */
export function collectPlanLines(documents: ParsedDocument[]): PlanLine[] {
  const out: PlanLine[] = [];
  for (const document of [...documents].sort((a, b) => a.assetKey.localeCompare(b.assetKey))) {
    for (const page of document.pages) {
      if (!page.hasTextLayer) continue;
      page.lines.forEach((text, index) => {
        out.push({ text, assetKey: document.assetKey, page: page.page, line: index + 1 });
      });
    }
  }
  return out;
}

/**
 * 取出一组**已解析行坐标**对应的文本行。
 *
 * ── 为什么按坐标查而不是再按范围过滤一遍 ──
 *
 * 行坐标已经在 `resolvePlanContent` 里被核对过（落在页内可寻址范围内），
 * 且每一行只属于**一个**最终归属。这里若再按 `lineStart..lineEnd` 过滤一次，
 * 就出现了第二处坐标推导 —— 而那正是 F2/F3 的根因形态。
 * 因此投影只认 `ResolvedPlanAssignment.lines`。
 */
function resolvedLinesOf(
  index: Map<string, PlanLine>,
  assignments: ResolvedPlanAssignment[],
): PlanLine[] {
  const out: PlanLine[] = [];
  for (const assignment of assignments) {
    for (const ref of assignment.lines) {
      const line = index.get(lineIndexKey(ref.assetKey, ref.page, ref.line));
      if (line !== undefined) out.push(line);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 计划 → 段落
// ---------------------------------------------------------------------------

export interface ApplyPlanInput {
  /** 计划的规范摘要（由 `segmentationPlanDigest` 算好传入，避免两处各算一次）。 */
  planDigest: string;
  /** 计划的**素材作用域**（材料提案 id）。计划段挂在它下面。 */
  materialProposalId: string;
  /** 该材料的解析产物。 */
  documents: ParsedDocument[];
  /**
   * **规范解析结果**（`resolvePlanContent` 的产出）。
   *
   * ── 为什么投影必须消费它、而不是自己再读一遍计划 ──
   *
   * 它是"计划结构 × 抽取产物"的**唯一**交汇点：每一行属于哪个单元哪个通道、
   * 每个通道有哪些范围（含单元标题与类型），都在那里定好了。
   * 投影若自己用 `find()` 或按范围重新过滤，就会产出与校验/计数
   * **不同的**第二份结构推导 —— 实测缺陷正是这样发生的
   * （同一个通道的第二条范围只投影了第一条，而覆盖率与计数都把它算上了）。
   *
   * **必填。** 没有它就无法保证"每一个被计入覆盖率的范围都真的进了投影"。
   */
  resolved: ResolvedPlanContent;
}

export interface ApplyPlanResult {
  segmentation: MaterialSegmentation;
  /** 计划没覆盖到的行数（非 0 时门禁会阻断）。 */
  unassignedLineCount: number;
  /**
   * 投影**实际写进**段落的行数（按通道）。
   *
   * 调用方用它做"投影与计数一致"的后置断言：若某个被计入覆盖率的范围
   * 没有真的进投影，这两个数就会对不上 —— 那必须是一条**能被捕获的**
   * 失败，而不是一个静默的内容缺口。
   */
  projectedLineCounts: {
    source: number;
    referenceTranslation: number;
    notes: number;
  };
}

export function applySegmentationPlan(input: ApplyPlanInput): ApplyPlanResult {
  const { planDigest, materialProposalId, documents, resolved } = input;
  const lineIndex = new Map<string, PlanLine>();
  for (const line of collectPlanLines(documents)) {
    lineIndex.set(lineIndexKey(line.assetKey, line.page, line.line), line);
  }

  const scope = planSegmentScope(planDigest);
  const pages = documents.flatMap((document) => document.pages);

  const projectedLineCounts = { source: 0, referenceTranslation: 0, notes: 0 };

  const segments: ProposedSegment[] = resolved.units.map((unit, index) =>
    buildSegment(unit, index, scope, lineIndex, pages, materialProposalId, projectedLineCounts),
  );

  return {
    segmentation: {
      materialProposalId,
      // 计划分段**不由文件夹标签决定模块** —— 人是显式给出结构的。
      moduleHint: "translation",
      segments,
      /*
       * `documentLevelOnly: false`：计划**就是**在声明这篇材料有多个单元。
       * 置成 true 会与段数自相矛盾（那个字段的含义是"这份材料只有文档级一段"）。
       */
      documentLevelOnly: false,
      warnings: [],
      anomalies: [],
    },
    unassignedLineCount: resolved.unassigned.length,
    projectedLineCounts,
  };
}

function buildSegment(
  unit: ResolvedPlanUnit,
  index: number,
  scope: string,
  lineIndex: Map<string, PlanLine>,
  pages: ExtractedPage[],
  materialProposalId: string,
  projectedLineCounts: { source: number; referenceTranslation: number; notes: number },
): ProposedSegment {
  const title = unit.title;
  const sourceAssignments = unit.assignmentsByChannel.source;
  const referenceAssignments = unit.assignmentsByChannel.reference_translation;
  const notesAssignments = unit.assignmentsByChannel.notes;

  const sourceLines = resolvedLinesOf(lineIndex, sourceAssignments);
  const referenceLines = resolvedLinesOf(lineIndex, referenceAssignments);

  projectedLineCounts.source += sourceLines.length;
  projectedLineCounts.referenceTranslation += referenceLines.length;

  const text = joinTextLines(sourceLines.map((line) => line.text));
  const referenceText =
    referenceLines.length > 0 ? joinTextLines(referenceLines.map((line) => line.text)) : null;

  /*
   * `notes` 的**每一个范围**都拼进去（不是只取第一个）。
   * 空片段被过滤掉，但范围之间的顺序是源文档顺序 —— 逐字节确定。
   */
  const notesParts = notesAssignments
    .map((assignment) => joinTextLines(resolvedLinesOf(lineIndex, [assignment]).map((line) => line.text)))
    .filter((part) => part !== "");
  projectedLineCounts.notes += notesAssignments.reduce((sum, assignment) => sum + assignment.lines.length, 0);

  /*
   * `notes` 的两段内容必须分开：
   *
   * - **人写的语言点**（来自计划的 notes 通道）—— 那是人的结构输入；
   * - **系统加的语义说明** —— 它每段都要有，且措辞固定。
   *
   * 合并成一句会让"人写的部分"与"系统写的部分"再也分不开，
   * 而复核者需要能区分这两者。
   */
  const systemNote =
    referenceText === null
      ? "该单元**没有参考译文范围** —— 有的翻译讲义确实只给语言点，因此这**不**阻断。"
      : "referenceTranslation 来自源件的**课程**译文区块（由人工分段计划指定范围）。" +
        "它是**课程材料**，不是唯一正确译法，也不是官方答案。";

  const notesText = [...notesParts, systemNote].filter((part) => part !== "").join("\n\n");

  // 页码跨度来自**原文范围**（参考译文可能在同一页，也可能不在）
  const fromPage = sourceLines[0]?.page ?? 1;
  const toPage = sourceLines[sourceLines.length - 1]?.page ?? fromPage;

  const assetsInSegment = new Set([...sourceLines, ...referenceLines].map((line) => line.assetKey));
  const representationAssetKey = assetsInSegment.size === 1 ? [...assetsInSegment][0] : null;

  const quote = pickQuoteForLines(sourceLines, pages);

  const anomalies: SourceAnomaly[] = [];

  return {
    id: segmentIdOf(`${scope}:${materialProposalId}`, "translation", index + 1),
    materialProposalId,
    kind: "translation_passage",
    order: index,
    title,
    representationAssetKey,
    anchor: {
      // 页码锚点只在**单一表示**下成立（与自动分段同一条判据）
      pageStart: representationAssetKey === null ? null : fromPage,
      pageEnd: representationAssetKey === null ? null : toPage,
      quote,
    },
    audioAssetKey: null,
    text,
    transcript: null,
    referenceTranslation: referenceText,
    notes: notesText,
    evidence: {
      cues: [
        `人工分段计划：单元「${title}」（计划校验和 ${scope}）`,
        // **每一个**范围都列出来 —— 被计入覆盖率的范围必须在证据里可见
        ...sourceAssignments.map((assignment) => `原文范围 ${describeAssignment(assignment)}`),
        ...(referenceAssignments.length === 0
          ? ["（该单元没有参考译文范围）"]
          : referenceAssignments.map((assignment) => `参考译文范围 ${describeAssignment(assignment)}`)),
        ...notesAssignments.map((assignment) => `讲解范围 ${describeAssignment(assignment)}`),
      ],
      lineSpan: `p${fromPage}–p${toPage}（${sourceLines.length} 行原文${referenceLines.length > 0 ? `，${referenceLines.length} 行参考译文` : ""}）`,
      observedQuestionNumbers: [],
      // 结构完全来自人 —— 不是"只靠文件夹标签"
      folderLabelOnly: false,
    },
    reviewRequired: true,
    reviewNotes: [
      "该段的**结构**来自人工分段计划（不是自动判据），但计划**不是**复核记录 —— " +
        "请确认生成出来的边界/通道划分确实是你想要的那一份，再签 review.json。",
      ...(referenceText === null ? ["该单元没有参考译文范围。"] : []),
    ],
    anomalies,
  };
}

/** 人可读地描述一条指派（**只含坐标，不含正文**）。 */
function describeAssignment(assignment: ResolvedPlanAssignment): string {
  const { assetKey, page, lineStart, lineEnd } = assignment.range;
  return `${assetKey} p${page}:${lineStart}–${lineEnd}`;
}

/**
 * 为一段挑可核对的引文。
 *
 * 与自动分段同一条纪律：引文必须**真的**出现在该页 `rawText` 里，
 * 核对不上就**不给引文**，而不是给一段看起来像样的假引文。
 */
function pickQuoteForLines(slice: PlanLine[], pages: ExtractedPage[]): string | null {
  for (const line of slice) {
    const trimmed = line.text.trim();
    if (trimmed.length < 12) continue;
    if (!/[\p{L}\p{N}]/u.test(trimmed)) continue;
    const page = pages.find((item) => item.page === line.page);
    if (!page) continue;
    const quote = trimmed.slice(0, 120);
    if (page.rawText.includes(quote)) return quote;
    const squeezed = quote.replace(/\s+/g, " ");
    if (page.rawText.replace(/\s+/g, " ").includes(squeezed)) return quote;
  }
  return pickStableQuote(pages).quote;
}

// ---------------------------------------------------------------------------
// 计划模式的候选证据
// ---------------------------------------------------------------------------

// 类型本身住在 `types.ts`（它是候选元数据的一部分，必须与候选同源）。
// 这里只提供**构造器**与**摘要输入**，避免两处各写一份字段清单。

/** 一段计划的**通道行数**（计数，不含正文）。 */
export interface PlanChannelLineCounts {
  source: number;
  referenceTranslation: number;
  notes: number;
}

export function planProjectionMismatch(
  projected: PlanChannelLineCounts,
  counted: PlanChannelLineCounts,
): string | null {
  const channels: [keyof PlanChannelLineCounts, string][] = [
    ["source", "原文"],
    ["referenceTranslation", "参考译文"],
    ["notes", "讲解"],
  ];
  const diffs = channels.filter(([key]) => projected[key] !== counted[key]);
  if (diffs.length === 0) return null;

  return (
    `人工分段计划的投影与覆盖率统计不一致：` +
    diffs.map(([key, label]) => `${label} ${projected[key]}/${counted[key]} 行`).join("、") +
    `。这意味着某个被计入覆盖率的范围**没有进入投影** —— 候选会静默缺内容。` +
    `这是一个**必须修复的流水线缺陷**；工具刻意不产出这份候选。`
  );
}

/** 自动模式的证据（**默认**，与计划无关）。 */
export function automaticSegmentationEvidence(): SegmentationModeEvidence {
  return {
    mode: "automatic",
    planDigest: null,
    planSchemaVersion: null,
    planAuthor: null,
    planCreatedAt: null,
    unitCount: 0,
    channelLineCounts: { source: 0, referenceTranslation: 0, notes: 0, ignoredFurniture: 0 },
    unassignedLineCount: 0,
    unassignedCoordinates: [],
  };
}

export function plannedSegmentationEvidence(
  plan: SegmentationPlanFile,
  planDigest: string,
  lineCounts: { source: number; referenceTranslation: number; notes: number; ignoredFurniture: number },
  unassigned: { assetKey: string; page: number; line: number }[],
): SegmentationModeEvidence {
  return {
    mode: "human_planned",
    planDigest,
    planSchemaVersion: plan.schemaVersion,
    planAuthor: plan.author,
    planCreatedAt: plan.createdAt,
    unitCount: plan.units.length,
    channelLineCounts: lineCounts,
    unassignedLineCount: unassigned.length,
    unassignedCoordinates: unassigned.slice(0, 200),
  };
}

/**
 * 计划证据的**规范摘要**（进入 `segmentationDigest` 的输入）。
 *
 * ── 为什么需要单独一个函数 ──
 *
 * `mode` 与 `planDigest` 必须参与候选身份，否则"把自动结果换成计划结果"
 * 对复核不可见。但 `unassignedCoordinates` 是**诊断细节**
 * （它已经由计划结构唯一确定），纳入摘要只会让"多列几条坐标"这种
 * 纯展示变化无谓地改变候选身份。
 *
 * 因此这里只摘要**决定结构的东西**，其中包括 `unassignedLineCount` ——
 * 从"有未指派"变成"没有"是真实的结构变化。
 */
export function segmentationModeDigest(evidence: SegmentationModeEvidence): string {
  const canonical = {
    mode: evidence.mode,
    planDigest: evidence.planDigest,
    planSchemaVersion: evidence.planSchemaVersion,
    unitCount: evidence.unitCount,
    channelLineCounts: evidence.channelLineCounts,
    unassignedLineCount: evidence.unassignedLineCount,
  };
  return createHash("sha256").update(JSON.stringify(canonical), "utf8").digest("hex");
}
