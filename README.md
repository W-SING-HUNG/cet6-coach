<h1 align="center">
  <img src="public/icons/icon-512.png" alt="" width="42" height="42" align="absmiddle">
  &nbsp;Summit Six
</h1>

<p align="center"><strong>用六级真题安排每日练习与复习</strong></p>

<p align="center">
  <a href="https://github.com/W-SING-HUNG/cet6-coach/archive/refs/heads/master.zip"><strong>下载 ZIP</strong></a> ·
  <a href="#quick-start">快速开始</a> ·
  <a href="docs/study-guide.md">学习指南</a>
</p>

<p align="center">
  <picture>
    <source media="(max-width: 900px)" srcset="docs/images/today-mobile.png">
    <img src="docs/images/today.png" width="100%" alt="今日计划示例。已完成 15 分钟复习，下一项是听力，包含 22 分钟练习和 8 分钟复盘。">
  </picture>
</p>
<p align="center">今日示例　<a href="docs/images/today.png?raw=true">桌面原图</a> · <a href="docs/images/today-mobile.png?raw=true">手机原图</a></p>

**今天少了半小时，计划怎么变？** 上图的听力任务共 30 分钟，练习 22 分钟，复盘 8 分钟。把当天总时间从 120 分钟调到 90 分钟，已完成的 15 分钟复习照常保留。听力缩短到 20 分钟，其中 5 分钟留给复盘。

<a id="quick-start"></a>

## 快速开始

Summit Six 是在自己电脑上运行的大学英语六级（CET-6）备考工具。准备一套纸质真题、配套录音和答案，就可以按计划练习。想先体验，可以直接做内置短课。

1. 安装 [Node.js 24 或更高版本](https://nodejs.org/)，保留随附的 npm。
2. [下载完整项目](https://github.com/W-SING-HUNG/cet6-coach/archive/refs/heads/master.zip)，解压到固定文件夹。首次启动需要联网。
3. **Windows** 双击 `Start-Summit.cmd`。**macOS / Linux** 在解压后的项目目录运行 `node scripts/launch.mjs --accounts`。
4. 看到「Summit Six 已就绪」后，打开 [本机登录页](http://127.0.0.1:3110)。免费注册，保存恢复密钥，完成初诊，再打开「今日」。

**已有个人版记录？** 继续用 `Start-CET6.cmd` 或 `node scripts/launch.mjs`，打开 [个人版](http://127.0.0.1:3100)。两个入口分别保存记录。[首次设置与数据迁移](docs/getting-started.md)

<a id="study"></a>

## 做完一题，怎么复盘？

纸上照常答题。复盘时记下卷名、题号和第一次的答案，再选一个具体的错因。比如阅读题把「部分」看成「全部」，可以从这节短课开始。

<p align="center">
  <picture>
    <source media="(max-width: 900px)" srcset="docs/images/practice-mobile.png">
    <img src="docs/images/practice.png" width="100%" alt="练习页示例。继续阅读短课「识破选项里多出来的结论」，或选择词汇、长难句、听力策略、写作和翻译。">
  </picture>
</p>
<p align="center">三分钟短课　<a href="docs/images/practice.png?raw=true">桌面原图</a> · <a href="docs/images/practice-mobile.png?raw=true">手机原图</a></p>

> Only two of the eight cafés near campus stay open after ten.

晚上十点以后，校园附近有几家咖啡馆还开着？

<details>
<summary>展开答案，看看哪些词决定了答案</summary>

**两家。** <em>Eight</em> 是附近咖啡馆的总数，<em>only two</em> 才是十点后仍在营业的数量。做下一题时，先圈出限定数量或范围的词，再比较选项。

</details>

内置 **30 节短课、180 道例题**。学完方法，再换一道陌生题试试。重点笔记按第 1、3、7 天安排复习，没想起来就从次日重新开始。整卷练习单独记录首次作答和用时。

<a id="materials"></a>

### 继续学习

- [六周训练与整卷验收](docs/study-guide.md) · 如何安排专项、预留新卷，判断什么时候可以减少训练量。
- [纸质真题、讲义与录音](docs/study-guide.md#materials) · 如何选择材料、保存练习位置、接着听上次的录音。
- [学习进度与复测](docs/study-guide.md#progress) · 如何区分投入时间、错题复做和换题后的表现。

<a id="data"></a>

### 账号与数据

账号和学习记录保存在本机。Free 包含诊断、计划、练习、复习和进度。Pro 增加近 28 天的趋势分析、周间对比和报告导出。升级前请先关闭程序并备份数据。

[账号与会员](docs/getting-started.md#accounts) · [备份、恢复与换机](docs/getting-started.md#backup) · [常见问题](docs/getting-started.md#help)

<a id="development"></a>

## 开发指南

基于 Next.js、TypeScript 和 SQLite。使用 Node.js 24 和 `package.json` 指定的 pnpm 版本。

在项目目录运行 `pnpm install --frozen-lockfile` 安装依赖，然后选择一个入口。

- **账号版**　`pnpm dev` · 端口 3110
- **个人版**　`pnpm dev:personal` · 端口 3100

[贡献与测试](CONTRIBUTING.md) · [配置示例](.env.example) · [学习模型](content-policy/LEARNING_MODEL.md) · [研究依据](content-policy/EVIDENCE_BASE.md) · [材料规范](content-policy/PRODUCT_PRINCIPLES.md)

## Licensing

Copyright © 2026 W-SING-HUNG. Released under the [MIT License](LICENSE).

### What this licence does not cover

Third-party dependencies retain their [original licences](THIRD-PARTY-NOTICES.md). Examination papers and course materials are not included in this distribution or licensed by this project.

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before submitting changes.

## Content integrity

The exam-text check is a paste detector. Review material manually when passages have been reworded, reordered or translated. Report security issues through the [security policy](SECURITY.md).
