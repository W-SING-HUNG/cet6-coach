<h1 align="center">
  <img src="public/icons/icon-512.png" alt="" width="42" height="42" align="absmiddle">
  &nbsp;Summit Six
</h1>

<p align="center"><strong>用六级真题安排每日练习与复习</strong></p>

<p align="center">纸上答题，电脑计时，换题复测。</p>

<p align="center">
  <a href="https://github.com/W-SING-HUNG/cet6-coach/archive/refs/heads/master.zip"><strong>下载 ZIP</strong></a> ·
  <a href="#quick-start">快速开始</a> ·
  <a href="#study">试做一题</a>
</p>

<p align="center">
  <picture>
    <source media="(max-width: 900px)" srcset="docs/images/today-mobile.png">
    <img src="docs/images/today.png" width="100%" alt="今日计划示例。已完成 15 分钟复习，下一项是阅读，包含 22 分钟练习和 8 分钟复盘。">
  </picture>
</p>
<p align="center">今日示例　<a href="docs/images/today.png?raw=true">桌面原图</a> · <a href="docs/images/today-mobile.png?raw=true">手机原图</a></p>

**临时少了半小时，计划怎么变？** 上图中，今天原计划学 120 分钟，已复习 15 分钟。把当天总时间改成 90 分钟，系统会保留复习记录，重新安排剩下的 75 分钟。下一项阅读从 30 分钟缩到 20 分钟，其中 15 分钟练习、5 分钟复盘。

