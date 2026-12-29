# Changes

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
