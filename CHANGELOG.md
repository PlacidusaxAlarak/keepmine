# Changes

## 1.6.0

- [Read surviving conversation text](https://placidusaxalarak.github.io/keepmine/#rescue) when a client will not open a log. Search, choose individual requests and replies, then review a private text copy. File recovery and live sessions stay separate.
- Use `--rescue --session PATH` for one named log. Add `--json` for a diagnostic without messages. Plain and gzip JSONL are supported in the browser and CLI. For Zstandard use Node.js 24. [Limits and synthetic load checks](RECOVERY.md)
- Keep valid final lines without a newline. Distinguish malformed JSON, invalid UTF-8, NUL bytes, oversized rows and unknown record types. Sample their locations without changing the original.
- Publish the [selection method](research/recovery.md) and [254 additional decisions](research/results/rescue-review.csv) on the original time window.

## 1.5.0

- [Inspect all loaded turns for one file](https://placidusaxalarak.github.io/keepmine/#rewrites). If a later turn in the same log writes matching text again, the reviewer can withhold that span and link to the record. Protect paths that were replaced or have interleaved write records. Earlier versions could offer to reverse a later choice when it looked identical to an earlier edit.
- Compare a changed working file against both Git versions when a single whole-file hunk verifies against both full object IDs. Use `--full-index -U60000` with a trusted path and keep the diff private. [Example and limits](SECURITY.md#git-evidence)
- [Mark later edits in context](https://placidusaxalarak.github.io/keepmine/#nearby) and flag selected changes near them in the export dialog, CLI and review record. Keep novel inserted lines while locating repeated text in complete snapshots.
- Fix an incorrect “already undone” status when a matching gap occurred elsewhere. This could hide an unresolved change in a partial patch. Regenerate older reviews with repeated text and inspect any held blocks.
- Publish [selection records, code and results](research/field.md) for 180 public changes and 131 three-version histories. The study separates controlled later edits, clean Git comparisons and unscored conflicts.

## 1.4.0

- [Review a 14-file example](https://placidusaxalarak.github.io/keepmine/#workspace). Sort by selected patch size or held items, filter by path, select one file or move to the next unviewed file.
- Limit project reads with `--only path/to/file`. Pipe a Git diff via `--session -`. Decode Git's quoted UTF-8 paths and accept indexed empty files.
- [Check both Git blob IDs](SECURITY.md#git-evidence) for modified files when given a diff from `git show --full-index` or `git diff --full-index`. Keep ambiguous matches out of the patch when only one side of a repeated block has changed.
- Recover a known earlier CRLF style when a file has been shortened to one unterminated line.

### Recovery checks

[The workspace test](tests/workspace.test.mjs) uses the [same input generator](src/scenario.mjs) as the 14-file browser example. The test creates three Git repositories under one common project root. It stages some work, adds a local draft, simulates two recorded turns and adds a manual change in each file. One edit overlaps the first turn. The generated patch reverses the other 13, keeps the later changes and leaves each repository's staged entries intact when the test harness applies the patch in a temporary copy.

Two seeded checks can be run from the repository root. The figures below are synthetic test results, not success rates for real sessions.

| Script | Inputs and results |
|---|---|
| `node scripts/check-merges.mjs 100000` | All 99,820 cases with different before and after text matched the originals byte for byte after reversal with full snapshots. With hunk evidence alone, 19,379 of these deliberately repetitive file pairs had every change selected. The remainder had at least one held item. Across 200,000 separate tests of disjoint edits, 191,460 inverses succeeded and 8,540 were held. All 200,000 same-location human replacements were preserved. |
| `node scripts/check-git-objects.mjs` | 500 generated files with no subsequent drift. With shortened Git IDs, 223 were fully restored, and 438 had at least one change proposed. Full IDs matched both versions for all 500. Git applied the latter patch and all files matched the originals. Both Git object formats produced these results on the same data. |

Run the second script with `sha1` as an argument on Git installations without SHA-256 repository support. These checks do not establish authorship or semantic correctness.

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
