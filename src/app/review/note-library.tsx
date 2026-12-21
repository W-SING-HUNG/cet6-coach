"use client";

import { sessionArgs } from "@/lib/study-session";
import { useState, useTransition } from "react";
import { ChevronDown, NotebookPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea, ToggleChip } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { formatDisplayDate, relativeDay } from "@/lib/date";
import type { RecallNote } from "@/services/drill-reminders";
import type { CheckInput } from "@/services/note-review";
import { addToReviewAction, saveNoteCheckAction } from "./note-actions";

type Entry = Omit<RecallNote, "paperPractice"> & { checkOn: string | null };
type Mode = "available" | "rest" | "locked";
const filters = { due: "待复习", upcoming: "未到期", complete: "已核对", transfer: "换题验证", journal: "练习存档" };
const outcomes = { checked: "课内核对", missed: "没想起来", recalled: "独立复现", transfer: "新题做对" };
const batch = 6;

function canVerify(item: Entry, today: string) {
  return item.complete ? !!item.checkOn && item.checkOn <= today :
    item.round === 3 && !!item.dueOn && item.dueOn <= today;
}

export function NoteLibrary({ notes, today, mode }: { notes: Entry[]; today: string; mode: Mode }) {
  const groups = {
    journal: notes.filter(note => note.journal),
    due: notes.filter(note => note.dueOn && note.dueOn <= today),
    upcoming: notes.filter(note => note.dueOn && note.dueOn > today),
    complete: notes.filter(note => note.complete),
    transfer: notes.filter(note => canVerify(note, today)),
  };
  const [filter, setFilter] = useState<keyof typeof filters>(
    groups.due.length ? "due" : groups.transfer.length ? "transfer" : groups.upcoming.length ? "upcoming" : groups.complete.length ? "complete" : groups.journal.length ? "journal" : "due",
  );
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(batch);
  const [message, setMessage] = useState("");
  const shown = groups[filter].filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()));
  const verified = notes.filter(item => item.verified).length;
  const retained = notes.filter(item => item.retained).length;

  return (
    <Panel id="notes" aria-labelledby="note-heading" className="scroll-mt-24">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="note-heading" className="flex items-center gap-2 text-lg font-semibold">
          <NotebookPen aria-hidden className="size-5 text-accent" />复习笔记
        </h2>
        {notes.length > 0 && (
          <p className="tabular text-[13px] text-content-soft">
            复习 {notes.length - groups.journal.length} 条 · 新题自测通过 {verified} · 其中间隔复测通过 {retained}
          </p>
        )}
      </div>
      {notes.length === 0 ? (
        <p className="mt-2 text-sm text-content-soft">完成强化训练后，笔记会留在这里。第二天就能开始第一轮回忆。</p>
      ) : (
        <>
          <p className="mt-2 text-sm leading-relaxed text-content-soft">
            {mode === "locked" ? "初一安心休息。今天只浏览，进度会保留。" :
              mode === "rest" ? "今天休息，不用补课。想主动加练时，可以展开笔记核对。" :
                "先遮住答案，复述错因和下次做法，再展开核对。和「今日」里的回忆练习共享进度。"}
          </p>
          <div className="my-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="筛选复习笔记">
            {(Object.keys(filters) as (keyof typeof filters)[]).map(key => (
              <ToggleChip key={key} active={key === filter} className={key === "journal" ? "col-span-2 min-h-11" : "min-h-11"} onClick={() => {
                setFilter(key); setLimit(batch); setQuery(""); setMessage("");
              }}>
                {filters[key]} <span className="ml-1 tabular">{groups[key].length}</span>
              </ToggleChip>
            ))}
          </div>
          {(query || groups[filter].length > batch) && (
            <Input type="search" aria-label="搜索当前笔记" className="mb-3 max-w-md" value={query}
              onChange={event => { setQuery(event.target.value); setLimit(batch); }}
              placeholder="搜索卷名、题号或训练名称" />
          )}
          {filter === "journal" && (
            <p className="mb-3 text-sm leading-relaxed text-content-soft">
              普通记录留在这里，不计入复习量或掌握数。每天自动选至多两条，优先首答有误、没把握的题和订正。
              当天选题会随新记录更新，已固定的条目不受影响。可以手动把重要记录加入复习。
            </p>
          )}
          {filter === "transfer" && (
            <p className="mb-3 text-sm leading-relaxed text-content-soft">
              从第三轮起，可用没做过的同类题自测。做对后至少隔 14 天再换题验证。自评只记录复习表现，不换算六级分数。
            </p>
          )}
          <div role="status" className="text-sm font-medium text-accent">
            {message && <p className="mb-3 rounded-sm bg-accent-soft px-3 py-2">{message}</p>}
          </div>
          <ul className="divide-y divide-edge border-y border-edge">
            {shown.slice(0, limit).map(item => (
              <NoteItem key={[item.id, item.history.length, filter].join("-")}
                item={item} today={today} mode={mode} onSaved={setMessage} />
            ))}
          </ul>
          {!shown.length && (
            <p className="py-3 text-sm text-content-soft">
              {query ? "没有找到匹配的笔记。" : filter === "due" ? "今天的笔记已核对完。" :
                filter === "journal" ? "目前没有单独存档的练习。" : filter === "transfer" ? "暂时没有可换题验证的笔记。" : filter === "upcoming" ? "没有未到期的笔记。" : "完成三轮核对后，笔记会保留在这里。"}
            </p>
          )}
          {shown.length > limit && (
            <Button variant="ghost" block onClick={() => setLimit(limit + batch)}>查看更多 · 还剩 {shown.length - limit} 条</Button>
          )}
          <details className="mt-3 text-[13px] leading-relaxed text-content-soft">
            <summary className="w-fit cursor-pointer py-2 font-medium">怎么安排下次复习？</summary>
            练习后隔 1 天、2 天、4 天各核对一次。错过后从实际核对日算起，没想起来就次日重练。
            已核对表示完成三轮。换题验证是其中可进行自测的笔记和第三轮到期笔记，不重复计入总数。新题做对后至少隔 14 天，再用另一题检查能否记住。结果来自自评。
          </details>
        </>
      )}
    </Panel>
  );
}

