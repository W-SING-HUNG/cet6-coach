<p align="center">
  <img src="public/icons/icon-192.png" alt="Summit Six" width="84" height="84">
</p>

<h1 align="center">Summit Six</h1>

<p align="center"><strong>把纸上的六级真题，变成每天可以执行的学习计划。</strong></p>
<p align="center">CET-6 · Local-first · Windows / macOS / Linux</p>

<p align="center">
  <a href="#quick-start">快速开始</a> ·
  <a href="#study">训练与复习</a> ·
  <a href="#materials">真题与课程</a> ·
  <a href="#data">数据管理</a> ·
  <a href="#development">开发指南</a>
</p>

---

Summit Six 是一款本地运行的大学英语六级备考工具。**纸上答题，电脑上安排训练和复习。** 打开「今日」，就能看到先练哪一项、预计用时，以及哪些错题该再做一次。

<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/images/study-setup-mobile.png">
    <img src="docs/images/study-setup.png" alt="Summit Six 学习设置，可选择考试日期、600+ 冲刺目标，拖动滑杆调整工作日与周末的学习时长" width="100%">
  </picture>
</p>

<a id="quick-start"></a>

## 快速开始

准备一台电脑、一个现代浏览器和 [Node.js 24 或更高版本](https://nodejs.org/)。安装 Node.js 时保留 npm。

1. [下载 Summit Six](https://github.com/W-SING-HUNG/cet6-coach/archive/refs/heads/master.zip)，解压到固定的可写目录。
2. 按系统启动应用。首次启动需要联网安装依赖并完成构建。
3. 看到“Summit Six 已就绪”后，在同一台电脑打开 **[127.0.0.1:3100](http://127.0.0.1:3100)**。

| 系统 | 启动方式 |
| --- | --- |
| Windows | 双击根目录中的 `Start-CET6.cmd` |
| macOS / Linux | 在项目目录运行 `node scripts/launch.mjs` |

学习期间保持启动窗口打开。结束时先保存练习，再回到窗口按 `Ctrl+C`。

**第一次使用**　选择考试日期或「先学习，日期待定」，设置目标和学习时间，完成初诊。进入「计划」选择强化周期，核对整卷日期。以后直接打开「今日」。

<a id="study"></a>

## 训练与复习

| 你要做的事 | 打开 | 关键操作 |
| --- | --- | --- |
| 开始今天的训练 | 今日 | 按顺序完成任务，临时有事可缩短时间或休息 |
| 安排一段集中学习 | 计划 | 选择起止日，提前调整单日预算，预留整卷时间 |
| 练习一种方法 | 练习 | 选择短课，先看例题，再用新题复练 |
| 找回一道错题 | 复习 | 按卷名或题号搜索，先独立复做，再展开笔记 |
| 判断是否可以减量 | 进度 | 对照最近两份整卷、写译复核结果与未完成的复习 |

### 同样是听力失分，接下来练什么？

以 **600+ 冲刺**为例，听力训练线是 23 / 25。

| 本次首答 | 下一步 | 复练时看什么 |
| --- | --- | --- |
| 22 / 25 | 原速限时做一组新题，只回放失分处 | 换一段录音，只听一遍能否答对 |
| 12 / 25 | 先盲听一个短片段，核对原文，再听写卡住的两三句 | 换一段没听过的录音，能否听出关键信息 |

每次都保留原始答对题数。结合错题和听写记录，可以区分听辨困难、信息遗漏和选项误判。

### 用六周完成一轮训练

**摸底 → 专项训练 → 整卷检验 → 两次验收**。准备四套未做过的完整真题、配套原声和答案，平日专项另选材料。最后两套留给验收。

- **整卷日**　预留连续 130 分钟。平日只有两小时，可以单独为建议的整卷日留出 150 分钟，余下 20 分钟用于订正。
- **专项日**　听力先盲听，阅读先定位原文依据。写作与翻译先独立完成，再根据批改意见修订。纸质练习记录卷名、题号、首答和下一次的改法。
- **休息日**　默认周日、除夕和正月初一休息。临时改休会保留已完成的训练，计划仍在原定日期结束。

### 从作答到复盘

- **纸质专项**　从「今日」打开任务，准备讲义、试卷或录音。点「开始计时」，做完切到「复盘或保存进度」。使用自己的计时器时可直接记录。
- **在线阅读**　电脑上原文与题目并排，手机上可以来回切换。刷新后在同一标签页继续，计划内的阅读交卷时可校正用时。
- **整卷模考**　按写作、听力、阅读、翻译四个阶段连续计时。结束前会再次确认。到点停笔后晚点按钮，可以按 130 分钟登记。实际超时请保留真实用时。通过「计划 → 登记与核对整卷」查看差距、补录成绩或订正。
- **学习进度**　在「学习概览」看投入和能力估计，在「训练记录」回看练习，在「诊断与错因」决定下一步复查内容。

同一浏览器、同一网址下共享计时。切换普通任务前可暂停上一项，模考开始后须先结束或放弃计时。刷新恢复依赖浏览器本地存储，计时状态保留 24 小时。切到外部材料时计时继续，离开座位前请主动暂停普通练习。

### 让复习跟得上进度

每天自动选入 **0 至 2 条**重点笔记，优先处理首答错误、猜对的题和订正。待复习量增加时减少新增。反复犯错的题可以手动固定，其余练习保存在「复习 → 练习存档」。

| 时点 | 怎么练 |
| --- | --- |
| 第 1 天 | 遮住答案，复述错因和正确依据 |
| 第 3 天 | 独立复做，再核对答案 |
| 第 7 天 | 用同类新题验证，记录题号和判断依据 |
| 换题答对至少 14 天后 | 再做一道陌生题，检查能否保持 |

表中时间按准时完成计算。晚做从实际核对日重新计时，没想起来则次日回到第一轮。进度页分别统计三轮核对、换题答对和间隔复测。

### 什么时候可以减少训练量

以验收阶段最后 14 天内的最近两套独立新卷为准。两次至少相隔 3 天，每次限时 120 至 130 分钟，作文与翻译分别复核。

| 目标 | 每套听力 | 每套阅读 |
| --- | ---: | ---: |
| 常规训练 | 20 / 25 | 24 / 30 |
| 600+ 冲刺 | 23 / 25 | 27 / 30 |

这些题数用于调整训练强度。正式成绩以考试结果为准。两套均达线、到期笔记不超过 6 条，且没有逾期或上次没想起来的笔记时，可试行每周两次、每次 30 分钟。开学后可在「计划」调整频率、暂停或预约复测。

<a id="materials"></a>

## 真题与课程

**纸质真题可以直接使用。** 在「今日」选择对应科目，计时后记录有代表性的一题。每套卷沿用同一个名字，便于区分已练材料和验收新卷。

### 用讲义配合专项训练

在「计划」开启寒假强化，进入「今日」的听力、阅读、翻译或写作训练。把时间留给首答和订正，遇到具体难点再查「瑞斯拜 · 讲义与视频」。

- **找材料**　可直接用纸质版。在电脑上也可选择原目录「26下 → 六级」，保留子目录、讲义和音频原名。文件只在当前标签页使用，刷新后重新选择。听力按套号切换录音，做完后再展开原文。
- **按需看课**　「练习 → 课程材料」按科目列出视频选讲。点链接后在 B 站播放。在训练页填写停留时间或标记本讲已看完，随练习保存。视频讲次与讲义套号独立，见过的题留作练习。
- **接着听**　在练习页播放本地录音后，保存练习时会一并记住套号和播放位置。下次选择同一文件夹后，未听完的录音会定位到上次保存处，点播放继续。
- **按实际进度收尾**　选「还没做完」或「待复盘」并写下位置。有时间时，从「今日 → 查看停点」点「今天接着练」，只填这次新增的分钟数。如果需要缩短另一项未开始的专项，页面会提前说明。也可以留到本轮后续专项日，整卷和到期复习仍优先。做完订正再保存复盘笔记。

每项时长已包含复盘。超时后按当天余量缩减任务，提前完成不追加练习。本轮同科有至少三次完整分项记录后，参考最近至多五次的用时偏差，在当天预算内酌情多留 5 到 10 分钟。线上计划阅读交卷时可修正确认用时，手填分钟只用于安排和活动统计。

内置 **30 节短课、180 道例题**，覆盖词汇、长难句、阅读、听力策略、写作和翻译。短课进度单列。听力整卷请使用原版录音，写译收到批改意见后回到原卷更新结果。

已有电子材料的用户可以按下列格式准备本地内容包。

| 类型 | 默认入口 | 格式说明 |
| --- | --- | --- |
| 历年真题 | `private-content/cet6/papers/<package-dir>/paper.json` | [试卷结构、答案与媒体](docs/past-paper-package.md) |
| 课程讲义 | `private-content/courses/<course-id>/course.json` | [讲义、分段与题目关联](docs/course-package.md) |

<a id="data"></a>

## 数据管理

学习记录默认保存在 `data/cet6.db`，个人材料保存在 `private-content/`。写作和翻译练习结束时，可在反馈页下载原稿。

**升级或换机**　关闭应用，将 `data/`、`private-content/` 和另存的原稿复制到安全位置。将前两个目录放入新版的空目录，启动后在「进度」核对记录。

**恢复记录**　默认启动器会在启动、运行期间和退出时备份已有学习库。快照位于 `data/learning-backups/`。先关闭应用并另存当前数据，再双击 `Restore-Summit.cmd` 或运行 `node scripts/restore-study.mjs`。核对日期和记录数后输入 `RESTORE`。恢复会替换当前学习库。

<a id="development"></a>

## 开发指南

项目使用 Next.js、TypeScript 和 SQLite。开发环境采用 Node.js 24 和 `package.json` 指定的 pnpm 版本。

```bash
git clone https://github.com/W-SING-HUNG/cet6-coach.git
cd cet6-coach
pnpm install --frozen-lockfile
pnpm dev
```

| 目录 | 职责 |
| --- | --- |
| `src/app/` · `src/components/` | 页面、交互与服务端操作 |
| `src/domain/` | 训练时间分配、整卷判断、评分与复习规则 |
| `src/services/` | 训练流程、任务提交、跨周期进度 |
| `src/repositories/` · `src/db/` | 数据访问、事务与结构迁移 |
| `src/content/` | 短课、材料解析和内容包校验 |

自定义数据目录和本机地址见 [环境变量示例](.env.example)。开发服务器默认地址为 `http://127.0.0.1:3100`。

```bash
pnpm lint
pnpm typecheck
pnpm test:ci
pnpm build
pnpm exec playwright install chromium
pnpm e2e
```

开发与验证细节见 [贡献指南](CONTRIBUTING.md)。训练规则见 [学习模型](content-policy/LEARNING_MODEL.md)、[研究依据](content-policy/EVIDENCE_BASE.md) 和 [材料规范](content-policy/PRODUCT_PRINCIPLES.md)。

## Licensing

Copyright © 2026 W-SING-HUNG. Released under the [MIT License](LICENSE).

### What this licence does not cover

Third-party dependencies retain their [original licences](THIRD-PARTY-NOTICES.md). Examination papers and course materials are not included in this distribution or licensed by this project.

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before submitting changes.

## Content integrity

The exam-text check is a paste detector. Review material manually when passages have been reworded, reordered or translated. Report security issues through the [security policy](SECURITY.md).
