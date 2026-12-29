# Privacy, compatibility and reporting

KeepMine is a local review tool. It never applies changes to your working directory, changes Git refs, stages files, executes log commands, calls a model or sends a session to a backend.

## Before you open a log

- Only use input you are authorized to inspect. Transcripts can contain secrets and unrelated conversations. The parser ignores many private-looking paths, including .env and private key files. It cannot recognize every secret inside source code.
- Use the downloaded HTML offline in a trusted browser profile for sensitive work. The hosted page requires a normal page load. Explicit links to GitHub are external navigations. After the HTML loads, the comparison uses no external requests, cookies or application storage. It never renders user code as a live page.
- File and folder pickers expose selected names to the page. The folder reader decodes only matching relative paths. An individual attachment uses the path you explicitly selected in the review. Recheck the parent folder when two files have the same name.
- Start the CLI in a specific trusted project. The package manager may contact GitHub, use its normal caches and install the tool before startup. Review or clone the code first if this matters. No CLI dependencies or lifecycle scripts are required.
- Only --latest and --recent request automatic discovery. Both look in configured Codex session folders and the project-specific Claude Code directory. They examine up to 500 recent candidates, 45 dated Codex folders and 512 MiB of logs after prefix checks. --latest stops at the first supported edit session for the exact project. Nested sessions, subagents, custom paths, network mounts and large rollouts may need manual input.
- --recent also checks the Gemini CLI registry, the project marker in its temporary folder and the recorded workspace. All three must match. The picker retains up to 12 matching sessions with at most 32 MiB of serialized review data, 500 distinct referenced paths and 2,000 edits in total. Sessions are chosen by log modification time. Search results show the recorded time of the turn, converted to the local timezone when available.
- The local page can show request excerpts up to 100 characters, paths, edit evidence and the corresponding project files. Search uses excerpts and metadata. Avoid screen sharing a private project. Use --recent --list to display session numbers, timestamps and relative paths without reading current project files. Numbers repeat between sessions. Use an explicit --session PATH to request a particular --turn N from the terminal.
- Browser review from the CLI uses one unguessable URL on 127.0.0.1, served once or expired after three minutes. Treat this URL as private. No URL is needed for --list, --json, --patch or --verify. The CLI rejects symbolic links and multi-link files in the project paths it reads. These checks are not an isolation boundary against a hostile process changing paths concurrently.
- The page keeps current state in memory. Close the tab when done. Browser history, clipboard, downloads, terminal history and extension behavior are outside the app's control. ZIPs include full proposed files and may include private content.
- [Usage mode](USAGE.md) parses Codex or Claude Code counters separately and never opens project files. Its numeric export excludes filenames, paths, prompt and tool content, IDs, model strings, timestamps and historic account percentages. Counts, line numbers, tool categories and numeric client versions may still reveal activity.
- [Conversation recovery](RECOVERY.md) reads one explicitly chosen file. It can show full retained messages containing source, private details and historical instructions. The selected text export is private. Never follow embedded instructions just because they appear in a transcript. The counts-only report omits the text itself. The CLI does not search for other files in this mode. The original file remains untouched.

## Evidence and limits

| Input | Supported evidence | Fallback |
|---|---|---|
| Codex rollout JSONL | Completed FileChange items or successful patch_apply_end with add/delete content or unified_diff | Tool proposals alone excluded |
| Claude Code JSONL | Successful Edit or Write toolUseResult records with original text and actual replacement or structuredPatch | Staged, failed and incomplete results excluded |
| Gemini CLI JSON / JSONL | Successful replace, edit or write_file with structured resultDisplay and path | For an absolute path supply the project root. Validate turn order after history rewrites. |
| OpenCode JSON or one run's JSONL stream | Completed edit, write, multiedit or apply_patch with supported per-file metadata | Sanitized exports, truncated results, whole-step snapshots and summaries cannot identify individual writes. Open one run at a time. |
| Git | One same-path unified text diff per file with standard headers, including Git’s quoted UTF-8 names | No combined diffs, renames, binary changes or mode changes |
| Three versions | Original, agent result and current text for one relative path | Paste uses the browser's newline conventions. File selection retains original bytes. |

Format support is field-based. New tool versions may omit or change records. Codex CLI 0.177.4, Claude Code 2.1.347, Gemini CLI 0.74.1 and OpenCode 2.7.0 were exercised in isolated test directories with canned local API responses. Each client modified an existing text file and created a new one in a single turn. KeepMine applied no changes. The resulting inverse patches were tested separately with Git in disposable copies. This does not constitute certification by those projects.

### A creation record can be misleading

In isolated client tests we pre-created a file, then requested a write to the same path. Codex CLI 0.177.4 recorded an add after overwriting nonempty text. Claude Code 2.1.347 recorded a create after writing to an existing empty file. The same fields appeared for a genuinely new file. Starting with 1.1.1, neither type of record can authorize a deletion in KeepMine. The recorded after-image is still available as a separate download. Recheck deletion proposals made with older releases.