function NoteItem({ item, today, mode, onSaved }: {
  item: Entry; today: string; mode: Mode; onSaved: (message: string) => void;
}) {
  const [outcome, setOutcome] = useState<CheckInput["outcome"] | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const canSubmit = !item.journal && mode !== "locked" && item.history.at(-1)?.date !== today && (!item.dueOn || item.dueOn <= today);
  const verify = canVerify(item, today);
  const status = item.journal ? "仅存档 · 未排复习" : item.restGrace ? `第 ${item.round} 轮 · 休息顺延` : item.dueOn ? "第 " + item.round + " 轮 · " + relativeDay(item.dueOn, today) + "到期" :
    item.retained ? "间隔复测通过" : item.verified ? "新题自测通过" : "三轮已核对";

  function save(data: FormData) {
    if (pending || !outcome) return;
    setError("");
    onSaved("");
    startTransition(async () => {
      try {
        const result = await saveNoteCheckAction({
          taskId: item.id, dueOn: item.dueOn, date: today, outcome,
          ...(outcome === "transfer" ? {
            paper: String(data.get("paper")), question: String(data.get("question")), evidence: String(data.get("evidence")),
          } : {}),
        }, ...sessionArgs());
        if (!result.ok) { setError(result.error); return; }
        const next = result.nextOn ? formatDisplayDate(result.nextOn) + " 再复习。" :
          result.checkOn ? formatDisplayDate(result.checkOn) + " 起可换题验证。" : "已通过间隔复测。";
        onSaved("已记录「" + outcomes[outcome] + "」。" + next);
      } catch {
        setError("暂时无法确认保存结果，请刷新后查看。");
      }
    });
  }

  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-3 text-sm hover:text-accent">
          <span className="min-w-0">
            <span className="block [overflow-wrap:anywhere] font-medium">{item.title}</span>
            <span className="mt-1 block text-[13px] text-content-soft">
              {status}{item.checkOn && !verify && " · " + formatDisplayDate(item.checkOn) + " 起可换题"}
              {verify && " · 可换题验证"}
            </span>
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-accent motion-safe:transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-3 pb-4 text-sm leading-relaxed">
          <p className="rounded-sm bg-surface p-3 whitespace-pre-line [overflow-wrap:anywhere]">{item.note}</p>
          {item.history.length > 0 && (
            <details className="text-[13px] text-content-soft">
              <summary className="w-fit cursor-pointer py-1">核对记录 · {item.history.length} 次</summary>
              <ol className="space-y-1">
                {item.history.map(entry => (
                  <li key={entry.date} className="[overflow-wrap:anywhere]">
                    {entry.date} · {outcomes[entry.outcome]} {entry.evidence.split("\n").join(" · ")}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {item.journal && mode !== "locked" && (
            <div>
              <Button loading={pending} loadingText="正在加入…" variant="secondary" onClick={() => {
                setError("");
                startTransition(async () => {
                  try {
                    if (await addToReviewAction(item.id, today, ...sessionArgs())) {
                      onSaved("已加入复习，明天起可核对。遇休息日可顺延。");
                      return;
                    }
                  } catch { /* 刷新后可核对保存状态。 */ }
                  setError("未能确认加入结果，请刷新后查看「未到期」。");
                });
              }}>加入明日复习</Button>
              {error ? <p role="alert" className="text-danger">{error}</p> : null}
            </div>
          )}
          {canSubmit && (
            <form onSubmit={event => { event.preventDefault(); save(new FormData(event.currentTarget)); }}>
              <fieldset disabled={pending} className="space-y-3">
                <legend className="mb-2 font-medium">{mode === "rest" && "自愿加练 · "}这次表现如何？</legend>
                <div className="flex flex-wrap gap-2">
                  {(["missed", "recalled", "transfer"] as const).map(choice =>
                    (choice === "recalled" && item.complete) || (choice === "transfer" && !verify) ? null : (
                      <ToggleChip key={choice} active={outcome === choice} className="min-h-11" onClick={() => {
                        setOutcome(choice); setError("");
                      }}>{outcomes[choice]}</ToggleChip>
                    ))}
                </div>
                {outcome === "missed" && <p className="text-content-soft">保存后，明天从第一轮重新练习。</p>}
                {outcome === "transfer" && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                      <label>新题卷名<Input name="paper" required maxLength={80} placeholder="与练习记录的卷名保持一致" /></label>
                      <label>题号或题目<Input name="question" required maxLength={30} placeholder="如第 23 题" /></label>
                    </div>
                    <label className="block">判断依据
                      <Textarea name="evidence" required minLength={4} maxLength={150} rows={2} placeholder="核对答案后，写下支持你判断的关键词或原句" />
                    </label>
                    <p className="text-[13px] text-content-soft">只填独立完成并核对过的新题。该卷将不再作为陌生整卷。三项合计最多 158 字。</p>
                  </>
                )}
                {error && <p role="alert" className="text-danger">{error}</p>}
                {outcome && <Button type="submit" loading={pending} loadingText="保存中…" className="min-h-11 w-full sm:w-auto">保存本次核对</Button>}
              </fieldset>
            </form>
          )}
        </div>
      </details>
    </li>
  );
}
