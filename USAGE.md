# Inspect a session's recorded usage

[Try a synthetic comparison](https://placidusaxalarak.github.io/keepmine/#usage) · [中文示例](https://placidusaxalarak.github.io/keepmine/?lang=zh#usage) · [Research](research/README.md#additional-checks)

A long input can be mostly cache reads. A shorter input with little reuse can contain more tokens outside the cache. The horizontal bars break input into these two parts. Select a row to see the recorded output, reasoning subset and preceding tool text sizes. The peak marker finds the largest input excluding reads. If any read count is missing, it highlights total input instead.

[![Synthetic example with the sixth response highlighted and the preceding result size shown](media/usage-en.png)](https://placidusaxalarak.github.io/keepmine/#usage)

## Start locally

Open **Inspect tokens** below the lighthouse, or use the standalone HTML offline. Choose one Codex or Claude Code JSONL file. Use **Compare log** for another run from the same client. You can also select two files together. The order returned by the file picker determines A and B. When you need an exact order, open the first log and then choose the second one explicitly.

With Node.js 20+ and Git, run from the project root. The package manager downloads the code on first use.

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --usage --latest
~~~

This mode looks for the latest log with usable counters for this exact folder. It can inspect a conversation that never changed a file. It does not open project files. To choose a particular pair, run the command below. Explicit usage logs can come from different project folders. Use comparable tasks, versions and settings to make the comparison meaningful.

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --usage --session before.jsonl --compare after.jsonl
~~~

Use **--text** for a short terminal summary or **--json** for the numeric export. Running **--usage** alone opens the synthetic example. The interactive view supports click, touch, Up, Down, Home, End, Page Up and Page Down. Line numbers refer to physical JSONL records. A range of two line numbers indicates a message with updated counters.

## Interpret the numbers

| Field | Treatment |
|---|---|
| Input | Sum of recorded input tokens across observations. The same context can appear many times. |
| Reads | Tokens supplied from cache within that input. The aggregate share uses total reads divided by total input. |
| Input excluding reads | Input minus cache reads. This still includes cache writes. |
| Output | Recorded output tokens. A reasoning count, when present, is a subset of output. |
| Preceding tool results | UTF-8 size of recorded text results since the previous observation, including text wrappers. Images and binary data are excluded. |
| Historical usage snapshot | A percentage reported in a Codex rate-limit window in the file. It can be stale and is excluded from the JSON export. |

**Codex.** Use per-response token_usage_record data when present, deduplicated by response ID. Conflicting copies are excluded. Do not add the cumulative token_count stream a second time. In older logs with only cumulative counts, compute growth between snapshots. Ignore repeated observations and warn on decreases. A real reset may leave usage uncounted. If the initial snapshot contains earlier history and a smaller last usage value, start from that last reading. An interval can cover several API calls. See the [OpenAI cache accounting guide](https://developers.openai.com/api/docs/guides/prompt-caching/) and [reasoning guide](https://developers.openai.com/api/docs/guides/reasoning/).

**Claude Code.** Use the last complete usage record for each assistant message ID, falling back to the request ID only when the message ID is absent. Add input_tokens, cache_read_input_tokens and cache_creation_input_tokens. Cache lifetime subfields break down the last quantity. Counting those subfields again would inflate the result. See [Anthropic's input accounting](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).

A dash means unavailable. Missing or inconsistent required fields can cause an observation to be skipped. If a client omits read counts, the inspector does not assume a zero cache hit rate. A file with only supported tool outputs can show their sizes without token totals. Sessions containing several clients are rejected. The size limit is 512 MiB per JSONL file, 100,000 physical lines and 25,000 observations and text results each. Records exceeding 4,194,304 UTF-16 units are skipped. A non-JSONL extension uses the CLI's 64 MiB reader.

## Check the example

Select **Run A**. The sixth response has 29,840 input tokens, zero cache reads and 412 output tokens. The preceding shell result occupies 82,032 UTF-8 bytes. Switch to **Run B**. The sixth response has 8,060 input tokens, of which 6,912 are cache reads. Both runs contain ten responses and total 2,495 output tokens. Both are generated examples. Download either demonstration log with **Get this sample JSONL**, then inspect it with the CLI or a text editor.

## Boundaries and privacy

These observations cannot verify account billing, remaining allowance, backend model identity, causal impact of a specific tool or actual context occupancy. They can omit concurrent clients, side tasks, historical records and server-side operations. One result can be truncated, reformatted or omitted before it reaches the model.

The numeric JSON export omits the original transcript, profile paths, filenames, prompts, arbitrary tool names, tool output, timestamps, rate-limit percentages, model strings and response IDs. It includes provider names, numeric client versions when detected, counts, broad tool categories, record numbers and coverage notes. These can still reveal activity. Inspect the file before sharing. A recovery ZIP serves a different purpose and can contain complete source files.

## 中文用法

[![模拟示例高亮第六次响应并标注此前的工具返回大小](media/usage-zh.png)](https://placidusaxalarak.github.io/keepmine/?lang=zh#usage)

在极光演示下方点 **分析用量**，选择一份 Codex 或 Claude Code 的 JSONL 日志，再点 **对比日志** 选同一客户端的另一份。命令行可使用上面的命令，追加 **--text** 输出摘要，或追加 **--json** 输出计数。只运行 **--usage** 打开模拟案例。

在示例 A 中，第 6 次调用的总输入为 29,840，缓存读取为 0。示例 B 同位置的输入为 8,060，缓存读取为 6,912。两份记录各有十次响应，总输出都是 2,495。前一条工具结果有多大，按日志里的 UTF-8 字节数计算。它可能被截断或经过处理，不能据此推断实际计费。

累计输入可能多次包含同一段上下文。模型推理计数已包含在输出中。日志中的额度百分比只是历史快照。用量页不读取项目文件，导出内容不含原文和额度百分比，但数字、记录行号和版本仍可能暴露使用情况。请先检查再分享。代码恢复页的 ZIP 可能包含完整源码，需要单独保管。
