# Which edit do you actually want back?

[中文完整调研](zh-CN.md) · [Try the lighthouse](https://placidusaxalarak.github.io/keepmine/) · [All 69 review decisions](results/review.csv) · [Validation notebook](validation.ipynb)

A developer came back the next day to **14 changed files in three repositories**. Another agent turn had run. “Last turn” now meant something else, and the unstaged diff mixed several requests with the developer's work. Their proposed test was precise. Make a manual edit, let an agent edit two files, make an unrelated later edit, then reopen the earlier turn. Only that turn's work should disappear. [Codex #65648](https://github.com/openai/codex/issues/65648)

KeepMine is built around that test. It reads recorded edits and the current files, previews the inverse of a selected change, and exports a patch. The first version works on one project at a time. A matching line proves a text match, never who wrote it.

[Replay the three-repository example](https://placidusaxalarak.github.io/keepmine/#workspace) under one common parent, or [inspect the results on 131 real file histories](field.md). In the latter check, 90 of 96 clean Git comparisons agreed byte for byte. We left all 35 Git conflicts unscored. None of these file checks count toward the user research below.

**What if the session itself will not open?** We revisited 649 titles on session history and six further reports about JSONL or rollout files. A [focused screen of 254 threads](recovery.md) identified 37 on missing, damaged or inaccessible local history, 11 on record volume or scanning work, and eight on copying or transferring visible text. These 56 reports came from 55 accounts in seven projects. Problem types overlap earlier research. Several need native database or client fixes. Our [conversation reader](../RECOVERY.md) only works when a supported file still exists.

## How far the evidence goes

The observation window was **2026-11-29 08:57:32 UTC through 2026-12-29 08:57:32 UTC**, excluding the upper bound. We screened public threads by creation time. The sample covers [38 deliberately selected popular repositories](results/repositories.csv) spanning seven areas. All 38 had at least 37,400 stars at collection. Flowise had no new thread in the window. Of 24 repositories with Discussions enabled, 21 returned new discussions.

| Step | Issues | Discussions | Total | Distinct known accounts | Repositories with posts |
|---|---:|---:|---:|---:|---:|
| Collected | 34,425 | 1,584 | 36,009 | 21,244 | 37 |
| After removing identified bots and showcase, sharing or announcement categories | 34,187 | 953 | 35,140 | 20,787 | 37 |
| Coding assistants and editors | 19,176 | 320 | 19,496 | 14,562 | 10 |
| Matched the focused title rule and reviewed | 68 | 1 | 69 | 58 | 7 |
| Direct evidence on reviewing or reversing file changes | 28 | 1 | 29 | 21 | 6 |
| Excluding GitHub-marked duplicates and accounts with 20+ eligible posts | 16 | 1 | 17 | 15 | 6 |

**29 is a set of relevant reports and requests.** It includes omissions, false attribution and unsafe restoration. It does not mean 29 unique bugs, 29 customers or 29 explicit requests for this tool. At capture, 22 were open, six were marked duplicate and one was completed. Of the remaining 40 screened items, 14 were adjacent and 26 concerned other behavior, such as an input buffer or a model setting. [Decisions and source links](results/review.csv) · [Machine-readable checks](results/checks.json)

## What else people needed

These exploratory screens count titles containing [specified terms](themes.py). A thread can match several rows. The terms have different breadth. They suggest what to investigate and cannot rank markets. We chose a problem with local evidence and a result the user can check right away.

| Signal | Title hits / 35,140 | Repos | Reported problem and product trade-off |
|---|---:|---:|---|
| Stalls and loops | 959 | 31 | [Next.js #102734](https://github.com/vercel/next.js/issues/102734) describes repeated fetches. [Compose #14654](https://github.com/docker/compose/issues/14654) describes a watcher feeding changes back to the host. Similar symptoms require very different fixes. |
| Session continuity | 949 | 21 | [Cline #15996](https://github.com/cline/cline/discussions/15996) describes history missing despite portable session files. In [Codex #71437](https://github.com/openai/codex/issues/71437) the chat survives but the cloud files do not. Reopening a transcript and restoring a filesystem are different operations. |
| Quota, token use and billing | 502 | 16 | [Codex #68137](https://github.com/openai/codex/issues/68137) compares local usage with a server allowance. [Claude Code #116934](https://github.com/anthropics/claude-code/issues/116934) compares tool results across versions. Logs can expose context growth but cannot adjudicate a provider's bill. |
| Upgrades and migrations | 438 | 27 | [Immich #34214](https://github.com/immich-app/immich/issues/34214) was closed as completed. A database migration needs version-specific evidence. A generic undo tool could make recovery harder. |
| Rollback, overwritten or uncommitted work | 397 | 30 | In [OpenCode #76245](https://github.com/anomalyco/opencode/issues/76245) the user wants to rewind chat independently of files. A selected inverse patch can be inspected without mutating either. |
| Machine resources | 142 | 23 | [OpenCode #67112](https://github.com/anomalyco/opencode/issues/67112) describes disk growth. [Codex #67949](https://github.com/openai/codex/issues/67949) associates checkpoints with local Git storage. Adding another permanent recorder has costs. |

[Full breakdown by area](results/topics.csv). Counts above use the whole eligible sample. The focused file-undo review below uses only the six coding assistants and four editors.

## What breaks between “undo” and the disk

| Failure | What the thread adds | Product response |
|---|---|---|
| The relevant turn is no longer the last one | [Codex #67953](https://github.com/openai/codex/issues/67953) distinguishes create, change and delete. [#66622](https://github.com/openai/codex/issues/66622) reports four changes in history but no usable card. | Choose an earlier turn. Repeated edits unwind in reverse order. Created files stay by default. |
| A time interval is mistaken for ownership | Three reports linked to the same upstream cause, [#71355](https://github.com/anomalyco/opencode/issues/71355), [#74580](https://github.com/anomalyco/opencode/issues/74580) and [#75940](https://github.com/anomalyco/opencode/issues/75940), describe other sessions' files entering a rollback. [Claude Code #119730](https://github.com/anthropics/claude-code/issues/119730) independently reports a misleading file card. | Use completed tool records. Never infer a session's edits from a whole-directory diff. A user-provided patch is an explicit input. |
| “Proposed” is mistaken for “written” | [Gemini CLI #31048](https://github.com/google-gemini/gemini-cli/issues/31048) describes a declined change appearing in rewind. A later undo could insert text twice. | Skip rejected, failed and unconfirmed calls. A failed operation may still have partial effects. |
| A name is mistaken for a path | [Gemini CLI #31125](https://github.com/google-gemini/gemini-cli/issues/31125) reports two different index.ts paths shown as one. [#30834](https://github.com/google-gemini/gemini-cli/issues/30834) isolates CRLF handling. | Show project-relative paths. Do not merge basenames. Preserve uniform line endings and the final newline. |
| Missing evidence is mistaken for an empty file | [OpenCode #76834](https://github.com/anomalyco/opencode/issues/76834) describes a file crossing a snapshot size limit. [Claude Code #117684](https://github.com/anthropics/claude-code/issues/117684) reports a corrupt checkpoint. | Distinguish absent, unloaded, empty and unsupported. Reject NUL-filled snapshots and hold ambiguous changes. |
| The user's edit comes after the agent | [Claude Code #115330](https://github.com/anthropics/claude-code/issues/115330) requests revision checks. [Codex #66403](https://github.com/openai/codex/issues/66403) reports an index side effect on a failed reverse patch. | Compare current and recorded text. Preserve separate edits, hold overlaps, and export outside the index. Verify extracted files against the preview before applying. |
| Commands and delegated work fall outside a checkpoint | [VS Code #353428](https://github.com/microsoft/vscode/issues/353428), [Gemini CLI #31051](https://github.com/google-gemini/gemini-cli/issues/31051) and [Claude Code #115191](https://github.com/anthropics/claude-code/issues/115191) identify missing changes. | Count recognized shell calls separately. If there is no reliable receipt, supply a patch or three file versions. Arbitrary shell effects cannot be reconstructed. |

### What Discussions changed

Only [Zed #68593](https://github.com/zed-industries/zed/discussions/68593) passed the narrow title rule. It asks for an explicit choice between changing conversation state and changing files. We read additional discussions separately. [Zed #67973](https://github.com/zed-industries/zed/discussions/67973) asks to review individual changes. [#67829](https://github.com/zed-industries/zed/discussions/67829) asks how much of a diff has been viewed. [Cline #15979](https://github.com/cline/cline/discussions/15979) raises concurrent writers. [Open WebUI #36396](https://github.com/open-webui/open-webui/discussions/36396) asks for a durable record of a change to memory. The last two are adjacent needs. They helped shape the verification step and the review record.

622 of the 1,584 discussion posts were in Show and tell. [AgentRewind](https://github.com/openai/codex/discussions/70581) and [AgentRescue](https://github.com/openai/codex/discussions/70885) illustrate supply. Neither counts as a user request here. A second [body-text search](expanded.py) surfaced 18 other candidates, including Claude Code #119730 and Codex #66403 above. They are outside the 29. This is a concrete check on the title rule's limited recall.

### Existing ways to recover

Use the built-in control when it already handles your case. [Claude Code checkpoints](https://code.claude.com/docs/en/checkpointing) can rewind recorded edits. [Undo](https://github.com/treadiehq/undo) records changes after setup. [agent-undelete](https://github.com/whotakeaurumk/agent-undelete) reconstructs files from surviving evidence. [agent-undo](https://www.npmjs.com/package/@nightlab-agent/agent-undo) supports granular recovery for Claude Code. KeepMine's narrower promise is to open **existing** records from several tools, compare them against today's text and export an independently reviewable patch. It needs no recorder running beforehand. It cannot retrieve a missing cloud workspace or guarantee code still compiles.

## Robustness and limits

- The three busiest repositories contributed **56.9%** of all threads. Removing Claude Code and Codex from the 29 leaves 17 threads from 15 known accounts in four repositories. This is a different sensitivity test from the last row of the first table.
- Claude Code contributed eight direct threads from two accounts. Seven of those threads came from one account in about 83 minutes. Three Gemini reports came from a single account on the same day. Three OpenCode reports were linked to the same upstream issue. The 29 are therefore sensitive to how one counts duplicates. [Per-project denominators](results/repositories.csv)
- Posts over the three consecutive ten-day periods numbered 9, 8 and 12, from 3, 8 and 10 accounts respectively. This is weak evidence of recurrence. It cannot establish a rising trend.
- 83 accounts each submitted at least 20 eligible posts and together account for 22.4% of that sample. Frequency alone says nothing about motive. Fifteen raw records have no author. 202 have blank bodies. 1,172 are excess repeated normalized titles within a repository and type. Identical titles can describe distinct cases, so we do not collapse them automatically.
- Purposeful repository selection, English-heavy matching, public support traffic, changes after collection, single-reviewer judgment and duplicate labels all limit inference. Self-reports and simulated reproductions have different evidentiary strength. No prevalence, adoption, conversion or star forecast follows from these counts.

## Reproduce or audit

1. [Run the notebook](validation.ipynb) against [the frozen index](results/index.csv.gz). It checks bounds, unique keys, repository totals, topic totals, review links and states without network access. The extract omits raw titles, authors, bodies and comments.
2. For fresh GraphQL data, use Python 3.11+ and an authenticated GitHub CLI. Copy the Python files to an empty local directory. Run `python3 collect.py`, then `python3 analyze.py`. The collector resumes from saved cursors. The raw database is private to the working directory. Never commit or share it.
3. [Collection](collect.py) paginates the repository's issues and discussions independently, both states, newest first. It stops on crossing the start boundary or exhausting a connection. The snapshot spanned 76 streams and 411 pages. No PRs or comment rows enter the denominator. React resolved to react/react. Three repositories supplied 59 organization-level Discussion links. GitHub identifiers and eligibility tags are frozen at collection.
4. [Title rules](themes.py) use NFKC and case folding. The focused gate requires a control word and a subject in the same title. [Judgments](labels.py) encode the original review. A fresh run may change counts. Check new or edited items before reusing the labels. The 20-post exclusion is a sensitivity test across the eligible sample. The optional comment pass read up to eight top-level comments per selected thread. Reactions and comments never count as independent reports.

[Back to KeepMine](../README.md)

## Additional checks

These exploratory checks use the same frozen window as the main study. They overlap with it. The counts must not be added to the main sample.

- [Who replied?](results/replies.csv) Of the 27 top-level comments on the 29 directly relevant threads, GitHub identified 16 as bot posts. Three were follow-ups by the original poster. Eight came from six other user accounts and included triage. Platform account type alone cannot establish independent human authorship.
- [A broader Discussion screen](results/discussion-review.csv) included the bodies of 953 eligible discussions. Of 89 candidates from 14 projects, two concerned control over an agent's file edits, 20 dealt with review workflows, nine offered adjacent examples and 58 had other meanings. Both directly relevant discussions came from Zed. The evidence supports precise acceptance tests. It gives little evidence of how many people would use this product.
- [A separate usage review](results/usage-review.csv) covered all 15 Discussions and 45 Issues with at least five reactions among 1,182 wider title matches in ten coding tool and editor repositories. Eleven showed explicit comparisons of counters, tool output or transcript size. Seven concerned indicator visibility or inconsistencies. Thirty-five concerned quotas, routing or availability. Seven were outside scope. This selection favors highly reacted-to Issues, so reaction counts cannot establish relative demand across the two samples.

A [Claude Code report](https://github.com/anthropics/claude-code/issues/116934) compared tool result sizes across client versions. A [Codex comparison](https://github.com/openai/codex/discussions/67329) showed how identical cache reads could coexist with different total inputs. The [usage inspector](https://placidusaxalarak.github.io/keepmine/#usage) separates these quantities and keeps recorded byte sizes distinct from tokens. A [follow-up discussion](https://github.com/openai/codex/discussions/67362) illustrates the limit of client evidence. Local logs cannot establish backend routing or the actual debit against a plan.

[Chinese supplement with selection rules and limitations](supplement.md) · [Usage screen](usage.py) · [Discussion screen](conversation_scan.py) · [Reply audit](replies.py)
