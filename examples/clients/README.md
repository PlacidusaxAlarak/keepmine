# One review, four clients

These five small, synthetic logs describe the same edits. A tool changed `night` to `sun` in **sunset.txt** and wrote **star.txt**. A human later appended `hand-added` to **sunset.txt**. No real conversations, client identifiers or personal paths are included.

| File | Input shape |
|---|---|
| [codex.jsonl](codex.jsonl) | Completed file change with a partial diff and an add |
| [claude-code.jsonl](claude-code.jsonl) | Edit and Write results |
| [gemini-cli.jsonl](gemini-cli.jsonl) | Session context and successful tool results |
| [opencode.json](opencode.json) | Export with completed, per-file tool results |
| [opencode-run.jsonl](opencode-run.jsonl) | One run's JSON event stream |

[Open the reviewer](https://placidusaxalarak.github.io/keepmine/#open) and choose any one log. Then select the [workspace](workspace) folder as the current project. All five propose the same one-line change to **sunset.txt**. The extra line remains. **star.txt** stays out of the patch. The reason can differ by format. A Codex add or Claude Code create alone cannot establish that a path was absent.

To reproduce from the repository root, run the following with Node 20+. The invented original path is `/demo/studio`. The `--remap` option explicitly points this review at a known copy.

~~~sh
node bin/keepmine.mjs --root examples/clients/workspace --session examples/clients/opencode-run.jsonl --remap
~~~

Add `--json` to see the decision for each file. Add `--patch` instead to print the proposed patch. The latter exits with 2 here because one file is deliberately held.

## 中文

五份虚构日志分别使用 Codex、Claude Code、Gemini CLI、OpenCode 导出和 OpenCode 单次运行的记录格式。助手把 **sunset.txt** 的 `night` 改为 `sun`，并写入 **star.txt**。用户随后追加 `hand-added`。

在[中文审阅页](https://placidusaxalarak.github.io/keepmine/?lang=zh#open)打开其中任意一份日志，再选择本目录下的 [workspace](workspace) 文件夹。检查补丁应当只把 `sun` 恢复为 `night`，追加的内容及 **star.txt** 都保留。在仓库根目录也可以运行上面的命令。这里的 `--remap` 用于明确指定示例项目的副本。
