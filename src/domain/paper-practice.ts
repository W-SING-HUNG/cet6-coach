import { SKILL_LABELS, type Skill } from "./types";

/** 纸质分项只记录本人核对的一个代表题。保存错因有助选练，不产生客观分数。 */
export const PAPER_RESULTS = {
  wrong: "首答有误", unsure: "猜对或没把握", pending: "待核对", correct: "首答正确",
};

export const PAPER_CAUSES = {
  pivot: {
    skill: "listening", label: "错过转折", lessonId: "listening-pivot",
    action: "重听转折前后各一句，写出说话人最后的决定。再换一段长对话，只听一次，说出改变主意的原因。",
  },
  detail: {
    skill: "listening", label: "听混人物或数字", lessonId: "listening-detail",
    action: "画两列，左边记人物，右边记对应的数字和单位。换一道细节题，只听一遍后按人物逐行复述。",
  },
  attitude: {
    skill: "listening", label: "听错态度", lessonId: "listening-attitude",
    action: "复听含评价的句子，分别写下观点和说话人。换一组录音，先判断赞成、保留还是反对，再看选项。",
  },
  lecture: {
    skill: "listening", label: "没抓住讲座主线", lessonId: "listening-lecture",
    action: "合上原文，用一句话讲出讲座的结论。换一段讲话，分别记下主张和例子，核对是否把例子当成了主旨。",
  },
  scope: {
    skill: "reading", label: "忽略限定范围", lessonId: "reading-scope",
    action: "圈出原句和选项的范围词，比较时间、对象、程度。换一道细节题，指出一个错误选项具体扩大了什么。",
  },
  paraphrase: {
    skill: "reading", label: "没认出同义替换", lessonId: "reading-paraphrase",
    action: "遮住答案，给题干定位词找一对原文改写。再换一组段落匹配题，用两组对应表达证明选择。",
  },
  logic: {
    skill: "reading", label: "混淆因果或转折", lessonId: "reading-logic",
    action: "在原文画出原因和结果之间的箭头。再做一道新题，写出哪个选项颠倒了方向或把相关当因果。",
  },
  cloze: {
    skill: "reading", label: "词性或搭配错误", lessonId: "reading-cloze",
    action: "先遮住备选词，写出空格需要的词性和搭配。换一个新空，填完后检查单复数及前后逻辑。",
  },
  thesis: {
    skill: "writing", label: "没有回应题目", lessonId: "writing-thesis",
    action: "圈出题目要求和讨论对象，把立场压缩成一句。换一道作文题，先写中心句，再核对有没有遗漏题目要求。",
  },
  argument: {
    skill: "writing", label: "论据撑不起观点", lessonId: "writing-argument",
    action: "给薄弱的一段补上具体例子和解释。换一个主题，写三句话，分别表达观点、例子和两者的联系。",
  },
  cohesion: {
    skill: "writing", label: "衔接不清", lessonId: "writing-cohesion",
    action: "写清相邻两句的逻辑关系，再选择连接词。重写另一段，让读者能说出每个代词指向谁。",
  },
  accuracy: {
    skill: "translation", label: "漏译或错译信息", lessonId: "translation-accuracy",
    action: "把原句拆成人物、动作、范围和数字，逐项核对。换一句做同样的清单，合上参考译文再译。",
  },
  verb: {
    skill: "translation", label: "谓语或主干出错", lessonId: "translation-verb",
    action: "先找主语和核心动作，写出最短的完整英文句，再补修饰。换一句长句，检查主谓一致和时态。",
  },
  aspect: {
    skill: "translation", label: "时态或时间关系", lessonId: "translation-aspect",
    action: "在纸上标出动作的起点和终点，再决定时态。换一句含时间提示的原句，译后解释选择依据。",
  },
} as const;

export type PaperCause = keyof typeof PAPER_CAUSES;
export interface PaperPractice {
  paper: string;
  question: string;
  skill: Skill;
  result: keyof typeof PAPER_RESULTS;
  cause?: PaperCause;
  answer?: string;
  expected?: string;
}

export function paperCue(practice: PaperPractice) {
  return `${practice.paper} · ${SKILL_LABELS[practice.skill]} · ${practice.question}`;
}

export function paperDetail(practice: PaperPractice) {
  return [
    [PAPER_RESULTS[practice.result], practice.cause && PAPER_CAUSES[practice.cause]?.label].filter(Boolean).join(" · "),
    practice.answer && "首答 · " + practice.answer,
    practice.expected && "核对依据 · " + practice.expected,
  ].filter(Boolean).join("\n");
}

const skillPractice = {
  listening: { lessonId: "listening-pivot", action: "只听一遍，写下答案和关键词。核对原文后，换一段没听过的录音检验。" },
  reading: { lessonId: "reading-logic", action: "先写下支持选项的原句，再比对干扰项。换一篇文章，限时找出一条新证据。" },
  writing: { lessonId: "writing-argument", action: "先写中心句，再补一条例证。换一个题目，用同样方法独立写一段，请人复核。" },
  translation: { lessonId: "translation-verb", action: "先译句子主干，再补时间、数量和范围。换一个长句独立翻译，对照后请人复核。" },
};

export function paperMethod(practice: Pick<PaperPractice, "skill" | "cause" | "result">) {
  const base = skillPractice[practice.skill];
  if (practice.result === "pending") {
    return { lessonId: base.lessonId, action: practice.skill === "writing" || practice.skill === "translation"
      ? "保留首稿，请老师圈出一处影响表达的问题。带着批注独立改写，再对照修改前后的差异。"
      : "先用配套答案核对这道题，写下可以支持答案的原句。没有依据前，先保留待核对状态。" };
  }
  return practice.cause ? PAPER_CAUSES[practice.cause] : base;
}
