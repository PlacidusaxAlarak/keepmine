# The log is still there. The chat won't open.

[Try the recovery example](https://placidusaxalarak.github.io/keepmine/#rescue) · [离线找回对话](#中文用法) · [User reports and selection rules](research/recovery.md) · [254 review decisions](research/results/rescue-review.csv)

**Read the surviving text.** Find the original requirement, keep the last useful exchange, and choose what to take into a fresh session. KeepMine leaves the log, project files and client database alone.

[![A synthetic Codex log with six readable messages, three skipped records and two other entries](media/recovery-en.png)](https://placidusaxalarak.github.io/keepmine/#rescue)

## Start with a local copy

1. Open **Recover chat** below the lighthouse. For private work use the [downloaded HTML](https://github.com/PlacidusaxAlarak/keepmine/releases/latest/download/keepmine.html) offline in a trusted browser profile. Choose **Open log** or drop one file into this view.
2. Check **Inspect records**. A NUL byte, a line that cannot be decoded, malformed JSON and an unfamiliar but valid record are different cases. For JSONL, the report includes one-based physical line numbers, zero-based byte offsets after decompression, and lengths including any line ending. It samples the first 12 examples of each listed problem type. The strip groups physical records by position, with damaged or oversized rows taking priority in a group.
3. The initial selection includes the first retained request, the last retained request and the last reply following that request, when available. Search the retained text or filter to requests. Select or deselect individual messages. The bulk action applies to the matches. Selected messages outside the filter still appear in the export.
4. **Review text** shows the entire selection in log order. Download a private text file or copy it after inspection. The copy turns invisible display controls into visible markers. Take particular care with secrets, private URLs, untrusted instructions and code in messages. Nothing is sent to a new session automatically.

See the [supported log locations](README.md#where-to-find-the-edits). Provide only a file you are authorized to read. Use a stable copy and stop writers first. Do not overwrite the original.

## CLI

Use Node.js 20+ and npm. For a Zstandard log use Node.js 24. The pinned package is fetched from GitHub on the first run. Put the path in quotes if it contains spaces.

~~~sh
npx -y https://github.com/PlacidusaxAlarak/keepmine/releases/download/v1.6.0/keepmine-1.6.0.tgz --rescue --session ./session.jsonl.zst
~~~

The command opens a one-use local page. To avoid displaying any messages, add `--text` for totals or `--json` for diagnostic counts and positions. Neither includes filenames, paths, prompt text, reply text, timestamps, tool output or session IDs. Counts, provider and record locations can still reveal activity. Use `--rescue` alone for the synthetic example. Recovery never auto-discovers logs or opens a project tree.

## What is kept?

| Input | Evidence used |
|---|---|
| Codex JSONL | Explicit user and agent messages or completed UserMessage and AgentMessage events. Model inputs, task summaries and tool records are excluded. |
| Claude Code JSONL | Text from user and assistant message records. Known tool results, system wrappers, compaction summaries, sidechains and non-text blocks are excluded. |
| Gemini CLI JSONL or JSON | Recognized user and Gemini text. Injected session context, function responses, tool results and thought fields are excluded. |
| OpenCode JSON export | User text and assistant text parts in the exported messages. JSON document positions refer to message entries. |

A transcript is evidence of what was recorded. It may contain abandoned branches, duplicated messages, summaries, missing attachments or stale instructions. Field recognition cannot guarantee that all text was visible to a human or that all private material is excluded. No model reconstructs missing content. The reading copy cannot restore a live conversation, recover deleted data, merge different session files, fix an index or recover unrecorded files. [Why this distinction matters](https://github.com/openai/codex/issues/66187).

### Limits

- One UTF-8 JSONL file up to 32 GiB and 1,000,000 physical lines. Both source bytes and decompressed bytes are bounded. A single row over 4 MiB is skipped in full. The last line is processed even without a newline. Use uncompressed JSONL or gzip in the browser. Compressed logs must have the correct suffix.
- For `.jsonl.zst` use the CLI. It checks the [Zstandard frame boundaries](https://www.rfc-editor.org/rfc/rfc8878.html#section-3.1) and uses [Node's built-in decoder](https://nodejs.org/api/zlib.html#zlibcreatezstddecompressoptions) on each frame. No external dictionaries. Maximum window 64 MiB, 65,536 frames and 1,000,000 blocks. Truncation or decompression errors can prevent the entire compressed input from opening. Valid framing cannot establish that a record is authentic or complete.
- Single uncompressed JSON exports are limited to 24 MiB. These are parsed as whole documents. A malformed document cannot be recovered as an independent sequence of lines.
- Each extracted message must fit 256 KiB. Keep up to 64 opening messages within 1 MiB, then up to 4,096 recent messages within 7 MiB. The view reports how many recognized messages were left out. Search, selection and export cover retained text only.
- The [file reviewer](README.md) and [usage inspector](USAGE.md) have different limits. Reading excerpts from an oversized file does not turn it into trustworthy patch evidence.

## Load checks

From the repository root, choose one of the following. The large tests are optional. They generate files in the system temporary directory and remove those files on completion.

~~~sh
node --expose-gc --max-old-space-size=128 scripts/check-rescue.mjs small
node --expose-gc --max-old-space-size=128 scripts/check-rescue.mjs tools
node --expose-gc --max-old-space-size=128 scripts/check-rescue.mjs zstd
~~~

| Synthetic case | Source bytes | Decoded bytes | Rows | Read time | Peak process RSS |
|---|---:|---:|---:|---:|---:|
| Small | 2,048,222 | 2,048,222 | 2,002 | 0.021 s | 63.2 MiB |
| Tool results | 886,160,222 | 886,160,222 | 190,002 | 2.138 s | 70.5 MiB |
| 834 Zstandard frames | 931,217 | 27,917,287,646 | 834 | 26.323 s | 148.2 MiB |

[Raw results](research/results/rescue-stress.jsonl) · [Test generator](scripts/check-rescue.mjs) · [Edge cases](tests/rescue.test.mjs)

One run on Linux with Node.js 24.18.0. The clock starts after fixture generation. The data may be in the operating system's file cache. Peak RSS includes generation, native allocations and the decoder, so it can exceed the JavaScript heap setting. Each file contains two intended messages, with no final newline. The tool case parses 190,000 irrelevant JSON records. The Zstandard case uses 832 highly compressible, oversized filler rows. Its 26 GiB of decoded data comes from less than 1 MiB on disk. A real 26 GiB file may take much longer. Both the byte count and the first and last text records are checked. These figures do not measure customer recovery rates.

## 中文用法

[打开合成日志示例](https://placidusaxalarak.github.io/keepmine/?lang=zh#rescue)。点「核对记录」，可以看到超大行、空字节、损坏 JSON 和未知格式的有效 JSON。搜索“北码头”，把漏掉的要求加进选择，再打开「预览导出」。摘录会包含之前选中的其他内容，请看完再复制或下载。

用真实日志时先保留原件。选「打开日志」载入一份本地副本。明文或 gzip 压缩的 JSONL 可以在离线 HTML 里读取。Zstandard 压缩的 `.jsonl.zst` 请用上方 Node.js 24 命令。原始和解压后的 JSONL 都不能超过 32 GiB，最多 100 万行。超过 4 MiB 的单行会整行跳过。单份完整 JSON 导出上限是 24 MiB。

可识别的单条消息上限为 256 KiB。程序保留开头最多 64 条、1 MiB，以及最近最多 4,096 条、7 MiB。超出时会提示遗漏数量。文本可能包含敏感内容和旧分支的消息。诊断清单只含计数、来源类型和位置等信息。工具不会改写原日志、数据库或项目，也不能让已经删除的文字重现。

[阅读 254 条材料的补查方法及反例](research/recovery.md)。
