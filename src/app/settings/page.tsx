import { redirect } from "next/navigation";
import Link from "next/link";
import { getViewer, getRepositories } from "@/lib/study-request";
import { getOnboardingState } from "@/services/onboarding";
import { ArrowDown, BookOpenCheck, ChevronDown, Database, FileCheck } from "lucide-react";
import { PageHeader, Panel } from "@/components/ui/panel";
import { SettingsForms } from "./settings-forms";
import { DEFAULT_ONBOARDING } from "@/services/onboarding";
import { todayISO } from "@/lib/date";

export const metadata = { title: "设置" };
export const dynamic = "force-dynamic";

/**
 * 设置。
 *
 * ── 宽度 ──
 * 属于 `focused` 外壳（AppShell 判定 /settings 是表单类路由），
 * 因此画布宽度由 `[data-shell="focused"] .app-canvas` 统一给出。
 * 页面里**刻意不再写** `max-w-2xl` —— 两处并存的宽度规则正是"某处忘了改"的来源。
 *
 * 窄宽度在这里是**表单工效**的选择而不是妥协：设置项是短标签 + 短输入，
 * 拉满 1440 只会让标签与输入框之间隔着半米。这是"任务决定宽度"的正面例子。
 */
export default async function SettingsPage() {
  const repos = await getRepositories();
  const state = getOnboardingState(repos);
  if (!state.onboarded || !state.profile) redirect("/onboarding");

  const viewer = await getViewer();
  const startupBackup = process.env.SUMMIT_STARTUP_BACKUP;
  const savedAt = startupBackup && /^\d{13}$/.test(startupBackup)
    ? new Date(Number(startupBackup)).toLocaleString("zh-CN", { hour12: false })
    : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="设置" lead="目标和时间分别保存。临时改时间可去「今日」。"
        aside={
          <nav aria-label="设置分区" className="flex items-center gap-5 text-sm font-medium text-accent">
            <a href="#time-preferences" className="inline-flex min-h-10 items-center gap-1 hover:underline">
              时间与休息日 <ArrowDown className="size-4" aria-hidden />
            </a>
            <a href="#study-help" className="inline-flex min-h-10 items-center gap-1 hover:underline">
              使用说明 <ArrowDown className="size-4" aria-hidden />
            </a>
          </nav>
        }
      />
      {viewer && <Link href="/account" className="member-settings-link"><span className="min-w-0"><span className="block truncate">{state.profile.displayName}</span><span className="block truncate text-sm font-normal text-content-soft">{viewer.email}</span></span><span className="shrink-0">管理账号 →</span></Link>}
      <SettingsForms profile={state.profile} goal={state.goal} defaults={DEFAULT_ONBOARDING} today={todayISO()} />
      <Panel id="study-help" className="scroll-mt-24">
        <h2 className="mb-2 text-lg font-semibold">使用说明</h2>
        <div className="divide-y divide-edge">
          <Help title="训练建议依据" icon={BookOpenCheck}>
            <p>阅读和词汇按答案核对。初诊样本少时只展示本次表现。日常写译提供原文对照和检查清单，表达质量需要人工复核。</p>
            <p>纸质卷按你登记的题数、用时和复核结果给出建议。在「阶段计划」可以查看判断依据和订正记录。答对题数不能直接换算成六级成绩。</p>
          </Help>
          <Help title="数据与存储" icon={Database}>
            {viewer ? <>
              <p>学习进度按账号保存在这台电脑。退出后再登录同一账号可以接着学。</p>
              <p>更换电脑前请关闭程序，妥善备份整个 data/accounts 目录。账号密码和恢复密钥请单独保管。</p>
              <p>练习草稿和计时保留在当前浏览器。共用电脑时请使用独立的浏览器用户并在用完后退出。</p>
            </> : <>
            <p>学习记录默认存放在本机 <code>data/cet6.db</code>，没有云端同步。</p>
            {startupBackup === "custom" ? (
              <p>当前使用自定义学习库，请单独备份。下方恢复工具仅适用于默认学习库。</p>
            ) : (
              <>
                <p>{savedAt ? `本次启动前已备份并校验（${savedAt}）。` : startupBackup === "pending"
                  ? "本次启动时还没有学习记录可备份。" : "当前未检测到启动器的备份状态。"}
                  使用 <code>Start-CET6.cmd</code> 时，启动前、运行中每 15 分钟和正常退出时都会自动备份已有记录。</p>
                <p><code className="break-all">data/learning-backups</code> 保留最近 3 个备份日的记录，另留升级前、恢复前各 1 份。快照包含个人学习数据，请勿分享。</p>
              </>
            )}
            <p>恢复默认库前先关闭启动窗口，双击 <code>Restore-Summit.cmd</code>，选择编号并输入 <code>RESTORE</code> 确认。需要撤回时，重新运行并选择「恢复之前」。</p>
            <p>同一台电脑上的备份无法防止硬盘损坏，也不包含自备材料或下载的原稿。请定期关闭应用，将整个程序文件夹和原稿另存到安全的外部设备。</p>
            <p>日常写作和翻译只保存练习时间及反馈摘要。离开反馈页前，请点「下载原稿」保存文本。初诊作答可在诊断结果里回看。</p>
            <p>使用默认启动器时，请在同一台电脑打开 <code className="break-all">http://127.0.0.1:3100</code>。</p>
            </>}
          </Help>
          <Help title="材料和批改" icon={FileCheck}>
            <p>自备真题、原声和答案，完成纸质整卷后登记听读答对数。作文和翻译收到批改意见后，在原卷上更新复核结果。</p>
          </Help>
        </div>
      </Panel>
    </div>
  );
}

function Help({ title, icon: Icon, children }: {
  title: string; icon: typeof Database; children: React.ReactNode;
}) {
  return (
    <details className="group">
      <summary className="flex min-h-12 items-center gap-2 text-sm font-medium">
        <Icon className="size-4 text-accent" aria-hidden />{title}
        <ChevronDown className="ml-auto size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-2 pb-4 text-sm leading-relaxed text-content-soft">{children}</div>
    </details>
  );
}
