import Link from "@/components/ui/study-link";
import { ArrowRight, ChartNoAxesCombined, FileDown, Printer } from "lucide-react";
import { requireViewer, getRepositories } from "@/lib/study-request";
import { todayISO } from "@/lib/date";
import { getRecallSummary } from "@/services/drill-reminders";
import { fourWeeks, learningActivity } from "@/services/learning-activity";
import { PrintReport } from "@/components/account/print";

export const dynamic = "force-dynamic";
export const metadata = { title: "深度分析" };

export default async function InsightsPage() {
  const viewer = await requireViewer();
  if (!viewer.pro) return (
    <section className="member-panel member-locked">
      <span className="member-icon"><ChartNoAxesCombined size={22} /></span>
      <h1>四周学习报告</h1>
      <p>按周对比学习时间与任务完成情况，结合到期笔记决定下一步。可打印报告或导出每天的训练明细。</p>
      <Link className="member-btn" href="/membership">查看 Pro 方案 <ArrowRight size={17} /></Link>
      <Link className="member-link" href="/progress">查看免费学习进度</Link>
    </section>
  );
  const repos = await getRepositories();
  const profile = repos.learner.getProfile();
  if (!profile) return (
    <section className="member-panel member-locked">
      <h1>开始记录学习</h1>
      <p>设置学习目标和时间，第一次练习保存后即可查看报告。</p>
      <Link href="/onboarding" className="member-btn">开始设置 <ArrowRight size={17} /></Link>
    </section>
  );
  const today = todayISO();
  const days = learningActivity(repos, profile.id, today);
  const recall = getRecallSummary(repos, profile.id, today);
  const { weeks, summary, diff, advice } = fourWeeks(days, profile.createdAt, recall.due);
  const peak = Math.max(1, ...weeks.map(w => w.minutes));
  return <>
    <div className="member-admin-title">
      <div className="member-heading">
        <h1>四周学习报告</h1>
        <p>{days[0].date} 至 {today} · Summit Six Pro</p>
      </div>
      <div className="report-buttons">
        <a className="member-btn secondary" href="/api/report" download><FileDown size={16} />导出明细</a>
        <PrintReport><Printer size={16} />打印 / PDF</PrintReport>
      </div>
    </div>
    <dl className="member-metrics">
      <div><dt>学习分钟</dt><dd>{summary.minutes}</dd></div>
      <div><dt>学习天数</dt><dd>{summary.active}</dd></div>
      <div><dt>训练记录</dt><dd>{summary.sessions}</dd></div>
      <div><dt>完成任务</dt><dd>{summary.tasks}</dd></div>
    </dl>
    <div className="member-pair">
      <section className="member-panel">
        <h2>每周用时</h2>
        <ol className="report-chart">
          {weeks.map(week => <li key={week.from}>
            <div className="flex justify-between gap-1">
              <span>{week.from.slice(5)} 至 {week.to.slice(5)}</span>
              <b>{!week.observed ? "未建档" : week.minutes + " 分钟"}</b>
            </div>
            <div className="report-bar"><div style={{ width: (week.minutes / peak * 100) + "%" }} /></div>
            {week.observed > 0 && <p className="member-small">{week.active} 天有训练 · 完成 {week.tasks} 项任务{week.observed < 7 ? " · 已建档 " + week.observed + " 天" : ""}</p>}
          </li>)}
        </ol>
      </section>
      <section className="member-panel member-suggestion">
        <h2>下次怎么练</h2>
        <p>{advice}</p>
        <Link href={recall.due ? "/review" : "/today"} className="member-link">
          {recall.due ? "打开复习" : "打开今日计划"}<ArrowRight size={16} />
        </Link>
        <hr />
        <h3>时间对比</h3>
        <p>{diff === null ? "建档满 14 天且上一个 7 天有练习时，显示两周用时差。" :
          diff === 0 ? "近 7 天用时和前 7 天相同。" :
            "近 7 天比前 7 天" + (diff > 0 ? "多" : "少") + "练了 " + Math.abs(diff) + " 分钟。"}
        </p>
        <p className="member-small">今天的用时仍在累计。这里只统计已记录的投入，能力变化请对照独立完成的新卷。</p>
      </section>
    </div>
  </>;
}
