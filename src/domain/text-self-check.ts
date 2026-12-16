/** 英文练习的计数口径。缩写和连字符复合词算一个词，标点、纯数字不算词。 */
export function countEnglishWords(text: string): number {
  return text.match(/[a-z]+(?:['’-][a-z]+)*/gi)?.length ?? 0;
}

export function describeWordCount(words: number, min: number, max: number): string {
  const difference = words < min ? `还差 ${min - words} 词达到下限`
    : words > max ? `比上限多 ${words - max} 词` : "在本题要求范围内";
  return `字数约 ${words} 词，本题要求 ${min}–${max} 词，${difference}。`;
}

export type TextSelfCheck =
  | { kind: "writing"; words: number; source: string; points: string[] }
  | { kind: "translation"; words: number; source: string; points: string[]; reference: string; identical: boolean };
