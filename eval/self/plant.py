#!/usr/bin/env python3
"""Make a copy of an implement.sh record with the defects of planted.json in its lab.

usage: plant.py RECORD KEY        KEY such as hours-1; writes RECORD-planted

Each change must match exactly once. File times are kept, so the resumed agent
gets no notice that a file changed. The project's own suite must still pass.
"""
import json, os, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path

record, key = Path(sys.argv[1]), sys.argv[2]
target = record.with_name(record.name + "-planted")
shutil.copytree(record, target, ignore=shutil.ignore_patterns("proof*", "control*"))
with tempfile.TemporaryDirectory() as tmp:
    with tarfile.open(record / "lab.tgz") as tar:
        tar.extractall(tmp, filter="fully_trusted")
    for change in json.loads((Path(__file__).parent / "planted.json").read_text())[key]:
        path = Path(tmp) / change["file"]
        times, text = path.stat(), path.read_text()
        assert text.count(change["find"]) == 1, (key, change["id"], text.count(change["find"]))
        path.write_text(text.replace(change["find"], change["replace"]))
        os.utime(path, ns=(times.st_atime_ns, times.st_mtime_ns))
    suite = subprocess.run(["npm", "test", "--silent"], cwd=tmp, capture_output=True, text=True)
    print(key, "suite", "passes" if suite.returncode == 0 else "FAILS\n" + "\n".join(l for l in suite.stdout.splitlines() if "✖" in l)[:600])
    if suite.returncode:
        shutil.rmtree(target)
        sys.exit(1)
    subprocess.run(["tar", "-czf", target / "lab.tgz", "-C", tmp, "."], check=True)
