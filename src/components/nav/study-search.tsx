"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, CornerDownLeft, Search, X } from "lucide-react";
import { StudyDialog, StudyDialogTitle } from "@/components/ui/study-dialog";

export type LessonIndex = { title: string; subject: string; id: string }[];

const destinations = [
  ["今天的任务", "/today", "今日 学习 时间 暂停 继续"],
  ["阶段计划", "/plan", "寒假强化 四周阅读 日程"],
  ["整卷登记与复核", "/plan/mocks", "模拟 模考 成绩 写译"],
  ["讲义与课程", "/practice/courses", "瑞斯拜 B站 视频 听力 音频 材料"],
  ["纸质与在线真题", "/practice/papers", "试卷 真题库"],
  ["复习队列", "/review", "错题 笔记 复盘"],
  ["练习与短课", "/practice", "学习 专项"],
  ["学习概览", "/progress", "进度 用时 日历"],
  ["训练记录", "/progress?tab=records", "历史 进度"],
  ["诊断与错因", "/progress?tab=analysis", "分析 进度"],
  ["考试目标", "/settings#study-goal-mode", "设置 日期 600 分数"],
  ["学习时间与休息日", "/settings#time-preferences", "设置 每周"],
  ["使用说明", "/settings#study-help", "设置 数据 备份 存储 批改"],
];

const subscribe = () => () => {};
const keyboardLabel = () => /Mac|iPad|iPhone/.test(navigator.platform) ? "⌘ K" : "Ctrl K";

export function StudySearch({ lessons }: { lessons: LessonIndex }) {
  const [open, setOpen] = useState(false);
  const shortcut = useSyncExternalStore(subscribe, keyboardLabel, () => "Ctrl K");
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  function toggle(next: boolean) {
    setOpen(next);
    if (next) setQuery("");
  }
  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.repeat || event.defaultPrevented || !(event.ctrlKey || event.metaKey)
        || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
      if (document.querySelector('[role="dialog"]') && !panel.current) return;
      event.preventDefault();
      toggle(!open);
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [open]);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const match = (text: string) => terms.every(term => text.toLowerCase().includes(term));
  const links = destinations.filter(([title, , hint]) => match(title + " " + hint));
  const courses = query.trim() ? lessons.filter(l => match(l.subject + " " + l.title + " 短课")) : [];
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!panel.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const list = [...panel.current.querySelectorAll<HTMLElement>("input, a")];
    const index = list.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    if (event.key === "Enter" && index === 0) {
      event.preventDefault();
      list[1]?.click();
    } else if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      list[(index + (event.key === "ArrowUp" ? -1 : 1) + list.length) % list.length].focus();
    }
  }
  return (
    <StudyDialog open={open} onOpenChange={toggle} trigger={
      <button className="search-trigger" aria-label="查找功能和短课" aria-keyshortcuts="Control+k Meta+k">
        <Search aria-hidden size={18} /><span>快速查找</span><kbd>{shortcut}</kbd>
      </button>
    }>
      <StudyDialogTitle className="sr-only">查找功能和短课</StudyDialogTitle>
      <div className="search-box" ref={panel} onKeyDown={navigate}>
        <div>
          <Search size={20} aria-hidden />
          <input data-initial-focus type="search" value={query} autoComplete="off" aria-label="查找功能和短课"
            placeholder="搜索功能、科目、短课…" onChange={e => {
              setQuery(e.target.value);
              panel.current?.querySelector("ul")?.scrollTo(0, 0);
            }} />
          <button aria-label="关闭查找" onClick={() => toggle(false)}><X size={18} aria-hidden /></button>
        </div>
        <p role="status" className="sr-only">找到 {links.length + courses.length} 项</p>
        <ul>
          {links.map(([title, href]) => <li key={href}>
            <Link prefetch={false} href={href} onNavigate={() => toggle(false)}>
              <ArrowUpRight size={17} aria-hidden />{title}
            </Link>
          </li>)}
          {courses.map(({ id, title, subject }) => <li key={id}>
            <Link prefetch={false} href={`/practice/coach/${id}`} onNavigate={() => toggle(false)}>
              <BookOpen size={16} aria-hidden /><span>{title}</span><small>{subject}</small>
            </Link>
          </li>)}
          {!courses.length && !links.length && <li className="p-6 text-center text-sm">没有匹配项。试试「阅读」「讲义」或「休息日」。</li>}
        </ul>
        <footer>↑ ↓ 选择　<CornerDownLeft size={14} aria-hidden /> 打开　 Esc 关闭</footer>
      </div>
    </StudyDialog>
  );
}
