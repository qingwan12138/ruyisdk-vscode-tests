#!/usr/bin/python3
"""Linux only. Delay a real version response or suspend our own installation.
   Keep the normal CLI path for all calls outside the selected timing window.
"""
import fcntl
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

root = Path(__file__).resolve().parent
with (root / "reach.json").open(encoding="utf8") as f:
    cfg = json.load(f)
out = Path(cfg["out"])
exe = cfg["binary"]
case = cfg["id"]
args = sys.argv[1:]
pid = os.getpid()
parent = os.readlink("/proc/%d/exe" % os.getppid())
start = time.time()
arm = root / "gate"
release = root / "resume"


def emit(event, **fields):
    row = dict(event=event, pid=pid, binary=exe, parent=parent,
               args=args, at=time.time(), **fields)
    with (out / "timing.jsonl").open("a", encoding="utf8") as f:
        f.write(json.dumps(row) + "\n")


def ordinal():
    if not arm.is_file():
        return 0
    with arm.open("r+", encoding="utf8") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        index = int(f.read()) + 1
        f.seek(0)
        f.truncate(0)
        f.write(str(index))
        f.flush()
        return index


def pause(seconds, **fields):
    deadline = time.monotonic() + seconds
    emit("held", **fields)
    while not release.is_file() and time.monotonic() < deadline:
        time.sleep(0.015)
    emit("released" if release.is_file() else "expired", **fields)


def finished(rc):
    emit("exit", code=rc)
    with (root / "calls.jsonl").open("a", encoding="utf8") as f:
        f.write(json.dumps(dict(binary=exe, parent=parent, args=args,
                                started=start, elapsed=time.time()-start,
                                exit=rc, pid=pid)) + "\n")
    sys.exit(rc)


if args == ["--version"] and case in ("S035", "S061"):
    n = ordinal()
    p = subprocess.run([exe, *args], stdout=subprocess.PIPE)
    version = p.stdout.decode("utf8", errors="replace").strip()[:80]
    emit("version", n=n, value=version, code=p.returncode)
    if n == (1 if case == "S035" else 3) and p.returncode == 0:
        pause(8 if case == "S035" else 95, n=n, value=version)
    sys.stdout.buffer.write(p.stdout)
    sys.stdout.buffer.flush()
    finished(p.returncode)

if "install" in args and case == "S035":
    # Preserve the plugin's signal target. strace records even a short-lived
    # launch killed before the interpreter reaches this line.
    emit("exec")
    os.execv(exe, [exe, *args])

if "install" in args and case == "S038":
    n = ordinal()
    emit("requested", n=n)
    with (out / ("install-%d.stderr" % n)).open("wb") as log:
        p = subprocess.Popen([exe, *args], stderr=subprocess.PIPE)
        try:
            if n == 1 and cfg["unpaused"]:
                emit("active", n=n, child=p.pid, state="running",
                     program=os.readlink("/proc/%d/exe" % p.pid))
            elif n == 1:
                # Popen has returned only once the official binary was exec'ed.
                p.send_signal(signal.SIGSTOP)
                for _ in range(100):
                    if p.poll() is not None:
                        break
                    status = Path("/proc/%d/status" % p.pid).read_text()
                    if "\nState:\tT" in status:
                        pause(50, n=n, child=p.pid, state="stopped",
                              program=os.readlink("/proc/%d/exe" % p.pid))
                        break
                    time.sleep(0.005)
            else:
                emit("concurrent-exec", n=n, child=p.pid)
        finally:
            if n == 1 and not cfg["unpaused"]:
                p.send_signal(signal.SIGCONT)
        for chunk in iter(lambda: p.stderr.read1(8192), b""):
            log.write(chunk)
            sys.stderr.buffer.write(chunk)
            sys.stderr.buffer.flush()
        finished(p.wait())

os.execv(str(root / "normal"), [str(root / "normal"), *args])
