"""Reconcile published selections and outcomes offline, without the source files."""
from collections import Counter
from pathlib import Path
import csv
import json
import re

ROOT = Path(__file__).resolve().parent / "results"


def records(name):
    with (ROOT / (name + ".csv")).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def manifest(name):
    return json.loads((ROOT / (name + ".json")).read_text(encoding="utf-8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def reconcile():
    history = records("field-history")
    commits = {r["commit"]: r for r in history}
    require(len(commits) == len(history) == 700, "Distinct history entries")
    for row in history:
        eligible = ("2026-11-29T08:57:32Z" <= row["committed_at"] < "2026-12-29T08:57:32Z"
                    and row["parents"] == "1" and 1 <= int(row["changed_files"] or 0) <= 16)
        require(eligible == (row["decision"] != "out-of-scope"), "History filter")
    require(len(set(r["repo"] for r in history)) == 12, "Missing project")
    print("History", dict(Counter(r["decision"] for r in history)))

    all_pairs, paths, outcomes = {}, set(), []
    for name, result, phase, quota in [
        ("field-pairs", "field-checks", "first", 10),
        ("field-holdout", "holdout-checks", "more", 5)
    ]:
        group = [r for r in manifest(name) if r["status"] == "included"]
        rows = records(result)
        require(len(rows) == len(group) == quota * 12, "Wrong number of pairs")
        expected = {r["commit"] for r in history if r["decision"] == phase+"-included"}
        require(set(r["commit"] for r in group) == expected, "Wrong history subset")
        require(set(Counter(r["repo"] for r in group).values()) == {quota}, "Quota mismatch")
        for i, (entry, row) in enumerate(zip(group, rows), 1):
            key = (entry["repo"], entry["path"])
            if phase == "more":
                require(key not in paths, "Repeated holdout path")
            paths.add(key)
            oid = entry["commit"]
            require(oid not in all_pairs and row["commit"] == oid and int(row["case"]) == i, "Pair order")
            require(entry["repo"] == commits[oid]["repo"] == row["repo"], "Wrong repository")
            require(entry["date"] == commits[oid]["committed_at"], "Wrong date")
            require(1 <= entry["changes"] <= 320, "Wrong change size")
            all_pairs[oid] = entry
        outcomes.extend(rows)
    baseline = records("field-v1.4")
    require(len(baseline) == 120, "Wrong baseline size")
    for old, new in zip(baseline, outcomes):
        require(all(old[k] == new[k] for k in old), "Baseline changed")
    applied = 0
    print("Commits", len(all_pairs), "paths", len(paths), "changed lines", sum(r["changes"] for r in all_pairs.values()))
    for mode in ("short", "complete", "prepend", "overlap", "widePrepend", "wideOverlap"):
        counts = Counter(row[mode] for row in outcomes)
        require("failed" not in counts, "Failed proposal")
        applied += sum(counts[k] for k in ("exact", "partial", "protected-plus-disjoint"))
        print(mode, dict(counts))
    print("Controlled patches", applied)

    chains = manifest("chains")
    require(len(chains) == len(all_pairs) and {e["later"] for e in chains} == set(all_pairs), "Chain coverage")
    for row in chains:
        pair = all_pairs[row["later"]]
        require([pair[k] for k in ("repo", "path", "original", "result")] ==
                [row[k] for k in ("repo", "path", "b", "c")], "Different second change")
        if row["status"] == "included":
            require("2026-11-29T08:57:32Z" <= row["earlierDate"] < pair["date"], "Invalid chain dates")
            require(re.fullmatch("[0-9a-f]{40}", row["a"]) and row["a"] != row["b"], "Invalid base")
    print("Chains", dict(Counter(r["status"] for r in chains)))
    used = [r for r in chains if r["status"] == "included"]
    before, after = records("chains-initial"), records("chains-final")
    require(len(before) == len(after) == len(used), "Missing results")
    updated = []
    for i, (case, old, new) in enumerate(zip(used, before, after), 1):
        require(int(old["case"]) == int(new["case"]) == i, "Chain order")
        require(all(case[k] == old[k] == new[k] for k in ("repo", "earlier", "later")), "Chain mismatch")
        require((new["git"] == "conflict") == (new["comparison"] == "unscored"), "Conflict scored")
        require(int(new["nearby"]) <= int(new["selected"]), "Bad warning count")
        require(new["sharedLines"] == new["interiorGaps"] == "0", "Overlapping proposal")
        if any(old[k] != new[k] for k in old):
            updated.append(i)
    print("Changed case numbers", updated)
    print("Comparison", dict(Counter((r["git"], r["proposal"], r["comparison"]) for r in after)))
    for metric in ["selected", "held", "boundaryPairs", "nearby"]:
        print(metric, sum(int(r[metric]) for r in after), "in", sum(int(r[metric]) > 0 for r in after), "cases")
    print("Warnings by group", dict(Counter((r["git"], r["proposal"]) for r in after if int(r["nearby"]))))


if __name__ == "__main__":
    reconcile()
