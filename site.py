#!/usr/bin/env python3
"""Build tracker for Ballistic: updates status.json (read live by the page) and publishes it.

    site.py start "<task>"            mark a task active (substring match) and make it the current focus
    site.py done "<task>"             mark a task done
    site.py pct "<task>" <0-100>      partial progress on an active task
    site.py now "<text>"              what is happening right now
    site.py log "<text>"              add an activity log entry
    site.py shot <png> "<caption>" [--phase p4]   add a screenshot (resized JPEG in shots/)
    site.py agent <name> <status> ["note"]        running / done / failed / idle
    site.py push ["message"]          refresh repo stats, commit and push
    site.py show                      print the progress summary

Add --push to any command to publish straight away.
"""

import json
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
STATUS = HERE / "status.json"
SHOTS = HERE / "shots"
GAME = Path.home() / "Code" / "ballistic"


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def load():
    return json.loads(STATUS.read_text())


def save(d):
    d["updated"] = now_iso()
    tmp = STATUS.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, indent=1, ensure_ascii=False))
    tmp.replace(STATUS)


def find_task(d, query):
    q = query.lower()
    hits = [(p, t) for p in d["phases"] for t in p["tasks"] if q in t["name"].lower()]
    exact = [(p, t) for p, t in hits if t["name"].lower() == q]
    if exact:
        return exact[0]
    if len(hits) != 1:
        names = ", ".join(t["name"] for _, t in hits) or "none"
        sys.exit(f"'{query}' matches {len(hits)} tasks: {names}")
    return hits[0]


def log(d, text, kind="info"):
    d["log"].insert(0, {"date": now_iso(), "text": text, "kind": kind})
    del d["log"][300:]


def cmd_start(d, name):
    p, t = find_task(d, name)
    t["status"] = "active"
    t.setdefault("started", now_iso())
    d["now"] = {"text": t["name"], "phase": p["name"], "since": now_iso()}
    log(d, f"Started: {t['name']}", "start")


def cmd_done(d, name):
    p, t = find_task(d, name)
    t["status"] = "done"
    t.setdefault("started", now_iso())
    t["done"] = now_iso()
    t.pop("pct", None)
    log(d, f"Done: {t['name']}", "done")
    if all(x["status"] == "done" for x in p["tasks"]):
        log(d, f"Phase complete: {p['name']}", "phase")


def cmd_pct(d, name, pct):
    _, t = find_task(d, name)
    t["pct"] = max(0, min(100, int(pct)))
    if t["status"] == "todo":
        t["status"] = "active"
        t.setdefault("started", now_iso())


def cmd_shot(d, src, caption, phase=None):
    src = Path(src)
    SHOTS.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    slug = re.sub(r"[^a-z0-9]+", "-", src.stem.lower()).strip("-")
    out = SHOTS / f"{stamp}-{slug}.jpg"
    # sips ships with macOS: resize to 1600 px wide and convert to a JPEG.
    tmp = out.with_suffix(".png")
    shutil.copy(src, tmp)
    subprocess.run(["sips", "-Z", "1600", str(tmp)], check=True, capture_output=True)
    subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82", str(tmp), "--out", str(out)],
                   check=True, capture_output=True)
    tmp.unlink()
    d["shots"].insert(0, {"file": f"shots/{out.name}", "caption": caption, "phase": phase, "date": now_iso()})
    log(d, f"Screenshot: {caption}", "shot")


def cmd_agent(d, name, status, note=""):
    agents = {a["name"]: a for a in d["agents"]}
    a = agents.get(name) or {"name": name, "since": now_iso()}
    if a.get("status") != status:
        a["since"] = now_iso()
        log(d, f"Agent {name}: {status}" + (f" ({note})" if note else ""), "agent")
    a["status"] = status
    a["note"] = note
    agents[name] = a
    d["agents"] = list(agents.values())


def git(*args):
    return subprocess.run(["git", "-C", str(GAME), *args], capture_output=True, text=True).stdout


def repo_stats(d):
    if not (GAME / ".git").exists():
        return
    rows = []
    for line in git("log", "-12", "--format=%h%x1f%aI%x1f%s").splitlines():
        sha, date, subject = line.split("\x1f", 2)
        rows.append({"sha": sha, "date": date, "subject": subject})
    gd = [p for p in GAME.rglob("*.gd") if ".godot" not in p.parts]
    lines = sum(len(p.read_text(errors="ignore").splitlines()) for p in gd)
    tests = sum(len(re.findall(r"^func test_", p.read_text(errors="ignore"), re.M))
                for p in (GAME / "tests" / "cases").glob("test_*.gd"))
    models = len([p for p in GAME.rglob("*.glb") if ".godot" not in p.parts and "out" not in p.parts])
    sounds = len([p for p in (GAME / "audio").rglob("*") if p.suffix in (".wav", ".ogg")])
    d["repo"] = {
        "commits": int(git("rev-list", "--count", "HEAD").strip() or 0),
        "recent": rows,
        "gd_files": len(gd),
        "gd_lines": lines,
        "tests": tests,
        "models": models,
        "sounds": sounds,
    }


def summary(d):
    total = sum(t.get("w", 1) for p in d["phases"] for t in p["tasks"])
    done = sum(t.get("w", 1) * (1 if t["status"] == "done" else t.get("pct", 0) / 100)
               for p in d["phases"] for t in p["tasks"])
    return 100.0 * done / total


def cmd_push(d, message=None):
    repo_stats(d)
    save(d)
    msg = message or f"Update progress: {summary(d):.0f}%"
    subprocess.run(["git", "-C", str(HERE), "add", "-A"], check=True)
    r = subprocess.run(["git", "-C", str(HERE), "commit", "-q", "-m", msg], capture_output=True, text=True)
    if r.returncode != 0 and "nothing to commit" not in r.stdout + r.stderr:
        sys.exit(r.stderr)
    subprocess.run(["git", "-C", str(HERE), "pull", "--rebase", "-q"], capture_output=True)
    subprocess.run(["git", "-C", str(HERE), "push", "-q"], check=True)
    print(f"published: {summary(d):.1f}%")


def main(argv):
    push = "--push" in argv
    argv = [a for a in argv if a != "--push"]
    phase = None
    if "--phase" in argv:
        i = argv.index("--phase")
        phase = argv[i + 1]
        del argv[i:i + 2]
    if not argv:
        sys.exit(__doc__)
    d = load()
    cmd, args = argv[0], argv[1:]
    if cmd == "start":
        cmd_start(d, args[0])
    elif cmd == "done":
        cmd_done(d, args[0])
    elif cmd == "pct":
        cmd_pct(d, args[0], args[1])
    elif cmd == "now":
        d["now"] = {**d.get("now", {}), "text": args[0], "since": now_iso()}
    elif cmd == "log":
        log(d, args[0])
    elif cmd == "shot":
        cmd_shot(d, args[0], args[1] if len(args) > 1 else Path(args[0]).stem, phase)
    elif cmd == "agent":
        cmd_agent(d, args[0], args[1], args[2] if len(args) > 2 else "")
    elif cmd == "push":
        cmd_push(d, args[0] if args else None)
        return
    elif cmd == "show":
        print(f"{summary(d):.1f}% done")
        for p in d["phases"]:
            n = sum(t["status"] == "done" for t in p["tasks"])
            print(f"  {p['name']}: {n}/{len(p['tasks'])}")
        return
    else:
        sys.exit(__doc__)
    save(d)
    if push:
        cmd_push(d)


if __name__ == "__main__":
    main(sys.argv[1:])
