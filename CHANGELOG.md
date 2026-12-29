# Changes

## 1.3.0

- Inspect local Codex or Claude Code counters using `--usage --latest`, or compare two explicit JSONL files. [Try the synthetic example](https://placidusaxalarak.github.io/keepmine/#usage).
- Separate cache reads from other input. Check the biggest observations, preceding text result sizes and physical record numbers. Export counts without transcript text.
- Include the [measurement rules and limits](USAGE.md) and [supplemental GitHub research](research/README.md#additional-checks).

## 1.2.0

- Use `--recent` to find an earlier request by text, path, tool or local date across up to 12 matching sessions. Press **/** to search from an open review. Deselections are kept per turn. File removal must be confirmed again when changing turns.
- Compare the current lines at a conflict when unique anchors surround them. See the number of lines added and removed by the proposed patch for each file.
- Take the lighthouse example into the reviewer with the same selections and conflict state. [Try the overlapping edit](https://placidusaxalarak.github.io/keepmine/#conflict).
- Open a saved JSON event stream from a single OpenCode run. Compare [five sample log formats](examples/clients/README.md) against the same workspace.
- Improve keyboard navigation, accessible names and color contrast. Isolate an excessively edited file without blocking other paths in the turn.

## 1.1.1

- Block deletion suggestions for Codex add and Claude Code create records. Either can refer to an existing path. Keep the logged copy available for download. Re-generate older proposals that include a deletion.
- Hold changes across a replaced file, repeated context or an earlier block reinserted elsewhere. A textual match still cannot prove authorship.
- Identify unreadable files individually. Loading a folder with one invalid file can still recover other files. Reloading clears stale project contents.
- Surface display controls in previews. Reject conflicting file and folder paths in a bundle.

## 1.1.0

- Read JSONL incrementally in both the browser and CLI. Accept up to 512 MiB, skip oversized records and keep physical line numbers.
- Correct Gemini CLI turn grouping. Ignore injected context and tool responses. Recognize one absolute workspace root from the standard session header.
- Read completed local OpenCode 2.7 edits even when the provider execution flag is false. In 1.0 these could be skipped.
- Copy the earlier text of a held or deselected change for manual inspection.
- Test all four adapters on records from real clients driven by fixed, local responses.

## 1.0.0

- Review a recorded coding turn, explicit text patch or three versions of one file.
- Export selected changes without modifying project files. Check the downloaded ZIP against the current tree with the CLI.
- Include an offline bilingual browser demo, a dependency-free CLI and the research behind the project.

## Parsing checks

On Linux with Node 24.18.0, three fresh processes per case read a synthetic log containing many tool outputs and two recorded edits. Times include reading the file. Memory is peak process RSS, including Node itself. The benchmark does not measure human reaction time, network startup or all possible session formats.

| Log | Version | Median parse | Median peak |
|---|---|---:|---:|
| 62 MiB | 1.0.0 | 294 ms | 227.4 MiB |
| 62 MiB | 1.1.0 | 147 ms | 73.9 MiB |
| 256 MiB | 1.1.0 | 593 ms | 96.1 MiB |
| 511 MiB | 1.1.0 | 1,158 ms | 121.6 MiB |

Run `node scripts/benchmark.mjs 62` to check the current version on your machine. Use a number from 1 to 512. A temporary log is generated and removed at the end. The old code read and retained the whole log while parsing. The new reader discards unrelated JSONL records as it goes. Actual memory depends on retained edit content.
