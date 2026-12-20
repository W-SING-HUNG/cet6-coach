import { ArrowUpRight, BookOpen, BookMarked, Headphones, Languages, PenLine, PlayCircle } from "lucide-react";
import { CourseAccordion, CourseSection } from "@/components/ui/course-accordion";
import { Panel } from "@/components/ui/panel";
import { audioLabel, COURSE_GUIDES, COURSE_TRACKS, courseProgress, seriesLink, videoClock, videoLink } from "@/domain/course-guide";
import { drillContext, type DrillHistory } from "@/domain/drill-work";

const icons = { reading: BookOpen, listening: Headphones, writing: PenLine, translation: Languages, recall: BookMarked };

export function VideoShelf({ history }: { history: DrillHistory[] }) {
  const { resume } = drillContext(history);
  return (
    <Panel aria-label="瑞斯拜选讲">
      <h2 className="flex items-center gap-2 text-base font-semibold text-content">
        <PlayCircle aria-hidden className="size-5 text-accent" />瑞斯拜 · 26 下六级
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-content-soft">
        选一段解决当前难点。在「今日」的强化分项里可以打开本机讲义、记录视频停点。备考结果以独立练习和整卷为准。
      </p>
      <CourseAccordion>
        {COURSE_TRACKS.map(track => {
          const guide = COURSE_GUIDES[track];
          const { next, marks, watched, audio } = courseProgress(history, track);
          const pending = track !== "recall" && resume[track];
          const Icon = icons[track];
          return (
            <CourseSection key={track} value={track} count={guide.videos.length} watched={watched}
              title={<>
                <span className="track-glyph" data-track={track === "recall" ? "vocabulary" : track}>
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="min-w-0 font-semibold">
                  {guide.label}
                  {next && marks[next.id] && <span className="block text-xs font-normal text-accent">续看 · {videoClock(marks[next.id].seconds)}</span>}
                </span>
              </>}>
              {pending && <p className="mb-2 rounded-lg bg-accent-soft px-3 py-2 text-sm text-content [overflow-wrap:anywhere]">
                {pending.stage === "review" ? "待复盘" : "待续练"} · {pending.position}
              </p>}
              {audio && <p className="mb-2 text-sm text-accent">上次录音 · {audioLabel(audio)}</p>}
              <p className="mb-2 text-[13px] leading-relaxed text-content-soft [overflow-wrap:anywhere]">
                {guide.folder} / {guide.file}
              </p>
              <ul>
                {guide.videos.map((item, i) => {
                  const mark = marks[item.id];
                  const at = mark && !mark.watched ? mark.seconds : 0;
                  return (
                    <li key={item.id}>
                      <a className="flex min-h-11 items-center gap-2 rounded-md py-1 text-sm text-content hover:bg-accent-soft hover:text-accent"
                        href={videoLink(item, at)} target="_blank" rel="noreferrer noopener">
                        <span>{i + 1}. {item.topic}</span>
                        <span className="ml-auto shrink-0 text-xs text-content-soft tabular-nums">
                          {at ? `续看 ${videoClock(at)}` : mark?.watched ? "已看完" : videoClock(item.seconds)}
                        </span>
                        <ArrowUpRight aria-hidden className="size-4 shrink-0 text-accent" />
                      </a>
                    </li>
                  );
                })}
              </ul>
              <a className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent hover:underline"
                href={seriesLink(track)} target="_blank" rel="noreferrer noopener">
                在 B 站查看完整合集 <ArrowUpRight className="size-4" aria-hidden />
              </a>
            </CourseSection>
          );
        })}
      </CourseAccordion>
      <p className="mt-3 text-[13px] leading-relaxed text-content-soft">
        初次接触六级可先看
        <a className="mx-1 inline-flex min-h-8 items-center text-accent underline underline-offset-4"
          href="https://www.bilibili.com/video/BV1oTgA6hEcp/" target="_blank" rel="noreferrer noopener">预备课</a>。
        外刊留给有余力的日子。视频或讲义中已经见过的试题，留给日常练习，验收另选陌生卷。
      </p>
    </Panel>
  );
}
