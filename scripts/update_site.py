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


def assess_refresh(previous, report, employers, inventory):
    """Compare published records, not counts from unfiltered recruitment portals."""
    catalogs = [e for e in employers if e.get("catalog") and not e.get("archived")]
    rows, warnings = [], []
    complete = 0
    old = previous.get("inventory", {})
    current = {job["id"]: job["employer"] for job in inventory}
    if len(current) != len(inventory):
        raise ValueError("Duplicate public job ID")
    seen = set(previous.get("seenIds", [])) | set(old)
    added = set(current) - seen if old else set()
    restored = (set(current) - set(old)) & seen
    missing = set(old) - set(current)
    report["inventory"] = current
    report["seenIds"] = sorted(seen | set(current))
    report["changes"] = {k: sorted(v) for k, v in (
        ("added", added), ("missing", missing), ("restored", restored))}
    report["history"] = (previous.get("history", []) + [
        {"at": report["completedAt"], "count": len(current), **report["changes"]}
    ])[-30:]
    for employer in catalogs:
        key = employer["id"]
        entry = report["employers"][key]
        prior = previous.get("employers", {}).get(key, {})
        result = entry["attempt"]["result"]
        ok = result == "complete"
        complete += int(ok)
        streak = entry["incompleteRuns"] = 0 if ok else prior.get("incompleteRuns", 0) + 1
        last = prior.get("lastCompleteAt")
        if not last and (prior.get("lastSuccessful") or {}).get("complete"):
            last = prior["lastSuccessful"]["at"]
        entry["lastCompleteAt"] = entry["lastSuccessful"]["at"] if ok else last
        before = sum(v == key for v in old.values())
        count = sum(v == key for v in current.values())
        if streak >= 2:
            warnings.append(f"{employer['name']} 连续 {streak} 轮未完整更新")
        if before >= 3 and count * 2 <= before:
            warnings.append(f"{employer['name']} 公开岗位由 {before} 降至 {count}")
        delta = (sum(current[j] == key for j in added), sum(old[j] == key for j in missing),
                 sum(current[j] == key for j in restored))
        checked = (entry["lastCompleteAt"] or "—")[:16].replace("T", " ")
        rows.append(f"| {employer['name']} | {result} | {streak} | {checked} | {count} | +{delta[0]} / −{delta[1]} / ↻{delta[2]} |")
    blocked = []
    if not current or (old and len(current) * 10 < len(old) * 7):
        blocked.append(f"岗位总量异常 {len(old)} → {len(current)}")
    if catalogs and complete * 5 < len(catalogs) * 3:
        blocked.append(f"完整更新比例低于 60%（{complete}/{len(catalogs)}）")
    checks = [p for p in report.get("postings", {}).values()
              if p["attempt"]["at"] >= report["startedAt"]]
    states = {k: sum(p["state"] == k for p in checks)
              for k in ["closed", "unknown", "apply-link-visible"]}
    summary = ["## 深圳生医工实习地图", "",
               f"本轮共 {len(current)} 条岗位，完整更新 {complete}/{len(catalogs)} 个岗位源。",
               (f"新增 {len(added)} · 消失 {len(missing)} · 恢复 {len(restored)}" if old else "首次生成岗位变化基线"),
               "", f"单独检查的原文页中，{states['apply-link-visible']} 个有投递入口，"
               f"{states['closed']} 个已关闭，{states['unknown']} 个状态未确认。", "",
               *["- " + item for item in blocked + warnings], "",
               "| 来源 | 本轮结果 | 连续不完整 | 上次完整 UTC | 岗位 | 新增 / 消失 / 恢复 |",
               "| --- | --- | ---: | --- | ---: | --- |", *rows]
    return blocked, warnings, "\n".join(summary)


def smoke_test():
    import time
    from urllib.request import urlopen
    env = dict(os.environ, HOST="127.0.0.1", PORT="4187", BASE="http://127.0.0.1:4187/shenzhen-bme/",
               SHOTS=str(ROOT / "data/cache/qa"))
    with subprocess.Popen(["node", "scripts/serve.mjs"], cwd=ROOT, env=env, stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("Preview server did not start")
                try:
                    with urlopen(env["BASE"], timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("Preview server is unavailable")
            subprocess.run(["node", "scripts/shot.mjs"], cwd=ROOT, env=env, check=True, timeout=110)
        finally:
            server.terminate()


def refresh(remote, check_ui=False):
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
    inventory = read_json(report_path.with_name("published-jobs.json"))
    blocked, warnings, summary = assess_refresh(previous, report, employers, inventory)
    print(summary, flush=True)
    if path := os.getenv("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as output:
            output.write(summary + "\n")
    for message in warnings:
        print("::warning title=岗位源异常::" + message)
    if blocked:
        raise RuntimeError("；".join(blocked) + "。保留原站和最近通过检查的快照。")
    if check_ui:
        smoke_test()
    write_json(report_path, report)
    if remote:
        save_state(remote, parent, report, snapshots)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state-remote", metavar="REMOTE", help="Persist refresh state in this Git remote.")
    parser.add_argument("--check-ui", action="store_true", help="Check desktop and mobile journeys before saving snapshots.")
    args = parser.parse_args()
    try:
        refresh(args.state_remote, args.check_ui)
    except (subprocess.SubprocessError, OSError, RuntimeError, ValueError, KeyError) as error:
        print(f"JobMap refresh failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
