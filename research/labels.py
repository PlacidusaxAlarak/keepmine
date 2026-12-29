"""Manual judgements on every hit in the focused title screen. Version of 29 Dec 2026.
D = direct evidence about the scope, integrity or review of file undo.
A = adjacent design context, not counted as direct demand. X = out of scope.
Each note paraphrases a report, not an independent confirmation.
"""
LABELS = {}
def mark(repo, reason, code, *numbers):
    for number in numbers:
        assert (repo,number) not in LABELS
        LABELS[repo,number] = code,reason

r='anomalyco/opencode'
mark(r,'Subagent lifecycle or delivery, no specific file rollback','X',67653,73533,74811,75856)
mark(r,'Conversation state, prompt boundaries or model replay','X',68335,68742,69235,70071,70503,74377,75325)
mark(r,'Concurrent configuration write outside per-turn undo','A',69768)
mark(r,'Checkpoint-bounded diff review over multiple turns','A',69980)
mark(r,'Whole-tree attribution can include another session (same upstream #54026)','D',71355,74580,75940)
mark(r,'Forked conversation disagrees with restored disk state','A',71883)
mark(r,'Plugin notifications on moving a session','X',73337)
mark(r,'Old checkpoint store not located after project move','A',73554)
mark(r,'Restore stops after a file becomes a directory','D',76192)
mark(r,'Need separate choices for rewinding chat and files','D',76245)
mark(r,'Step removed but its file writes left behind','D',76580)
mark(r,'Pre-image too large. Undo can mistake a pre-existing file for a new one','D',76834)
r='anthropics/claude-code'
mark(r,'Prompt editor undo buffer','X',114788)
mark(r,'Checkpoint omissions for shell or delegated file edits (one reporting account)','D',115191,115292,115317,115347,115369,115399)
mark(r,'Guard file rollback against a newer revision','D',115330)
mark(r,'Worktree sync or autonomous orchestration','X',115506,115535)
mark(r,'Unintended model change, not a rollback facility','A',116001)
mark(r,'Remote access or visibility of rewind control','A',116211,116598)
mark(r,'Unusable checkpoint content risks overwriting live file','D',117684)
mark(r,'Model selection, prompt list, deletion or transcript resume','X',118228,119062,119784,120769)
r='cline/cline'
mark(r,'Checkpoint implementation, unrelated to undo selection','X',16126)
mark(r,'Restore enabled for an already-restored step','A',16206)
r='google-gemini/gemini-cli'
mark(r,'Line endings prevent reversing a write','D',30834)
mark(r,'Restored files can disappear again during cleanup','D',31004)
mark(r,'Rejected edit recorded as reversible','D',31048)
mark(r,'Pre-compression file edit omitted from list','D',31050)
mark(r,'Delegated file edit missing from rewind','D',31051)
mark(r,'Same basename, two different affected paths','D',31125)
r='microsoft/vscode'
mark(r,'Chat restore, confirmation, command or runtime state','X',351257,351471,352034,354393)
mark(r,'No change controls for file edits after user reply','D',352344)
mark(r,'Shell file changes missing from review or restore','D',353428,353891)
r='openai/codex'
mark(r,'Launch or conversation history issue','X',64801,70672)
mark(r,'Review and undo a particular turn independently','D',65648,66622,67953)
mark(r,'Attempted rollback did not restore the application','D',67164)
mark(r,'Lost hosted workspace, handoff or whole-project backup','A',67183,67766,69435,70325)
mark(r,'Checkpoint storage / side effects, not selecting the edit','A',67949,69700)
r='zed-industries/zed'
mark(r,'File restoration should be optional when rewinding a turn','D',68593)
