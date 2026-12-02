#!/usr/bin/env python3
"""Refresh JobMap and optionally carry its recruitment state between deployments."""

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATE_REF = "refs/heads/jobmap-state"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".restore.tmp")
    temporary.write_bytes(json_bytes(value))
    temporary.replace(path)


def git(*args, data=None, check=True):
    return subprocess.run(
        ["git", *args], cwd=ROOT, input=data, stdout=subprocess.PIPE,
        check=check, timeout=90,
    )


def state_files():
    data = ROOT / "data"
    employers = read_json(data / "shenzhen-bme-employers.json")
    sources = {item["id"]: item for item in read_json(data / "official-sources.json")}
    snapshots = {}
    for employer in employers:
        if source_id := employer.get("catalog"):
            if not re.fullmatch(r"[a-z0-9-]+", source_id):
                raise ValueError(f"Invalid snapshot ID: {source_id}")
            snapshots[source_id] = (data / "official" / (source_id + ".json"), sources[source_id])
    return data / "cache" / "bme-daily.json", snapshots, employers


def restore_state(remote, report_path, snapshots):
    head = git("ls-remote", "--exit-code", "--heads", "--", remote, STATE_REF, check=False)
    if head.returncode == 2:
        return None
    head.check_returncode()
    git("fetch", "--no-tags", "--depth=1", "--", remote, STATE_REF)
    parent = git("rev-parse", "FETCH_HEAD").stdout.decode("ascii").strip()
    state = json.loads(git("show", f"{parent}:state.json").stdout)
    if state["version"] != 1:
        raise ValueError("Unsupported JobMap state version")
    for source_id, (path, source) in snapshots.items():
        snapshot = state["snapshots"].get(source_id)
        if not snapshot or any(snapshot.get(key) != source[key] for key in ("company", "city", "portalUrl")):
            continue
        existing = read_json(path) or {}
        if snapshot["fetchedAt"] > existing.get("fetchedAt", ""):
            write_json(path, snapshot)
    report = state["report"]
    current = read_json(report_path) or {}
    if report["completedAt"] > current.get("completedAt", ""):
        write_json(report_path, report)
    return parent


def save_state(remote, parent, report, snapshots):
    persisted_report = {
        **report,
        "employers": {
            employer: {key: value for key, value in entry.items() if key != "portalLastSuccessful"}
            for employer, entry in report["employers"].items()
        },
    }
    for entry in persisted_report["employers"].values():
        if "candidates" in (entry.get("lastSuccessful") or {}):
            entry["lastSuccessful"] = {"at": entry["lastSuccessful"]["at"]}
    state = {"version": 1, "report": persisted_report, "snapshots": {}}
    for source_id, (path, _) in snapshots.items():
        if snapshot := read_json(path):
            state["snapshots"][source_id] = snapshot
    blob = git("hash-object", "-w", "--stdin", data=json_bytes(state)).stdout.strip()
    entry = b"100644 blob " + blob + b"\tstate.json\n"
    tree = git("mktree", data=entry).stdout.decode("ascii").strip()
    args = ["commit-tree", tree, "-m", "Persist JobMap recruitment state"]
    if parent:
        args.extend(["-p", parent])
    commit = git(*args).stdout.decode("ascii").strip()
    git("push", "--", remote, f"{commit}:{STATE_REF}")


def refresh(remote):
    report_path, snapshots, employers = state_files()
    parent = restore_state(remote, report_path, snapshots) if remote else None
    previous = read_json(report_path) or {}
    env = os.environ.copy()
    if remote:
        env["JOBMAP_COMPACT_SNAPSHOTS"] = "1"
    subprocess.run(["node", "scripts/update-daily.mjs"], cwd=ROOT, env=env, check=True)
    report = read_json(report_path)
    if not report or not report.get("completedAt") or report["startedAt"] == previous.get("startedAt"):
        raise RuntimeError("The daily refresh did not produce a new report.")
    results = report["employers"]
    refreshed = sum(
        results.get(employer["id"], {}).get("attempt", {}).get("result") in {"complete", "partial"}
        for employer in employers if employer.get("catalog")
    )
    print(f"Official catalogs refreshed: {refreshed}/{len(snapshots)}", flush=True)
    if snapshots and not refreshed:
        raise RuntimeError("No official catalog was refreshed. Keep the previously deployed site.")
    if remote:
        save_state(remote, parent, report, snapshots)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state-remote", metavar="REMOTE", help="Persist refresh state in this Git remote.")
    args = parser.parse_args()
    try:
        refresh(args.state_remote)
    except (subprocess.SubprocessError, OSError, RuntimeError, ValueError, KeyError) as error:
        print(f"JobMap refresh failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
