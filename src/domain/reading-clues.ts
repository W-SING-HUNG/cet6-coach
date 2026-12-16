/** 只在交卷后用于定位原文。不判断语义、不修改原文、不参与评分。 */
interface Material {
  passage: string | null;
  paragraphs: { label: string; text: string }[] | null;
}

interface Prompt {
  kind: "banked_cloze_blank" | "matching_statement" | "mcq";
  blankId: string | null;
  statement: string | null;
  stem: string | null;
  options: { id: string; label: string }[];
}

interface Excerpt {
  title: string;
  text: string;
  marks: { start: number; end: number }[];
}

export interface ReadingGuide {
  instruction: string;
  excerpts: Excerpt[];
}

const common = new Set((
  "the and but for nor with from this that these those not any was were has have had are can may will " +
  "could would should might about there what when where which why how does did they their them than " +
  "according following passage author says suggest suggests most likely true refer paragraph"
).split(" "));

function tokens(text: string) {
  return text.matchAll(/[a-z]+(?:['’][a-z]+)?|\d+(?:[.,]\d+)*/gi);
}

function keywords(text: string | null) {
  const words = new Set<string>();
  for (const [word] of tokens(text ?? "")) {
    const key = word.toLowerCase();
    if ((key.length >= 3 && !common.has(key)) || /^\d/.test(key)) words.add(key);
  }
  return words;
}

function markWords(title: string, text: string, words: Set<string>): Excerpt {
  const marks = [];
  for (const match of tokens(text)) {
    if (words.has(match[0].toLowerCase())) {
      marks.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return { title, text, marks };
}

export function readingGuide(
  group: Material, question: Prompt, answer: string, chosen: string | null,
): ReadingGuide {
  const excerpts: Excerpt[] = [];
  const passage = group.passage ?? "";
  if (question.kind === "banked_cloze_blank") {
    const marker = "[" + question.blankId + "]";
    const at = question.blankId ? passage.indexOf(marker) : -1;
    if (at >= 0 && passage.indexOf(marker, at + marker.length) < 0) {
      const start = Math.max(0, at - 110);
      excerpts.push({
        title: "空格前后原文",
        text: passage.slice(start, at + marker.length + 110),
        marks: [{ start: at - start, end: at - start + marker.length }],
      });
    }
    return { instruction: "先看空格两侧，判断缺什么词性。再把答案读进句子，检查搭配和句意。", excerpts };
  }

  if (question.kind === "matching_statement") {
    const target = group.paragraphs?.find((p) => p.label === answer);
    const other = group.paragraphs?.find((p) => p.label === chosen);
    const words = keywords(question.statement);
    if (target) {
      excerpts.push(markWords("答案段落 " + target.label, target.text, words));
      if (other && other !== target) excerpts.push(markWords("你选的段落 " + other.label, other.text, words));
    }
    return {
      instruction: "把陈述拆成“谁、做了什么、结果怎样”，逐项核对。高亮只表示用词相同，同义改写也可能是关键。",
      excerpts,
    };
  }

  const words = keywords(question.stem);
  const answerWords = keywords(question.options.find((o) => o.id === answer)?.label ?? null);
  const selected = question.options.find((o) => o.id === chosen)?.label;
  const qualifier = chosen !== answer && selected?.match(/\b(all|always|never|only|every|none|must|entirely)\b/i)?.[0];
  // 只扫描当前题的文章一次。至少两个不同的实词或数字，且有一个与答案相同。
  let best = 0;
  let candidate = "";
  if (answerWords.size > 0) {
    for (const sentence of passage.split(/(?<=[.!?])\s+|[\r\n]+/)) {
      const line = sentence.trim();
      if (line.length > 480) continue;
      let hits = 0;
      let answerHits = 0;
      for (const word of keywords(line)) {
        if (answerWords.has(word)) answerHits++;
        if (words.has(word) || answerWords.has(word)) hits++;
      }
      if (hits >= 2 && answerHits > 0 && hits + answerHits > best) {
        best = hits + answerHits;
        candidate = line;
      }
    }
  }
  if (candidate) {
    excerpts.push(markWords("用词重合的原文片段 · 请核实上下文", candidate, new Set([...words, ...answerWords])));
  }
  const instruction = qualifier
    ? "你选的选项里有 “" + qualifier + "”。原文也有这么强的限定吗？对照前后句检查范围。"
    : candidate ? "试着用自己的话复述这句话，再核对选项的主体、范围和因果。仅凭相同用词不能确定答案。"
    : "先用题干里的人名、数字或关键词定位，再核对前后句。留意同义改写、转折和限定词。";
  return { instruction, excerpts };
}
