import { ArrowRight, CheckCircle2, ChevronDown, CircleDashed, RotateCcw } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CoachPick } from "@/components/coach-pick";
import { PageHeader } from "@/components/ui/panel";
import { TRACK_LABELS, type CoachTrack } from "@/domain/coach";
import { formatDisplayDate, todayISO } from "@/lib/date";
import { getRepositories } from "@/lib/study-request";
import { coachHome } from "@/services/coach";
import { getOnboardingState } from "@/services/onboarding";
import { ReturnToPractice, trackIcons } from "../library-ui";

export const metadata = { title: "三分钟短课" };
export const dynamic = "force-dynamic";

const tracks = Object.keys(TRACK_LABELS) as CoachTrack[];

export default async function CoachPage({ searchParams }: { searchParams: Promise<{ track?: string }> }) {
  const repos = await getRepositories();
  const { profile, skillProfile, onboarded } = getOnboardingState(repos);
  if (!onboarded || !profile) redirect("/onboarding");
  const home = coachHome(repos, profile.id, todayISO(), skillProfile);
  const { items } = home;
  const params = await searchParams;
  const active = tracks.find((track) => track === params.track);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <ReturnToPractice />
      <PageHeader title="三分钟短课" lead="第一题学方法，换一句试着用。短课与真题分开记录。"
        aside={
          <div className="min-w-48">
            <p className="tabular text-sm text-content-soft">已通过复练 {home.passed} / {items.length} · 到期 {home.dueCount}</p>
            <progress aria-label="已通过复练的短课" max={items.length} value={home.passed} className="mt-2 block h-1.5 w-full overflow-hidden rounded-full accent-accent" />
          </div>
        } />
      {!active ? <CoachPick home={home} source="coach" /> : null}
      <nav aria-label="按专项筛选短课" className="flex flex-wrap gap-1.5">
        {([undefined, ...tracks]).map((track) => (
          <Link key={track ?? "all"} href={track ? `/practice/coach?track=${track}` : "/practice/coach"}
            aria-current={active === track ? "page" : undefined}
            className="inline-flex min-h-10 items-center rounded-sm border border-edge bg-surface-raised px-3.5 text-sm font-medium text-content-soft transition-colors hover:border-accent/40 hover:text-accent aria-[current=page]:border-accent aria-[current=page]:bg-accent aria-[current=page]:text-surface-raised">
            {track ? TRACK_LABELS[track] : "全部"}
          </Link>
        ))}
      </nav>
      <div className={active ? "" : "grid items-start gap-3 md:grid-cols-2"}>
        {(active ? [active] : tracks).map((track) => {
          const Icon = trackIcons[track];
          const lessons = items.filter((item) => item.track === track);
          return (
            <details key={track} open={!!active || track === tracks[0]}
              className="group/track min-w-0 rounded-xl border border-edge bg-surface-raised px-4 open:pb-4 sm:px-5">
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 text-base font-semibold text-content hover:text-accent">
                <Icon aria-hidden className="size-5 text-accent" />{TRACK_LABELS[track]}
                <span className="ml-auto text-[13px] font-normal text-content-soft">
                  已通过 {lessons.filter(item => item.phase === "passed").length} / {lessons.length}
                </span>
                <ChevronDown aria-hidden className="size-4 text-content-soft group-open/track:rotate-180 motion-safe:transition-transform" />
              </summary>
              <ul className="mt-3 -mb-2 divide-y divide-edge border-t border-edge">
                {lessons.map(({ id, title, phase, state }, index) => {
                  const Status = phase === "passed" ? CheckCircle2 : phase === "due" ? RotateCcw : CircleDashed;
                  return (
                    <li key={id}>
                      <Link prefetch={false} href={`/practice/coach/${id}`}
                        className="group flex items-center justify-between gap-3 py-3 text-sm">
                        <span className="min-w-0">
                          <span className="block font-medium leading-relaxed text-content transition-colors group-hover:text-accent">{title}</span>
                          <span className={`mt-1 flex items-center gap-1.5 text-xs ${phase === "due" || phase === "open" ? "font-medium text-accent" : "text-content-soft"}`}>
                            <Status aria-hidden className="size-3.5 shrink-0" />
                            <span className="tabular">{index < 2 ? "基础" : index < 4 ? "进阶" : "综合"} {index + 1} ·</span>
                            {phase === "passed" ? "两轮复练已通过 · 回看方法" : phase === "open" ? "已答 1 题 · 接着练" :
                              phase === "due" ? "到期复练 · 先别看提示" : state?.dueOn ? `${formatDisplayDate(state.dueOn)} 起可复练 · 回看方法` : "未练 · 2 题起步"}
                          </span>
                        </span>
                        <ArrowRight aria-hidden className="mr-1 size-4 shrink-0 text-content-faint group-hover:text-accent motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}
      </div>
      <details className="group rounded-lg border border-edge bg-surface-raised px-5 text-sm leading-relaxed text-content-soft">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-content hover:text-accent">
          什么时候算练会了？
          <ChevronDown aria-hidden className="size-4 group-open:rotate-180 motion-safe:transition-transform" />
        </summary>
        <p>第一轮先学方法。隔天复练，两题交完才看讲解。两题全对再隔 3 天测一次。连续两轮复练都全对，该课通过。答错或跳过，完成这轮后隔天再练。遇到休息日，回来再做就行。</p>
        <p className="mt-2 pb-5">每课有 6 道原创题，用完后轮换旧题巩固。结果单独记录，只反映这些短题的表现，写译选项练习不能代替独立写作和翻译。</p>
      </details>
    </div>
  );
}
