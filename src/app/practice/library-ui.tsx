import Link from "next/link";
import {
  ArrowLeft, ArrowRight, BookMarked, BookOpen, CalendarCheck2, FileText, FolderOpen, Headphones,
  Languages, ListTree, PenLine, type LucideIcon,
} from "lucide-react";
import { TRACK_LABELS, type CoachTrack } from "@/domain/coach";
import type { StudyCycle } from "@/domain/models";
import { formatDisplayDate } from "@/lib/date";
import type { CoachHome } from "@/services/coach";
import { Panel } from "@/components/ui/panel";

export const trackIcons: Record<CoachTrack, LucideIcon> = {
  reading: BookOpen, vocabulary: BookMarked, grammar: ListTree, listening: Headphones,
  writing: PenLine, translation: Languages,
};

export function TrackLinks({ home }: { home: CoachHome }) {
  return (
    <ul className="grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-6">
      {(Object.keys(TRACK_LABELS) as CoachTrack[]).map((track) => {
        const Icon = trackIcons[track];
        const items = home.items.filter((item) => item.track === track);
        const due = items.filter((item) => item.phase === "due").length;
        const open = items.filter((item) => item.phase === "open").length;
        return (
          <li key={track}>
            <Link href={`/practice/coach?track=${track}`}
              className="track-card group flex h-full flex-col items-center gap-2 rounded-lg border border-edge bg-surface-raised px-1 py-4 transition-colors hover:border-accent/40 sm:flex-row sm:justify-start sm:gap-3 sm:px-4">
              <span className="track-glyph" data-track={track}>
                <Icon aria-hidden className="size-5 motion-safe:transition-transform motion-safe:group-hover:-rotate-6" />
              </span>
              <span className="min-w-0 text-center sm:text-left">
                <span className="block text-sm font-semibold text-content">{TRACK_LABELS[track]}</span>
                <span className="mt-0.5 block text-xs text-content-soft">
                  {open ? `${open} 课待续` : due ? `${due} 课到期` : `${items.length} 节短课`}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ReturnToPractice() {
  return (
    <Link href="/practice" className="group inline-flex min-h-10 w-fit items-center gap-2 text-sm font-medium text-content-soft hover:text-accent">
      <ArrowLeft aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:-translate-x-1" />返回练习
    </Link>
  );
}

export function PaperGuide({ cycle, today }: { cycle: StudyCycle | null; today: string }) {
  const scheduled = Boolean(cycle?.intensiveMinutes && cycle.endOn >= cycle.startOn);
  const canLog = scheduled && cycle && cycle.startOn <= today;
  return (
    <Panel as="div">
      <h2 className="flex items-center gap-2 text-base font-semibold text-content">
        <FileText aria-hidden className="size-5 text-accent" />用纸质真题练习
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-content-soft">
        无需导入试卷。准备好配套音频，独立计时做完四部分，核对答案并复核写译。
      </p>
      <p className="mt-2 text-sm leading-relaxed text-content-soft">
        {canLog ? "登记实际用时和答对题数，查看本轮验收进度。"
          : scheduled && cycle ? `${formatDisplayDate(cycle.startOn)} 开始后，可在阶段计划里登记整卷。`
          : "想记录整卷表现，可以先在阶段计划里安排集中训练。"}
      </p>
      <Link href={scheduled ? "/plan/mocks" : "/plan"}
        className="group mt-3 inline-flex min-h-11 items-center gap-2 rounded-sm bg-accent-soft px-4 text-sm font-medium text-accent hover:bg-accent/15">
        <CalendarCheck2 aria-hidden className="size-4" />
        {canLog ? "前往整卷验收" : scheduled ? "看验收标准" : "了解阶段计划"}
        <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
      </Link>
    </Panel>
  );
}

/** 内容库空时给出可核实的路径和步骤，避免将普通 PDF 误作可直接导入的内容包。 */
export function InstallGuide({ kind, directory }: { kind: "course" | "content"; directory: string }) {
  const paper = kind === "content";
  const label = paper ? "试卷" : "课程";
  const commands = [
    { label: "校验格式", command: `pnpm ${kind}:validate` },
    { label: "预演导入", command: `pnpm ${kind}:import` },
    { label: "确认后导入", command: `pnpm ${kind}:import --commit` },
  ];
  return (
    <Panel className="min-w-0">
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-md bg-accent-soft text-accent">
          <FolderOpen aria-hidden className="size-6" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-content">{paper ? "还没有导入任何试卷" : "还没有导入任何课程包"}</h2>
          <p className="mt-0.5 text-[13px] text-content-soft">
            {paper ? "纸质卷可以直接练。在线答题需先导入试卷包。" : "可以自行导入已获使用许可的课程包。"}
          </p>
        </div>
      </div>
      <details className="mt-4 border-t border-edge text-sm">
        <summary className="min-h-11 cursor-pointer py-3 font-medium text-accent">查看{label}包导入步骤</summary>
      <p className="text-sm leading-relaxed text-content-soft">
        请使用规范的{label}包，不能直接导入 PDF。把包放到下方目录，在程序根目录按顺序运行命令。遇到报错先停止，成功导入后刷新本页。
      </p>
      <code className="mt-2 block rounded-sm bg-surface px-3 py-2.5 text-[13px] break-all text-content">{directory}</code>
      <ol className="my-3 divide-y divide-edge">
        {commands.map(({ label, command }, index) => (
          <li key={command} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
            <span className="text-sm font-medium text-content"><span className="mr-2 text-accent">{index + 1}.</span>{label}</span>
            <code className="select-all text-[13px] break-all text-content-soft">{command}</code>
          </li>
        ))}
      </ol>
      <p className="text-[13px] text-content-soft">包格式见 <code className="break-all">{paper ? "docs/past-paper-package.md" : "docs/course-package.md"}</code></p>
      </details>
    </Panel>
  );
}
