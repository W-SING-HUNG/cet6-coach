/** Split only a generated title with the currently scheduled duration.
 * Preserve custom titles, previous estimates and continuation labels. */
export function taskLabel(title: string, minutes: number | null): string {
  if (minutes === null) return title;
  const parts = /^(补做：)?(词汇巩固|词汇训练|阅读训练|写作训练|翻译训练|听力训练)[ ：]([0-9]+) 分钟(（第二[项篇]）)?$/.exec(title);
  if (!parts || Number(parts[3]) !== minutes) return title;
  return (parts[1] ?? "") + parts[2] + (parts[4] ?? "");
}
