import type { CoachQuestion } from "@/domain/coach";

// 保持正确选项和每个干扰项各自的解释相邻，选项顺序调整时不拆散。
type Choice = [option: string, explanation: string];
export function question(
  stem: string, cue: string, prompt: string, correct: CoachQuestion["correct"],
  a: Choice, b: Choice, c: Choice,
): CoachQuestion {
  return { stem, cue, prompt, correct, options: [a[0], b[0], c[0]], feedback: [a[1], b[1], c[1]] };
}
