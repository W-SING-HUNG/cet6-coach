"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FileCheck2, FileWarning, History } from "lucide-react";
import { answerDraftStore, forgetAnswerDraft, type DraftIdentity, type DraftStatus } from "@/lib/answer-draft";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";
import { Button } from "@/components/ui/button";

export function useAnswerDraft<T>(identity: DraftIdentity | undefined, initial: T, decode: (input: unknown) => T | null) {
  const [store] = useState(() => answerDraftStore(identity, initial, decode));
  const { status, value } = useSyncExternalStore(store.subscribe, store.snapshot, store.serverSnapshot);
  return { value, status, dirty: value !== store.serverSnapshot().value, patch: store.patch, finish: store.finish, saved: status === "stored" || status === "restored" };
}

/** A first edit reserves the assignment, never the answer. Typing and audio updates
 * must not send another request while a save is pending or the connection is down. */
export function useTaskStart(pending: boolean, reserve: () => Promise<boolean>, onUnavailable: () => void) {
  const requested = useRef(false);
  const [state, setState] = useState<"ready" | "failed" | "unavailable">("ready");

  function markStarted() {
    if (!pending || requested.current) return;
    requested.current = true;
    setState("ready");
    reserve().then(ok => {
      if (!ok) {
        setState("unavailable");
        onUnavailable();
      }
    }).catch(() => setState("failed"));
  }

  const warning = pending && state !== "ready" ? (
    <p role="alert" className="flex flex-wrap items-center justify-center gap-x-3 rounded-sm bg-warn-soft px-3 py-2 text-sm leading-relaxed text-warn">
      {state === "unavailable" ? "这项安排已变化，请先回到今日确认。" : <>
        暂时无法同步练习状态，调整时间前请重试。
        <button type="button" className="min-h-11 font-semibold underline" onClick={() => {
          requested.current = false;
          markStarted();
        }}>重新同步</button>
      </>}
    </p>
  ) : null;
  return { markStarted, warning };
}

/** Clear after a successful write even when the browser missed its reply. */
export function SubmittedDraft({ slot }: { slot: string }) {
  useEffect(() => { forgetAnswerDraft(slot); }, [slot]);
  return null;
}

const copy = {
  stored: ["已暂存", "草稿已暂存", "在当前标签页刷新或返回这道练习，可以接着作答。交卷后才会计入学习记录。"],
  restored: ["已恢复", "已恢复上次作答", "已回到上次停下的位置。核对后可以继续作答，交卷后才会计入学习记录。"],
  temporary: ["仅本页", "浏览器暂时无法保存草稿", "仍可在本页继续作答。刷新或离开可能丢失内容，请先复制要保留的文字。"],
  outdated: ["未恢复", "旧草稿无法恢复", "题目有变化或草稿不完整。请按当前题目作答，新输入会替换旧草稿。"],
} as const;

export function DraftIndicator({ status, drill }: { status: DraftStatus; drill?: "paper" | "notes" }) {
  const [open, setOpen] = useState(false);
  if (status === "empty") return null;
  const [label, defaultTitle, detail] = copy[status];
  const warning = status === "temporary" || status === "outdated";
  const title = !warning && drill && status === "restored" ? "已恢复练习草稿" : defaultTitle;
  const Icon = warning ? FileWarning : status === "restored" ? History : FileCheck2;
  return (
    <StudyDialog open={open} onOpenChange={setOpen} trigger={
      <button type="button" className={"draft-indicator " + (warning ? "text-warn" : "text-accent")}
        aria-label={title + "，查看草稿说明"} title={title}>
        <Icon aria-hidden size={16} />
        <span aria-live="polite">{label}</span>
      </button>
    }>
      <div className="space-y-4 overflow-y-auto p-6">
        <StudyDialogTitle className="text-lg font-semibold">{title}</StudyDialogTitle>
        <p className="text-sm leading-6 text-content-soft">
          {!warning && drill ? <>今天在这个标签页里刷新或返回，可以继续填写。点保存后才会记入学习记录。
            {drill === "paper" && "想改天接着练，请选「还没做完」或「待复盘」并保存进度。"}</> : detail}
        </p>
        {!warning && <p className="text-sm leading-6 text-content-soft">仅限当前标签页。请在关闭标签页或退出账号前{drill ? "保存" : "提交"}，换设备不能接续。</p>}
        <Button block onClick={() => setOpen(false)}>继续作答</Button>
      </div>
    </StudyDialog>
  );
}
