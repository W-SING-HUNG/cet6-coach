import { describe, expect, it } from "vitest";
import { readingGuide } from "@/domain/reading-clues";

const group = { passage: null, paragraphs: null };
const question = {
  kind: "mcq" as const, blankId: null, statement: null, stem: "Why did the city build more paths?",
  options: [{ id: "C", label: "Safer cycling routes." }, { id: "D", label: "All traffic stopped." }],
};

describe("交卷后定位原文", () => {
  it("仔细阅读只截取原文，不改写标点、大小写或数字，并提示核对错选的限定词", () => {
    const sentence = "The city spent 3.5 million on Safer cycling routes!";
    const passage = "Paths varied. " + sentence + " Noise dropped.";
    const guide = readingGuide({ ...group, passage }, question, "C", "D");
    expect(guide.instruction).toContain("All");
    expect(guide.excerpts).toHaveLength(1);
    const excerpt = guide.excerpts[0];
    expect(excerpt.text).toBe(sentence);
    expect(excerpt.marks.map(({ start, end }) => sentence.slice(start, end))).toEqual(["city", "Safer", "cycling", "routes"]);
  });

  it("同一词重复、仅题干重合、答案未知和没有篇章时均不猜依据", () => {
    for (const passage of ["cycling cycling cycling", "The city built paths.", "According to the author, cycling.", null]) {
      expect(readingGuide({ ...group, passage }, question, "C", null).excerpts).toEqual([]);
    }
    expect(readingGuide({ ...group, passage: "Safer cycling routes." }, question, "missing", "D").excerpts).toEqual([]);
  });

  it("匹配题按段落标签精确回看，不按相似度猜段落，不重复展示", () => {
    const paragraphs = [{ label: "A", text: "Cycling is fun." }, { label: "AA", text: "On two wheels." }];
    const prompt = { ...question, kind: "matching_statement" as const, statement: "Cycling is popular." };
    const guide = (answer: string, chosen: string | null) => readingGuide({ ...group, paragraphs }, prompt, answer, chosen);
    expect(guide("AA", "A").excerpts.map((e) => e.text)).toEqual(["On two wheels.", "Cycling is fun."]);
    expect(guide("AA", "AA").excerpts).toHaveLength(1);
    expect(guide("AA", null).excerpts[0].marks).toEqual([]);
    expect(guide("B", "A").excerpts).toEqual([]);
  });

  it("选词只标出唯一的原空位，保留上下文，不填入答案或猜测缺失空位", () => {
    const prompt = { ...question, kind: "banked_cloze_blank" as const, blankId: "2" };
    const guide = (passage: string) => readingGuide({ ...group, passage }, prompt, "entered", null);
    const passage = "word ".repeat(80) + "she [2] the room. [22]";
    const excerpt = guide(passage).excerpts[0];
    const [{ start, end }] = excerpt.marks;
    expect(passage).toContain(excerpt.text);
    expect(excerpt.text.slice(start, end)).toBe("[2]");
    expect(excerpt.text).not.toContain("entered");
    expect(guide("[22]").excerpts).toEqual([]);
    expect(guide("[2] or [2]").excerpts).toEqual([]);
  });
});
