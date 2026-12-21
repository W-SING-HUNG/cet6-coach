import { getRepositories, getViewer } from "@/lib/study-request";
import { todayISO } from "@/lib/date";
import { learningActivity } from "@/services/learning-activity";

export const dynamic = "force-dynamic";

export async function GET() {
  const viewer = await getViewer();
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (!viewer?.pro) return new Response(null, { status: viewer ? 403 : 401, headers });
  const repos = await getRepositories();
  const profile = repos.learner.getProfile();
  if (!profile) return new Response(null, { status: 404, headers });
  const today = todayISO();
  const rows = learningActivity(repos, profile.id, today);
  const csv = ["日期,学习分钟,训练记录,完成任务", ...rows.map(row =>
    [row.date, row.minutes, row.sessions, row.tasksCompleted].join(","))].join("\r\n");
  return new Response("\ufeff" + csv + "\r\n", { headers: {
    ...headers,
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="Summit-Six-' + today + '.csv"',
  } });
}
