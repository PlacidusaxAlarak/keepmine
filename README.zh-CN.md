# KeepMine

**只撤回 AI 改错的那一轮，保留你后来写的代码。**

[**打开中文演示**](https://placidusaxalarak.github.io/keepmine/?lang=zh) · [下载单文件离线版](https://github.com/PlacidusaxAlarak/keepmine/releases/latest/download/keepmine.html) · [阅读调研报告](research/zh-CN.md) · [English](README.md)

AI 先删掉了极光，下一轮加了一艘帆船，你最后画了一座灯塔。现在，你只想要回那片天空。

[![拖动分界线，让极光回来，保留帆船和灯塔。模拟同一行被修改时的冲突](media/demo-zh.gif)](https://placidusaxalarak.github.io/keepmine/?lang=zh)

拖动分界线，点 **撤回这一轮**，再切到 **补丁**。打开 **模拟修改冲突**，你会看到手写的星星数量被保留。演示用一份[合成的两轮 Codex 日志](examples/rollout-demo.jsonl)和[当前文件](examples/coast/scene.json)运行真实的补丁引擎。[直接查看这些文件的审阅界面](https://placidusaxalarak.github.io/keepmine/?lang=zh#sample)。

## 用到自己的项目

**会话打不开了？** [试读一份损坏的日志](https://placidusaxalarak.github.io/keepmine/?lang=zh#rescue)。找回最初的要求，搜索已保留的请求和回复，预览后导出选中的片段。独立的[对话阅读器](RECOVERY.md#中文用法)支持流式读取 32 GiB 以内的 JSONL，会说明跳过了哪些记录。它不会修改原件，也不能复原已删除的数据和运行中的会话。

**浏览器。** [打开会话](https://placidusaxalarak.github.io/keepmine/?lang=zh#open)，选本地日志或 Git 补丁，再选择项目文件夹或逐个载入当前文件。无需账号、模型或预先安装钩子。内容只在本机内存里处理。敏感项目建议下载离线 HTML，用可信的浏览器环境打开。

**只记得做过什么，忘了在哪次会话里？** 需要 Node.js 20+ 和 npm。在项目根目录运行下面的命令。首次运行会从 GitHub 下载固定版本的发布包，无需安装 Git。

~~~sh
npx -y https://github.com/PlacidusaxAlarak/keepmine/releases/download/v1.6.0/keepmine-1.6.0.tgz --recent
~~~

输入需求开头的几个字、文件路径、工具名或本地日期。工具在本机搜索同一项目的 Codex、Claude Code、Gemini CLI 记录，最多打开 12 份匹配的近期会话及其涉及的文件。路径命中后直接打开对应文件。按 **/** 再次搜索。

只想先看清单可以用 `--recent --list`，输出轮次、时间和路径，不读项目文件、不打印提示词。想直接查看当前目录最近一份有改动的 Codex 或 Claude Code 日志，可以用 `--latest`。

读取指定对话可以用 `--rescue --session ./session.jsonl`，加上 `--json` 只看计数和问题记录的位置。读取 Zstandard 压缩的会话文件请用 Node.js 24 等内置 Zstd 的版本运行命令行工具。

**查看冲突。** [打开有重叠改动的案例](https://placidusaxalarak.github.io/keepmine/?lang=zh#conflict)。助手把星星从 320 颗减到 18 颗，你后来改成了 88 颗。审阅页可以看到三个数字。点开「补丁」，只有恢复极光这一处改动。

**如果最后一次写回了相同内容呢？** [试试三轮改同一行](https://placidusaxalarak.github.io/keepmine/?lang=zh#rewrites)。第一轮把卡片改灰、去掉圆角。第二轮试了青色。第三轮又选回灰色。撤回第一轮时，**恢复圆角，保留灰色**。点「文件历史」可以检查三次写入。匹配保护只使用当前会话的记录，不推测其他会话的先后关系。[示例日志](examples/rewrites/session.jsonl) · [适用条件](SECURITY.md#later-writes)

**一次改了 14 个文件？** [试试多项目示例](https://placidusaxalarak.github.io/keepmine/?lang=zh#workspace)。切换“保留项优先”查找冲突。筛选 `index.ts` 可看到三个不同路径。筛选只改变列表，点击“只选此文件”才会缩小补丁范围。

**没有日志。** 打开会话 → **直接比较三个版本**，提供修改前、AI 改动后、当前三个版本。也可以直接打开自己确认过的 Git 差异。

### 直接审阅一次 Git 提交

在可信仓库中输入下列命令。可将 `HEAD` 换成你要检查的提交。补丁以整次提交为范围，无法判断每一行的作者。

~~~sh
git show --format= --no-color --no-ext-diff --no-textconv --full-index HEAD | npx -y github:PlacidusaxAlarak/keepmine --session -
~~~

只查一个文件时加上 `--only src/index.ts`，精确匹配项目相对路径。若当前文件和还原结果分别与两个完整 Git 对象标识相符，重复片段和被清空的文件也能审阅。

**后来又改了同一个文件？** 把下面的 `src/app.ts` 换成一个确认过的路径。扩大上下文可能带来修改前和修改后的完整内容，供工具和当前文件比对。这份差异可能包含整个文件，请妥善保管。

~~~sh
git show --format= --no-color --no-ext-diff --no-textconv --full-index -U60000 HEAD -- src/app.ts | npx -y github:PlacidusaxAlarak/keepmine --session -
~~~

[看看蓝色等号行](https://placidusaxalarak.github.io/keepmine/?lang=zh#nearby)。文字颜色恢复到 `teal`，后来手改的间距仍然是 `24px`。请一起检查相邻逻辑。材料不完整时可能只能严格匹配上下文。[适用条件](SECURITY.md#git-evidence) · [180 组公开文件回放](research/zh-CN.md#真实文件回放)

较短的 GitHub 命令需要用 Git 获取仓库代码。要用开发版搜索近期会话，可以在项目根目录运行下面的命令。

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --recent
~~~

### Token 都花在哪了？

[对比两次模拟运行](https://placidusaxalarak.github.io/keepmine/?lang=zh#usage)。两次运行输出量完全相同，输入量却相差很大。点选一条记录，就能查看缓存读取、其余输入和前面工具返回的文本大小。以下命令自动匹配当前项目的 Codex 或 Claude Code 日志，不读取项目文件。

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --usage --latest
~~~

[比较两份日志或导出计数](USAGE.md#中文用法)。本地计数无法证明实际扣费或模型路由。

### 支持的恢复格式

| 来源 | 文件位置或输入 | 使用什么证据 |
|---|---|---|
| Codex | ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl | 已完成的 FileChange 或确认成功的 patch_apply_end |
| Claude Code | ~/.claude/projects/&lt;项目&gt;/*.jsonl | 成功的 Edit、Write 结果中记录的文件内容或结构化补丁 |
| Gemini CLI | ~/.gemini/tmp/&lt;项目&gt;/chats/session-* | 包含路径和修改前后内容的成功写入。绝对路径缺少工作目录时需填写项目原路径 |
| OpenCode | 本地导出 JSON 或单次 `opencode run --format json` 保存的输出 | 已完成工具的逐文件差异，支持新版和部分旧版格式 |
| Git | 文本 .patch 或 .diff | 指定的标准 unified diff |
| 其他编辑器 | 同一文件的三个版本 | 由你提供完整文本 |

Windows 用户可将 ~ 换成用户主目录。不同版本记录的字段会有差异。JSONL 文件逐块读取，最大支持 512 MiB。[用五份虚构日志测试各客户端格式](examples/clients/README.md)。

## 核对结果后再使用

**KeepMine 不写工作区或 Git 暂存区。** 选中某一轮后，可逐段决定撤回哪些改动，查看当前文件、建议结果和最终补丁。下载 ZIP 可得到建议文件、补丁及核对清单。ZIP 只包含发生变更的文件，不能代替项目备份。

- 有完整版本时做三方比较。只有局部补丁时，要求上下文精确、唯一匹配。同一轮多次写入按相反顺序还原。
- 重叠改动、无法定位和读取失败的项目会保留。新建文件默认不移除。即使你明确选择移除，也必须能确认内容仍然一致。Codex 的 add 和 Claude Code 的 create 记录可能来自[覆盖已有文件](SECURITY.md#a-creation-record-can-be-misleading)，这两种记录禁止移除。
- 未选择文件不会被当作文件不存在。日志里有完整副本时，可以单独下载。审阅清单会列出本次范围内的全部路径，包括没有加入补丁的文件。
- 没有记录的 shell 操作、重命名、二进制文件、云端状态等可能无法处理。文本匹配无法证明代码仍然正确。

把**你自己生成**的 ZIP 解压到项目外的目录，准备一份保留所有当前文件的项目副本。在副本根目录核对是否有新改动。

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --verify ../keepmine/review.json
git apply --check ../keepmine/undo.patch
~~~

校验会比较完整文件字节，检查建议文件，并重新生成补丁比对。清单没有签名，无法证明来源可信。确认补丁内容无误后，在副本中应用补丁、运行项目测试并检查实际效果。

~~~sh
git apply ../keepmine/undo.patch
~~~

## 从源码启动

~~~sh
git clone https://github.com/PlacidusaxAlarak/keepmine.git
cd keepmine
npm run check
node bin/keepmine.mjs --demo
~~~

无需安装 npm 依赖。更多用法见 `node bin/keepmine.mjs --help`。命令行的 `--list` 列出有文件改动的轮次，`--patch` 输出补丁，`--json` 输出不含提示词和源码的清单。存在保留项或没有补丁时，`--patch` 退出码为 2，输出可能不完整。`--no-open` 只打印一次性的本地地址。只有明确指定可信的迁移副本时才使用 `--remap`。

## 需求从哪里来

我们检索了最近 30 天内 38 个热门仓库，其中 37 个仓库出现了 36,009 条新 Issue 和 Discussion。逐条复核 69 条候选后，29 条直接涉及文件撤回或审阅，来自 6 个项目的 21 个不同账号。[查看样本范围、取舍、原帖、重复报告和反例](research/zh-CN.md)。

如果它帮你救回了一次改动，可以在 GitHub 加星让其他人也能找到它。遇到格式问题，请用最小的虚构案例[提交 Issue](https://github.com/PlacidusaxAlarak/keepmine/issues/new)，不要公开真实会话。

[MIT 许可](LICENSE) · [隐私与限制](SECURITY.md) · [Geist 字体许可](web/fonts/OFL.txt)
