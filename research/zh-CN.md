# AI 改了代码之后，用户到底想撤回什么？

[补充研究：复核评论来源、Discussion 正文与高互动用量诉求](supplement.md) · [在线体验](https://placidusaxalarak.github.io/keepmine/?lang=zh) · [逐条判断和原帖](results/review.csv) · [复核笔记本](validation.ipynb) · [English](README.md)

**最值得做的动作，是让用户选中一轮错误改动，拿回它修改前的几行，同时留住之后的工作。**

一位开发者第二天回来，发现 Codex 已改过三个仓库的 14 个文件。中间又跑过一轮，“上一轮”不再指向他关心的请求，未暂存差异里也夹着自己的编辑。他给出了验收方法。先手写一处修改，再让助手改两个文件，最后追加一处无关修改。重新打开较早那轮，只撤回那两个文件中属于它的改动。[Codex #65648](https://github.com/openai/codex/issues/65648)

这个场景里，用户知道**哪次请求错了**，Git 只知道**当前文件与某个版本差在哪里**。如果两者之间没有提交、没有保留每一次修改的证据，用户就要靠记忆从混合差异里挑行。KeepMine 先查成功写入记录，再和当前文件比较，最后交付一份供人检查的反向补丁。首版一次比对一个项目，不能跨三个仓库自动完成原帖的全部操作。

## 一、样本和证据强度

按任务开始时刻回溯整整 30 天，取北京时间 **2026 年 11 月 29 日 16:57:32 至 12 月 29 日 16:57:32** 新建的帖子，含起点、不含终点。覆盖七类、[38 个有意选择的热门开源仓库](results/repositories.csv)，采集时最小的也有 37,400 个 Star。37 个仓库出现新帖，Flowise 为零。24 个仓库启用 Discussions，其中 21 个有窗口内新讨论。

| 筛选步骤 | Issues | Discussions | 合计 | 可辨识的不同账号 | 有记录的仓库 |
|---|---:|---:|---:|---:|---:|
| 按创建时间取得 | 34,425 | 1,584 | 36,009 | 21,244 | 37 |
| 排除已标明的机器人、作品展示、分享和公告等 | 34,187 | 953 | 35,140 | 20,787 | 37 |
| 其中六个编程助手与四个编辑器 | 19,176 | 320 | 19,496 | 14,562 | 10 |
| 同时命中撤回动作与相关对象，逐条复核 | 68 | 1 | 69 | 58 | 7 |
| 直接涉及文件改动审阅、撤回范围或恢复完整性 | 28 | 1 | 29 | 21 | 6 |
| 再排除被标为重复及月内有效帖数达到 20 的账号 | 16 | 1 | 17 | 15 | 6 |

29 条直接证据中，采集时 22 条仍开放，6 条标为重复，1 条已完成。另有 14 条只提供相邻场景，26 条与文件撤回无关。逐条判断见 [review.csv](results/review.csv)，D 为直接相关，A 为相邻，X 为排除。帖子有功能请求、故障自述和模拟复现，证据强弱不同。**29 条只代表已核读的相关材料，不能用来声称有 29 个独立故障或 29 个确定用户。**

## 二、为何选这个问题

下表统计的是对 35,140 个有效标题应用[公开规则](themes.py)后的命中数。不同主题的词表宽窄不一，一个标题也可能落进多行。它适合发现线索，无法直接给市场规模排序。

| 方向 | 标题命中 | 涉及仓库 | 用户被卡在哪里 | 选择依据 |
|---|---:|---:|---|---|
| 卡死、循环、无响应 | 959 | 31 | [Next.js 的请求反复重试](https://github.com/vercel/next.js/issues/102734)和 [Compose 的文件监听写回](https://github.com/docker/compose/issues/14654)都表现为停不下来 | 不同系统的根因和控制手段差别很大，统一按钮无法保证安全停止 |
| 会话延续、历史和交接 | 949 | 21 | [Cline 的历史索引](https://github.com/cline/cline/discussions/15996)没有体现磁盘文件，[Codex 云端案例](https://github.com/openai/codex/issues/71437)则是会话仍在、文件不见了 | 读出聊天记录不能证明工作区还在，工具需明确能力边界 |
| 额度和用量 | 502 | 16 | [Codex 用户比较本地用量与周额度](https://github.com/openai/codex/issues/68137)，[Claude Code 用户按版本比较工具输出](https://github.com/anthropics/claude-code/issues/116934) | 本地可以观察上下文增长，无法独立裁定服务端扣费 |
| 升级和迁移 | 438 | 27 | [Immich 升级后插件失效](https://github.com/immich-app/immich/issues/34214)，此帖已完成 | 依赖具体版本、数据存储和迁移顺序，通用恢复可能放大损失 |
| 回退、覆盖、未提交工作 | 397 | 30 | [OpenCode 用户希望回退对话时自行决定是否改动文件](https://github.com/anomalyco/opencode/issues/76245) | 已有会话记录与文件可以交叉核对，能交付可读可测试的补丁 |
| 资源占用 | 142 | 23 | [OpenCode 的空间占用反馈](https://github.com/anomalyco/opencode/issues/67112)和 [Codex 检查点引发的 Git 对象增长报告](https://github.com/openai/codex/issues/67949) | 额外常驻记录器也会制造存储负担，优先使用已有证据 |

[各类仓库的分母、命中数与账号数](results/topics.csv)。只看十个编程助手和编辑器时，会话类标题有 649 条，回退与未提交工作类有 200 条。选择文件撤回，主要考虑损失可能不可逆、当前用户手里已有可用材料、结果能由用户立即独立验证。

## 三、从用户的动作还原失败过程

### 1. 请求、文件和时间三者错位

[Codex #67953](https://github.com/openai/codex/issues/67953) 提到同一个文件可能在一轮中被反复写入。只存最后一次写入前的版本，回退后会落在中间态。[#66622](https://github.com/openai/codex/issues/66622) 的用户能从历史查到四个文件事件，却找不到相应的可操作卡片。

**实现**　按会话轮次列改动，按写入顺序倒推。用户可以只选一个片段，其他文件不会被拼进候选补丁。没有修改过的轮次不显示在列表里。

### 2. 同时发生的工作不一定属于同一个会话

[OpenCode #71355](https://github.com/anomalyco/opencode/issues/71355)、[#74580](https://github.com/anomalyco/opencode/issues/74580) 和 [#75940](https://github.com/anomalyco/opencode/issues/75940) 都被归到同一个上游问题。一种极端情况是 A 会话根本没改文件，撤回时却影响了 B 的改动。补查正文还找到 [Claude Code #119730](https://github.com/anthropics/claude-code/issues/119730)，另一会话执行拉取后，本轮卡片也显示了一批不属于自己的改动。

**实现**　只从已完成的工具记录提取改动，不能用整棵工作树在两个时间点的差异判断是谁动的手。用户主动提供 Git 差异或三个版本时，比较范围由用户指定。文本相同也不能证明作者身份。

### 3. 拒绝、失败、缺失和空文件的含义不同

[Gemini CLI #31048](https://github.com/google-gemini/gemini-cli/issues/31048) 报告被拒绝的编辑仍被纳入回退，导致重复插入代码。[OpenCode #76834](https://github.com/anomalyco/opencode/issues/76834) 描述原文件超过快照上限、变小后撤回却删除文件的情形。[Claude Code #117684](https://github.com/anthropics/claude-code/issues/117684) 报告损坏的快照可能覆盖正常内容。

**实现**　排除拒绝、失败与无法证实的写入。明确区分空文件、未选择、确认缺失、格式不支持。新文件默认保留，只有内容完全相符且用户单独确认，才会在补丁中包含移除操作。失败调用也可能产生部分写入，工具会提示覆盖缺口。

**后续实测**　在隔离目录中，用固定的本地响应让客户端向同一路径写入同一段文本，分别测试路径原先不存在、已存在但为空、已包含手写内容的情况。Codex CLI 0.177.4 覆盖非空文件时也能产生 add 记录。Claude Code 2.1.347 覆盖空文件时也能产生 create 记录。这两类记录从 1.1.1 起均禁止推断删除。Gemini CLI 0.74.1 和 OpenCode 2.7.0 在这组样例中区分了空文件和不存在的文件。测试只说明相应版本在这些输入下的行为，不计入上面的帖子统计。

### 4. 最后一公里也可能破坏用户的工作

[Gemini CLI #31125](https://github.com/google-gemini/gemini-cli/issues/31125) 的两个目录都有同名文件，确认框只显示一个名字。[#30834](https://github.com/google-gemini/gemini-cli/issues/30834) 则把失败缩小到 CRLF 换行。[Codex #66403](https://github.com/openai/codex/issues/66403) 反馈反向补丁失败后暂存区可能变化。[Claude Code #115330](https://github.com/anthropics/claude-code/issues/115330) 明确要求按版本核对。

**实现**　显示完整项目相对路径，保留统一的换行格式与末行换行状态。完整快照走三版本比较，局部补丁要求唯一、精确的上下文。重叠或歧义项保留。工具不自动写工作区和暂存区。导出 ZIP 后，可以用命令行检查原文件、建议文件和补丁是否仍与审阅时一致。

### 5. 用户以为“撤回”覆盖了整轮，但证据只存在于一部分工具里

[VS Code #353428](https://github.com/microsoft/vscode/issues/353428) 报告终端脚本改动没有出现在文件清单中。[Gemini CLI #31051](https://github.com/google-gemini/gemini-cli/issues/31051) 讨论子任务改动缺失。[Claude Code #115191](https://github.com/anthropics/claude-code/issues/115191) 列出类似限制。

**实现**　将能识别到的 shell 调用单独列为覆盖提醒，不执行日志中的命令。没有可靠记录时，可提供 Git 补丁，或提供修改前、修改后、当前三个版本。没有这些材料时不能凭空找回代码，远程数据库、云端工作区、二进制文件和跨仓库事务也不在首版覆盖范围内。

## 四、Discussions 怎样改变了产品

严格标题规则只命中一条直接相关的 Discussion。[Zed #68593](https://github.com/zed-industries/zed/discussions/68593) 给出了“只退对话、保留文件”的选择。这提醒我们把聊天状态和文件状态彻底分开。以下补读材料单列，不并入 29 条。

- [Zed #67973](https://github.com/zed-industries/zed/discussions/67973) 要求逐片段接受或拒绝，[#67829](https://github.com/zed-industries/zed/discussions/67829) 希望知道还有多少文件没看过。这两点对应片段开关和文件查看进度。
- [Cline #15979](https://github.com/cline/cline/discussions/15979) 讨论多窗口写入风险，[Open WebUI #36396](https://github.com/open-webui/open-webui/discussions/36396) 讨论记忆写入需要持久记录。它们提供相邻场景，推动了导出清单和版本复核。
- 1,584 条 Discussion 有 622 条属于 Show and tell，占 39.3%。其中 [AgentRewind](https://github.com/openai/codex/discussions/70581) 和 [AgentRescue](https://github.com/openai/codex/discussions/70885) 是竞品线索。把这些发布帖算成用户求助会夸大需求。

## 五、替代方案与取舍

[Claude Code 的检查点](https://code.claude.com/docs/en/checkpointing) 可以恢复有记录的修改。[Undo](https://github.com/treadiehq/undo) 可以在接入之后持续记录文件，[agent-undelete](https://github.com/whotakeaurumk/agent-undelete) 从遗留信息重建文件，[agent-undo](https://www.npmjs.com/package/@nightlab-agent/agent-undo) 提供 Claude Code 的细粒度撤回。已经有适合自己情况的原生恢复能力时，优先使用它。

KeepMine 解决的是出了问题才来寻找工具、又不愿让另一个程序直接改工作区的场景。它允许直接打开多个工具留下的记录，在已有的代码上选一轮或几段，导出可检查的补丁。遇到没有上下文、重命名、部分外部写入、同一个位置被多人反复编辑等情况，工具可能拒绝生成结果。宁可让用户明确看到缺口，也不自动补写不确定的内容。

## 六、哪些结论站得住

- **头部偏差。** 前三个仓库贡献了 56.9% 的帖子。把 Claude Code 和 Codex 都拿掉，仍有 17 条直接证据，来自 4 个仓库、15 个账号。这个检验与第一张表的最后一行使用不同条件，结果数字相同是巧合。
- **重复报告。** Claude Code 的 8 条直接证据只来自两个账号，其中 7 条由同一账号在约 83 分钟内发出。Gemini CLI 也有同一账号一天报 3 例。83 个账号在全样本各发了至少 20 条有效帖，合计占有效帖 22.4%。高频不能用来推断动机。
- **时间分布。** 按起点连续分成三个十天区间，直接证据依次为 9、8、12 条，涉及 3、8、10 个账号。需求反复出现，尚不足以确认趋势增长。
- **数据缺口。** 15 条缺少可辨识作者，202 条正文为空。在同仓库同类型内标准化标题后，有 1,172 条超出各标题的首条。相同标题可能描述独立案例，因此只标记，不机械合并。
- **漏检与外推。** [补查正文](expanded.py) 还发现了 18 条候选，包含 #119730 和 #66403。说明按标题筛选会漏检。项目为目的抽样，英语关键词覆盖更好，人工判断只有一位复核者。数据不能证明影响率、付费意愿、真实转化率或首日 Star 数。

## 七、复核入口

[数据检查](results/checks.json) · [仓库分布](results/repositories.csv) · [主题统计](results/topics.csv) · [逐条决策](results/review.csv) · [冻结索引](results/index.csv.gz) · [已执行笔记本](validation.ipynb)

采集按创建时间倒序分页，共 76 个仓库与板块组合，411 页。React 自动解析到 react/react。另外 59 条来自三个仓库的组织级 Discussion 链接。PR、评论和表情不进入帖子数。额外选择 65 条材料，每条最多提取前八条顶层评论辅助判断。公开索引只保留校验必需的标识、时间、分类和状态，不发布标题正文、用户名或原始评论。

离线复核时打开上面的笔记本即可。需要重采时，将本目录的 Python 文件放入空目录，使用 Python 3.11+ 及已登录的 GitHub CLI，依次运行 `python3 collect.py` 和 `python3 analyze.py`。脚本支持断点续采，原始数据库只供本地分析。GitHub 后续编辑、迁移、删除和状态变化可能改变重采结果。人工标注在 [labels.py](labels.py)，复用前请核对变化。
