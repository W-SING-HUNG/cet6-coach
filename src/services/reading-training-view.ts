import type { PaperGroup, PaperQuestion } from "@/content/paper";

export function formatPaperTitle(record: { year: number; session: string; variant: string }): string {
  const session = record.session === "June" ? "6 月" : record.session === "September" ? "9 月" : "12 月";
  return `${record.year} 年 ${session}${record.variant !== "single" ? ` · ${record.variant}` : ""}`;
}

/** 可作答的题型。V1 的判分覆盖这三个。 */
export type TrainableQuestionKind = "mcq" | "banked_cloze_blank" | "matching_statement";

/**
 * 面向作答界面的题目视图。
 *
 * 刻意**没有** `answer` / `answerParagraph` / `explanation` 字段：
 * 提交之前，正确答案不存在于客户端可达的数据里。
 * 这不是"记得别渲染"的约定，而是类型与数据流层面的保证。
 */
export interface TrainingQuestionView {
  id: string;
  number: number | null;
  order: number;
  kind: TrainableQuestionKind;
  /** mcq 的题干。 */
  stem: string | null;
  options: { id: string; label: string }[];
  /** 选词填空：空号（与 passage 中的 `[n]` 对应）。 */
  blankId: string | null;
  /** 长篇阅读：待匹配的陈述句。 */
  statement: string | null;
}

export interface TrainingGroupView {
  id: string;
  order: number;
  instructions: string | null;
  passage: string | null;
  paragraphs: { label: string; text: string }[] | null;
  wordBank: string[] | null;
  firstNumber: number | null;
  questions: TrainingQuestionView[];
}

export function toQuestionView(question: PaperQuestion): TrainingQuestionView | null {
  if (question.kind === "mcq") {
    return {
      id: question.id,
      number: question.number,
      order: question.order,
      kind: "mcq",
      stem: question.stem,
      options: question.options.map((option) => ({ id: option.id, label: option.label })),
      blankId: null,
      statement: null,
    };
  }
  if (question.kind === "banked_cloze_blank") {
    return {
      id: question.id,
      number: question.number,
      order: question.order,
      kind: "banked_cloze_blank",
      stem: null,
      options: [],
      blankId: question.blankId,
      statement: null,
    };
  }
  if (question.kind === "matching_statement") {
    return {
      id: question.id,
      number: question.number,
      order: question.order,
      kind: "matching_statement",
      stem: null,
      options: [],
      blankId: null,
      statement: question.statement,
    };
  }
  // 写作 / 翻译不是 V1 的可训练题型
  return null;
}

export function toTrainingGroupView(group: PaperGroup): TrainingGroupView {
  return {
    id: group.id,
    order: group.order,
    instructions: group.instructions,
    passage: group.passage,
    paragraphs: group.paragraphs,
    wordBank: group.wordBank,
    firstNumber: group.firstNumber,
    questions: group.questions.map(toQuestionView)
      .filter((question): question is TrainingQuestionView => question !== null),
  };
}