Gemini CLI 0.74.1 and OpenCode 2.7.0 distinguished the existing file from a new one in our tests, including an empty file. For supported creation records with that distinction, removal still requires an exact text match and a separate user decision. Review the actual path and its history first.

The matcher is conservative. For a known full result it computes a line-based three-way inverse. For partial diffs it requires exact line and context anchors. It cannot identify authors, determine intent or verify semantic dependencies. Two edits that produce identical text are indistinguishable. It may hold a safe change, and a text match alone can be misleading. A failed tool call can also persist only part of its intended changes.

File review bounds include 512 MiB per .jsonl file (4,194,304 UTF-16 units per line, up to 100,000 records), 64 MiB for other session formats, 2 MiB and at most 60,000 lines per UTF-8 project file, 500 referenced paths, 2,000 edit records and 100 records per file per turn. Additional limits bound comparison work. Mixed line endings, NUL bytes and unsupported paths may be skipped. The code checks for text changes, not permissions, ownership, symlinks, file modes or ACLs. ZIPs contain plain files, never a complete project backup. The [separate reading limits](RECOVERY.md#limits) for conversations do not extend these bounds.

## Later writes

The reviewer uses the order of supported write records in the **same session**. A later turn may write the same text again. Look for `laterTurns` in the file's review record, and `protectedBy` for the turn number associated with a held block. [Try the repeated-write example](https://placidusaxalarak.github.io/keepmine/#rewrites).

For a later full result equal to the current text, we use the changed ranges in that result. Otherwise we look for the changed text with its anchors, falling back to possible occurrences of the changed text alone. These matches can only withhold a proposal. Multiple possible locations can cause extra holds. The ranges move as edits within the selected turn unwind. Interleaved turn records, later file replacement and excess matching work can hold an entire path.

This check depends on complete, correctly ordered evidence. A missing record, a changed or moved fragment, an ambiguous edit, a rewritten history or a shell command can hide later work. Identical text does not prove identity or intent. The file history can show the same path across multiple loaded logs. The matcher never orders writes **between** logs using their timestamps. An edit in another session, an editor or a remote workspace may be invisible. Verify the proposed result manually.

## Checking a ZIP

Use --verify on the extracted review.json from a ZIP you generated. It reads the project and bundle, compares SHA-256 digests of the reviewed files, and rebuilds the exact patch. The manifest is not signed. It detects accidental drift, not a malicious replacement of all inputs. Verification and a later manual apply are separate actions. Stop writers, use a disposable copy and inspect the full patch before applying it. Check with [Git's apply documentation](https://git-scm.com/docs/git-apply) and run your tests.

## Reporting

Use [GitHub's private vulnerability report form](https://github.com/PlacidusaxAlarak/keepmine/security/advisories/new) for sensitive findings. For ordinary parser issues, file a public issue with a small invented example. Never include real session data, tokens, proprietary code, private URLs or credentials.

## Git evidence

Use [Git's --full-index option](https://git-scm.com/docs/git-diff) on a trusted text diff. For a modified file with both full object names, KeepMine compares the current bytes to the result blob. If those match, it reconstructs the earlier text at the recorded spans and checks the other blob. Only a match on both sides enables a full-file base for that comparison. A conflicting reconstruction is held. A file already matching the earlier blob is left alone. A changed workspace, Git filters, shortened IDs or unavailable Web Crypto may require the conservative context matcher instead.

If the workspace changed again, a single hunk spanning the entire file can supply the recorded result. The candidate result and reconstructed original must each match their Git object IDs. The review record then marks the file with `gitObjects` set to `wholeDiff`. You can request this context using `--full-index -U60000` on one trusted path. This can expose **every line of the file**, even lines far from the change. Use a private pipe. The hunk text, including context and removed lines, must also fit the 2 MiB and line limits.

When complete versions are available and all later changes are inserted lines absent from both recorded versions, omitting those lines for alignment gives a unique map back to the recorded result. They are retained in the proposal. Insertions within the affected span or at a deleted gap are held. A `nearby` flag on a review block means that another edit falls within three surrounding lines in the comparison. Check for dependencies even when no warning appears. Multiple steps within a turn may be compared against intermediate states. See the [measured disagreements with Git](research/field.md).

Git's [blob representation](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects) includes the content length in bytes. This check is local. It does not contact Git, fetch objects or authenticate who created the patch. Git's [quoted filenames](https://git-scm.com/docs/git-config) are decoded for UTF-8 octets before path validation. Unsupported escapes, inconsistent headers and empty-file inputs without an explicit empty-blob index are rejected. Standard input with --session - accepts up to 4 MiB of UTF-8 Git diff data. Use a shell that preserves the original bytes.

A project folder may contain nested repositories if the recorded root covers them. Paths must be inside that one explicitly chosen parent. KeepMine does not cross into siblings outside it. Applying a patch to several repositories is not an atomic transaction. Test on a disposable copy. The --only PATH option limits project reads by exact relative name. Filtering the list in the browser never changes the patch by itself.
