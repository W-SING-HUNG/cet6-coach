export function CompletedSentence({ prompt, word }: { prompt: string; word: string }) {
  const blank = /_{2,}/.exec(prompt);
  if (!blank) return prompt;
  return <>
    {prompt.slice(0, blank.index)}
    <mark className="rounded-xs bg-accent-soft px-1 font-semibold text-accent">{word}</mark>
    {prompt.slice(blank.index + blank[0].length)}
  </>;
}
