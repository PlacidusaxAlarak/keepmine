# KeepMine

**只撤回 AI 改错的那一轮，保留你后来写的代码。**

[**打开中文演示**](https://placidusaxalarak.github.io/keepmine/?lang=zh) · [下载单文件离线版](https://github.com/PlacidusaxAlarak/keepmine/releases/latest/download/keepmine.html) · [阅读调研报告](research/zh-CN.md) · [English](README.md)

AI 先删掉了极光，下一轮加了一艘帆船，你最后画了一座灯塔。现在，你只想要回那片天空。

[![拖动分界线，让极光回来，保留帆船和灯塔。模拟同一行被修改时的冲突](media/demo-zh.gif)](https://placidusaxalarak.github.io/keepmine/?lang=zh)

拖动分界线，点 **撤回这一轮**，再切到 **补丁**。打开 **模拟修改冲突**，你会看到手写的星星数量被保留。演示用一份[合成的两轮 Codex 日志](examples/rollout-demo.jsonl)和[当前文件](examples/coast/scene.json)运行真实的补丁引擎。[直接查看这些文件的审阅界面](https://placidusaxalarak.github.io/keepmine/?lang=zh#sample)。

## 用到自己的项目

**浏览器。** [打开会话](https://placidusaxalarak.github.io/keepmine/?lang=zh#open)，选本地日志或 Git 补丁，再选择项目文件夹或逐个载入当前文件。无需账号、模型或预先安装钩子。内容只在本机内存里处理。敏感项目建议下载离线 HTML，用可信的浏览器环境打开。

**命令行。** 需要 Node.js 20+ 和 Git。在项目根目录运行下面的命令。首次运行会从 GitHub 下载代码，之后在近期的本地 Codex、Claude Code 日志中查找工作目录匹配的会话。

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --latest
~~~

**没有日志。** 打开会话 → **直接比较三个版本**，提供修改前、AI 改动后、当前三个版本。也可以直接打开自己确认过的 Git 差异。

| 来源 | 文件位置或输入 | 使用什么证据 |
|---|---|---|
| Codex | ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl | 已完成的 FileChange 或确认成功的 patch_apply_end |
| Claude Code | ~/.claude/projects/&lt;项目&gt;/*.jsonl | 成功的 Edit、Write 结果中记录的文件内容或结构化补丁 |
| Gemini CLI | ~/.gemini/tmp/&lt;项目&gt;/chats/session-* | 包含路径和修改前后内容的成功写入。绝对路径缺少工作目录时需填写项目原路径 |
| OpenCode | 本地会话导出 JSON | 已完成工具的逐文件差异，支持新版和部分旧版格式 |
| Git | 文本 .patch 或 .diff | 指定的标准 unified diff |
| 其他编辑器 | 同一文件的三个版本 | 由你提供完整文本 |

Windows 用户可将 ~ 换成用户主目录。不同版本记录的字段会有差异。JSONL 文件逐块读取，最大支持 512 MiB。

## 核对结果后再使用

**KeepMine 不写工作区或 Git 暂存区。** 选中某一轮后，可逐段决定撤回哪些改动，查看当前文件、建议结果和最终补丁。下载 ZIP 可得到建议文件、补丁及核对清单。ZIP 只包含发生变更的文件，不能代替项目备份。

- 有完整版本时做三方比较。只有局部补丁时，要求上下文精确、唯一匹配。同一轮多次写入按相反顺序还原。
- 重叠改动、无法定位和读取失败的项目会保留。新建文件默认不移除。即使你明确选择移除，也必须能确认内容仍然一致。Codex 的 add 和 Claude Code 的 create 记录可能来自[覆盖已有文件](SECURITY.md#a-creation-record-can-be-misleading)，这两种记录禁止移除。
- 未选择文件不会被当作文件不存在。日志里有完整副本时，可以单独下载。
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