阅读做到一半，可以记下页码和题号，下次接着练。做完没来得及订正，就选「待复盘」。今天要休息，已完成的任务会保留，本轮截止日不变。[了解计时和暂停](docs/study-guide.md#today)

## 从初诊到复测

Summit Six 是一款在自己电脑上运行的大学英语六级（CET-6）备考工具。你可以沿用手里的试卷、录音和讲义，每天打开「今日」，就能看到先练什么、练多久。

1. **初诊定起点。** 设定目标和每周可用时间，完成初诊，查看各项表现和建议先练的内容。
2. **完成一项练习。** 按任务提示准备材料，独立作答。可以用内置计时器，也可以练完后补录用时。
3. **留下一道代表题。** 在纸质练习中记下卷名、题号和第一次的答案。把猜对的题标为「猜对或没把握」，选出最主要的错因。
4. **隔几天再做。** 打开「复习」，先遮住答案说出依据，再独立复做。换一道没见过的题，检查同一个问题是否还会出现。
5. **拿新卷检验。** 在「进度」查看训练记录，在「计划」核对整卷表现，决定下一轮继续补哪一项，或试着减少训练量。

### 选择一轮训练

- **寒假强化**　默认六周，可按返校日期调整。听力、阅读、写作和翻译轮练，给整卷模拟单独留出连续的 130 分钟。
- **四周阅读**　集中练阅读。用两套不同试卷的同类阅读题做摸底与复测，比较第一次作答的正确率和用时。

[六周学习指南](docs/study-guide.md) · <a href="#materials">四科练法</a> · <a href="#guidance">建议依据</a>

<a id="quick-start"></a>

## 快速开始

首次启动时，电脑需要联网，程序会自动准备所需文件。学习时请保持启动窗口打开。

1. 安装 [Node.js 24 或更高版本](https://nodejs.org/)，保留随附的 npm。
2. [下载完整项目](https://github.com/W-SING-HUNG/cet6-coach/archive/refs/heads/master.zip)，解压到固定文件夹。
3. **Windows** 双击 `Start-Summit.cmd`。<br>**macOS / Linux** 在解压后的文件夹打开终端，运行 `node scripts/launch.mjs --accounts`。
4. 看到「Summit Six 已就绪」后，打开 [本机登录页](http://127.0.0.1:3110)。免费注册，保存恢复密钥，完成初诊，再打开「今日」。

**已有个人版记录？** 继续用 `Start-CET6.cmd` 或 `node scripts/launch.mjs`，打开 [个人版](http://127.0.0.1:3100)。两个入口分别保存记录。[首次设置与换机](docs/getting-started.md)

<a id="materials"></a>

## 四科分别怎么练？

做完纸质真题，先对照答案自行核对。在练习页选一个错因，就能看到对应的练法。把建议填入「下次怎么做」，随练习一起保存。

- **听力**　错过转折，重听前后各一句，写下说话人最后的决定。
- **阅读**　忽略限定范围，圈出原句和选项里的范围词，找出选项扩大了哪一处。
- **写作**　论据撑不起观点，给这一段补一个例子，再解释它如何支持观点。
- **翻译**　漏译或错译信息，列出人物、动作、范围和数字，逐项核对译文。

**配合讲义和录音**　听力用真题配套原声。使用瑞斯拜讲义时，可在强化任务中选择本机资料或单个 MP3。首听后，给没听清的句子设置循环，再回到原速核对。[查看材料用法](docs/study-guide.md#materials)

**还没准备好真题**　先到「练习」选一节短课。共 **30 节原创短课、180 道例题**，涵盖词汇、长难句、听力策略、阅读、写作和翻译。

<p align="center">
  <picture>
    <source media="(max-width: 900px)" srcset="docs/images/practice-mobile.png">
    <img src="docs/images/practice.png" width="100%" alt="练习页示例。继续阅读短课「识破选项里多出来的结论」，或选择词汇、长难句、听力策略、写作和翻译。">
  </picture>
</p>
<p align="center">三分钟短课　<a href="docs/images/practice.png?raw=true">桌面原图</a> · <a href="docs/images/practice-mobile.png?raw=true">手机原图</a></p>

<a id="study"></a>

## 试做一道阅读题

选自短课「识破选项里多出来的结论」。[查看电脑和手机上的阅读界面](docs/study-guide.md#questions)

> A new filter may reduce noise in recordings made indoors.

**哪个选项保留了原文的条件和语气？**

- A. The filter eliminates indoor noise.
- B. The filter may help in any setting.
- C. Indoor recordings could sound cleaner.

<details>
<summary>展开答案，核对三个选项</summary>

**选 C。** 原文说室内录音的噪声可能减少。*Indoor* 保留了使用场景，*could* 保留了 *may* 表达的不确定性。

- **选了 A**　*Eliminates* 把「可能减少」写成了「完全消除」。
- **选了 B**　*May* 保留了原文语气，*any setting* 却把「室内」扩大到了所有环境。

**下次怎么做**　先圈出表示场景和语气的词，再逐项比较。哪个词扩大了适用范围？哪个词把可能性说成了确定的结果？

</details>

### 错题隔多久再练？

做纸质阅读时，如果把「部分」看成「全部」，可以把错因记为「忽略限定范围」。系统会为重点笔记安排三轮核对。从第三轮起，可以换题自测。

- **第 1 天**　遮住答案，说清原文限定了什么。
- **第 3 天**　独立复做，找出错误选项里扩大范围的词。
- **第 7 天**　换一道陌生题，记下新题号和判断依据。
- **换题答对至少 14 天后**　再做一道新题，看这次能否独立识别陷阱。

以上日期按准时复习计算。没想起来，次日回到第一轮。晚做则从实际核对日计算下一次间隔。积压较多时，系统会减少新加入的重点笔记。[了解复习安排](docs/study-guide.md#review)

<a id="guidance"></a>

## 练习建议从哪里来？

以 **600+ 冲刺** 为例，听力目标是 25 题答对 23 题，阅读目标是 30 题答对 27 题。假设刚独立完成本轮第一套限时新卷，阅读已达标，听力首次答对的题数会怎样影响下一步？

| 听力 | 下次怎么练 |
| --- | --- |
| 12/25 | 拆成短片段盲听，只听写卡住的两三句，再换一段原速听一遍。 |
| 20/25 | 先完整听一组，重听错题附近的两句并复述，再换一组记录首答。 |
| 22/25 | 用原速限时做新题，只回放失分处，再换一段核对同类错误。 |

一次失分，先用新题核实。若相邻两套可比较的新卷中，听力都没达标且答对题数没有增加，系统会建议换一种练法。比如先盲听，再看原文答一次，分清是没听清，还是没读懂。

<details>
<summary>什么时候可以减少训练量？</summary>

寒假强化在本轮最后 14 天内看最近两次整卷表现。两套新卷都要独立完成，至少相隔 3 天，每次用时 120 至 130 分钟。听力和阅读需达到训练目标，写作和翻译分别复核通过。若还在等批改，拿到结果后可以在原记录补填。

再看复习负担。到期重点笔记不超过 6 条，没有逾期或上次没想起来的笔记时，可以试行每周两次、每次 30 分钟。最近一次验收满 28 天后，再用新卷复测。

</details>

这些题数用于选择练法和训练强度，不能直接换算成六级考试成绩。[查看进度与整卷标准](docs/study-guide.md#progress)

<a id="data"></a>

## 账号与数据

账号和学习记录保存在本机。多人共用一台电脑时，每人登录自己的账号。升级或换机前先关闭程序，再备份数据。

**中途离开**　看到「已暂存」，当天可以在同一标签页返回原题或复盘表。临时缩短时间，已开始的练习会保留。准备关闭标签页或退出账号时，请先提交。纸质练习想改天再做，选「还没做完」或「待复盘」保存停点。

**保存写作与翻译原稿**　日常练习会记录用时和反馈摘要。需要保留全文或请老师批改时，离开反馈页前点「下载原稿」。

**Free** 包含诊断、计划、计时练习、复习、整卷登记和学习进度。**Pro** 增加近 28 天的趋势分析、周间对比、复盘建议和报告导出。

[账号与会员](docs/getting-started.md#accounts) · [备份、恢复与换机](docs/getting-started.md#backup) · [常见问题](docs/getting-started.md#help)

<a id="development"></a>

## 开发指南

基于 Next.js、TypeScript 和 SQLite。使用 Node.js 24 和 `package.json` 指定的 pnpm 版本。在项目目录运行 `pnpm install --frozen-lockfile` 安装依赖。

`pnpm dev` 启动账号版（端口 3110），`pnpm dev:personal` 启动个人版（端口 3100）。

[贡献与测试](CONTRIBUTING.md) · [配置示例](.env.example) · [学习模型](content-policy/LEARNING_MODEL.md) · [研究依据](content-policy/EVIDENCE_BASE.md) · [材料规范](content-policy/PRODUCT_PRINCIPLES.md)

## Licensing

Copyright © 2026 W-SING-HUNG. Released under the [MIT License](LICENSE).

### What this licence does not cover

Third-party dependencies retain their [original licences](THIRD-PARTY-NOTICES.md). Examination papers and course materials are not included in this distribution or licensed by this project.

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before submitting changes.

## Content integrity

The exam-text check is a paste detector. Review material manually when passages have been reworded, reordered or translated. Report security issues through the [security policy](SECURITY.md).
