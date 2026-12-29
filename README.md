# KeepMine

**Undo one AI coding turn. Keep your later edits.**

[**Try it in your browser**](https://placidusaxalarak.github.io/keepmine/) · [Download the offline HTML](https://github.com/PlacidusaxAlarak/keepmine/releases/latest/download/keepmine.html) · [中文](README.zh-CN.md) · [What developers reported](research/README.md)

The agent removed the northern lights. Another turn added a boat. You drew the lighthouse. **Bring back the sky without losing either.**

[![The interactive comparison restores the aurora, keeps the boat and lighthouse, then holds a conflicting edit](media/demo.gif)](https://placidusaxalarak.github.io/keepmine/)

The demo uses a synthetic [two-turn Codex log](examples/rollout-demo.jsonl) and a real [JSON file](examples/coast/scene.json). Drag the divider, click **Undo this turn**, then inspect **Patch**. Try **Simulate a conflict** to see a later change win. [Open the example in the real reviewer](https://placidusaxalarak.github.io/keepmine/#sample).

## Use it on your own work

**Chat won't reopen?** [Try a damaged log](https://placidusaxalarak.github.io/keepmine/#rescue). Read surviving messages, find the first request and export selected text. The separate [conversation reader](RECOVERY.md) streams up to 32 GiB of JSONL and never edits the original. It can also show the locations of skipped records. Deleted data and live agent state cannot be recreated.

**Browser.** Choose [Open session](https://placidusaxalarak.github.io/keepmine/#open), select a local log or diff, then choose your project folder or attach a current file. Everything is processed in memory. For private code, download the self-contained HTML and open it offline in a trusted browser. There is no server upload, telemetry, account or AI call.

**Remember the request but lost the session?** Run this in the project root with Node.js 20+ and npm. The first run downloads a pinned release from GitHub. No Git installation is required for this command.

~~~sh
npx -y https://github.com/PlacidusaxAlarak/keepmine/releases/download/v1.6.0/keepmine-1.6.0.tgz --recent
~~~

Search by a few words from the start of a request, a file path, tool or local date. The picker reads up to 12 recent matching Codex, Claude Code and Gemini CLI sessions and their referenced files on this device. A path match goes directly to that file. Press **/** to search again. To check one log without searching, use **Open session**.

Use `--recent --list` for turn metadata and paths without loading current project files or printing prompts. Use `--latest` to go straight to the newest supported Codex or Claude Code session for this folder.

Use `--rescue --session ./session.jsonl` to open a specific conversation without reading project files. Add `--json` for counts and gap locations without messages. Zstandard logs need the CLI and a Node version with built-in Zstd, such as Node.js 24.

**Try a collision.** [Open a review with overlapping edits](https://placidusaxalarak.github.io/keepmine/#conflict). The agent took the stars from 320 to 18. A later edit set them to 88. See all three values, then open **Patch**. Only the aurora changes.

**What if the last edit looks just like the first?** [Try three writes to the same line](https://placidusaxalarak.github.io/keepmine/#rewrites). Turn 1 made the card gray and square. Turn 2 tried teal. Turn 3 chose gray again. Undoing turn 1 brings back the rounded corners and **keeps gray**. Open **File history** to inspect all three turns. [Example log](examples/rewrites/session.jsonl) · [Matching rules](SECURITY.md#later-writes)

**Fourteen files?** [Try the multi-project example](https://placidusaxalarak.github.io/keepmine/#workspace). Sort by **Held first** to locate the conflict. Filter by `index.ts` to find three different paths. **Select only this file** narrows the patch. Filtering by itself changes navigation only.

**No usable log?** Go to Open session → **Compare three versions**. Supply the text before the edit, immediately after, and now. Or provide a unified Git diff you trust. No hooks or setup before the mistake.

### Inspect a Git change

Pipe a diff directly from a trusted repository. Replace `HEAD` with a commit you have reviewed. The scope is all changes in that commit, regardless of author.

~~~sh
git show --format= --no-color --no-ext-diff --no-textconv --full-index HEAD | npx -y github:PlacidusaxAlarak/keepmine --session -
~~~

Use `--only src/index.ts` for one exact relative path. When both Git object IDs match the file versions, even repeated blocks or a cleared file can be reviewed.

**Changed the file again?** Replace `src/app.ts` below with one trusted path. Extra context can supply both complete versions for a three-way comparison. The diff can include the entire file. Keep it private.

~~~sh
git show --format= --no-color --no-ext-diff --no-textconv --full-index -U60000 HEAD -- src/app.ts | npx -y github:PlacidusaxAlarak/keepmine --session -
~~~

[See a later edit in blue](https://placidusaxalarak.github.io/keepmine/#nearby). The color returns to teal and the hand-edited margin stays at 24px. Check that nearby changes still make sense together. Incomplete evidence may require exact context matching. [Checks and limits](SECURITY.md#git-evidence) · [Tests on 180 public changes](research/field.md)

The shorter GitHub commands use Git to fetch the repository. To use the development version for session discovery, run this from your project root.

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --recent
~~~

### Where did the tokens go?

[Compare two example runs](https://placidusaxalarak.github.io/keepmine/#usage). Same output count, very different inputs. Pick a response to see cache reads, other input and the size of the preceding tool results. The command below opens a local Codex or Claude Code log for this project without reading project files.

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --usage --latest
~~~

[Inspect two logs side by side or export counts](USAGE.md). Local counters cannot establish actual charges or model routing.

### Where to find the edits

| Source | What to open | Evidence used |
|---|---|---|
| Codex | ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl | Completed FileChange or successful patch_apply_end records |
| Claude Code | ~/.claude/projects/&lt;project&gt;/*.jsonl | Successful Edit or Write results with actual file content or a structured patch |
| Gemini CLI | ~/.gemini/tmp/&lt;project&gt;/chats/session-* | Successful file tools with filePath and original and new content. If no single workspace is recorded, supply the original root for absolute paths. |
| OpenCode | Local session export JSON or one saved `opencode run --format json` stream | Completed edit tools with per-file entries in v2 or a legacy file diff |
| Git | A text .patch or .diff | Explicit changes you provide, with standard unified hunk headers |
| Any editor | Three versions of one file | Full text before, after, and current |

On Windows, use your profile folder for ~. Locations and fields vary by version. No agent is required to open a saved log. The browser only reads files you select. The CLI can also take an explicit session. JSONL is read incrementally, up to 512 MiB. See [format and compatibility notes](SECURITY.md) or [test all five sample formats](examples/clients/README.md).

## What gets changed?

**KeepMine writes nothing to your project or Git index.** It shows the reverse of one recorded turn, with switches for individual changes. Export a patch, or a ZIP containing the proposed files, patch and review manifest. Inspect the complete diff. A ZIP contains only changed files and is not a backup.

- Full versions use a three-way comparison. For partial patches the tool looks for an exact, unique match and checks the surrounding lines. Repeated edits unwind last to first. Later writes in the same log can protect matching text. Separate sessions have no assumed order.
- Overlaps, ambiguous matches, unreadable files and uncertain deletions are held. Newly created files are kept unless you explicitly include their removal and their text still matches. Codex add and Claude Code create can describe [writes to existing files](SECURITY.md#a-creation-record-can-be-misleading), so KeepMine blocks removal from those records.
- A missing upload never implies deletion. When the log contains a full copy, you can download it separately even without the current file. The review manifest lists every path in scope, including files omitted from the patch.
- Unlogged writes, shell effects, moves, binary files and remote state may be missing. A clean textual inverse can still break code. Inspect and test it.

### Check a recovery bundle

Extract **your own** ZIP outside the project. In a disposable copy containing the same current files, check for drift between preview and use.

~~~sh
npx -y github:PlacidusaxAlarak/keepmine --verify ../keepmine/review.json
git apply --check ../keepmine/undo.patch
~~~

The verifier compares full file bytes and reconstructs the expected patch. It detects edits even outside the patch context. The manifest is unsigned. Only trust a bundle you created and reviewed. Once satisfied, apply the patch **in the copy**, run the project's tests, and inspect the result.

~~~sh
git apply ../keepmine/undo.patch
~~~

## Run from source

~~~sh
git clone https://github.com/PlacidusaxAlarak/keepmine.git
cd keepmine
npm run check
node bin/keepmine.mjs --demo
~~~

No npm install step. The app, builder and Node tests have zero package dependencies. Git is used by integration tests. The optional [browser suite](tests/browser.py) uses Python Playwright.

~~~sh
node bin/keepmine.mjs --demo --list
node bin/keepmine.mjs --demo --turn 1 --patch
node bin/keepmine.mjs --session /path/to/log.jsonl --root /path/to/project --list
node bin/keepmine.mjs --session /path/to/log.jsonl --root /path/to/project --turn 3 --json
~~~

CLI output modes include --list for recorded turns, --patch for stdout, and --json for a receipt without source text or prompts. --patch exits 2 when any item is held or no patch is produced. Output may be partial. --no-open prints the single-use local URL. Use --remap only for an explicitly chosen, trusted copy of a moved project.

## Why this exists

A [Codex user](https://github.com/openai/codex/issues/65648) wanted to undo a specific request the following day. [OpenCode reports](https://github.com/anomalyco/opencode/issues/74580) described changes crossing between concurrent sessions. A [Zed discussion](https://github.com/zed-industries/zed/discussions/68593) called for independent control over chat and files.

We screened 36,009 recent public Issues and Discussions across 38 selected repositories, 37 with new posts. A focused review found 29 directly relevant threads from 21 accounts in six projects. [Read the study, counterexamples and limits](research/README.md).

If this saves an edit, a star helps other developers find it. For parser problems, share a **small synthetic example** with [a new issue](https://github.com/PlacidusaxAlarak/keepmine/issues/new). Keep real transcripts private.

[MIT](LICENSE) · [Privacy and limits](SECURITY.md) · [Geist font license](web/fonts/OFL.txt)
