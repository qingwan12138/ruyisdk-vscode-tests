import assert from "node:assert/strict";
import type { subject } from "./contract";
import { selectVersion } from "./judge";

function time(t: number) {
  assert.ok(Number.isFinite(t) && t > 0, "时间戳缺失或格式错误");
  return t;
}
function pid(n: number) {
  assert.ok(Number.isSafeInteger(n) && n > 0, "进程编号无效");
  return n;
}
function only(rows: any[], event: string) {
  const items = rows.filter((e) => e.event === event);
  assert.equal(items.length, 1, event + " 记录缺失或重复");
  return items[0];
}
// The driver records the start of each operation, and the end of each capture.
// Adjacent JavaScript timestamps can coincide at millisecond resolution.
export function timeline(a: any, ops: string[]) {
  assert.deepEqual(
    a.actions.map((x: any) => x.op),
    ops,
  );
  let n = 0,
    last = 0;
  for (const [i, op] of ops.entries()) {
    const at = time(a.actions[i].at);
    assert.ok(at >= last, "动作或截图时间倒置");
    last = at;
    if (op === "capture") {
      const s = a.screens[n++];
      assert.equal(s.stage, ops[i - 1]);
      last = time(s.at);
      assert.ok(last >= at, "截图早于动作");
    }
  }
  assert.equal(a.screens.length, n);
  const start = (op: string) => time(a.actions[ops.indexOf(op)].at);
  const during = (op: string, at: number) => {
    const i = ops.indexOf(op);
    assert.ok(
      i >= 0 && start(op) <= time(at) && at <= a.actions[i + 1].at,
      "记录不在动作窗口内 " + op,
    );
  };
  return { start, during };
}
type Timeline = ReturnType<typeof timeline>;

// Pair each observer invocation with exactly one CLI call, including the held
// version probe. Matching a PID or a status alone cannot establish identity.
export function processTrace(id: subject, a: any, trace: any[], calls: any[]) {
  const install = id === "S038",
    live = a.unpaused === true;
  const gate = only(trace, live ? "active" : "held");
  assert.deepEqual(gate, a.gate);
  assert.match(gate.binary, /^\/tmp\/p0-[\w-]+\/bin\/ruyi$/);
  assert.ok(gate.parent.endsWith("/code"));
  assert.equal(gate.n, id === "S061" ? 3 : 1);
  const start = install ? "requested" : "version";
  const allowed = [start, gate.event, "exit"];
  if (!live) {
    allowed.push("released");
    assert.deepEqual(only(trace, "released"), a.released);
    assert.deepEqual(a.released, {
      ...gate,
      event: "released",
      at: a.released.at,
    });
  }
  if (install) allowed.push("concurrent-exec");
  if (id === "S035" && !a.direct) allowed.push("exec");
  assert.ok(time(gate.at) < time(a.released.at));
  for (const e of trace) {
    assert.ok(allowed.includes(e.event), "意外时序事件");
    pid(e.pid);
    time(e.at);
    assert.equal(e.parent, gate.parent);
    assert.equal(e.binary, gate.binary);
    assert.deepEqual(
      e.args,
      e.event === "exec"
        ? ["--porcelain", "install", "board-util/wlink(==" + a.version + ")"]
        : install
          ? gate.args
          : ["--version"],
    );
  }
  const identified = calls.filter((e) => e.pid !== undefined);
  const starts = trace.filter((e) => e.event === start);
  assert.equal(identified.length, starts.length);
  assert.equal(trace.filter((e) => e.event === "exit").length, starts.length);
  assert.equal(new Set(starts.map((s) => s.pid)).size, starts.length);
  assert.ok(starts.some((s) => s.pid === gate.pid && s.n === gate.n));
  for (const s of starts) {
    const records = trace.filter((e) => e.pid === s.pid);
    const exit = only(records, "exit");
    const matching = identified.filter((c) => c.pid === s.pid);
    assert.equal(matching.length, 1);
    const [c] = matching;
    assert.deepEqual(
      [c.parent, c.binary, c.args, c.exit],
      [s.parent, s.binary, s.args, exit.code],
    );
    assert.ok(Number.isSafeInteger(exit.code));
    assert.ok(
      time(c.started) <= s.at &&
        s.at < exit.at &&
        exit.at <= c.started + time(c.elapsed),
      "调用时间与进程生命周期不一致",
    );
    if (!install) {
      assert.equal(s.code, 0);
      assert.equal(exit.code, 0);
      assert.equal(
        s.value.split("\n")[0],
        id === "S061" ? "Ruyi 0.54.0" : "Ruyi 0.55.0",
      );
      if (s.pid === gate.pid) assert.equal(s.value, gate.value);
    }
    if (s.pid === gate.pid) {
      assert.ok(s.at < gate.at);
      if (live) assert.deepEqual(exit, a.released);
      else assert.ok(a.released.at < exit.at);
    }
  }
  return starts;
}

export function control(meta: any, pkg: string) {
  const html: string = meta.html;
  assert.ok(html.includes('aria-label="' + pkg + "\n"), "树行与待安装包不符");
  assert.equal(
    meta.busy,
    /codicon-loading|codicon-modifier-spin|aria-busy="true"|installing/i.test(
      html,
    ),
  );
  const buttons = (html.match(/<a\b[^>]*>/g) ?? []).filter(
    (b) =>
      b.includes('role="button"') && b.includes('aria-label="Install Package"'),
  );
  assert.ok(buttons.length <= 1, "安装按钮有歧义");
  assert.equal(
    meta.enabled,
    buttons.length === 1 &&
      !/\b(?:hidden|disabled)\b|display:\s*none|visibility:\s*hidden/i.test(
        buttons[0],
      ),
  );
}
export function packageUI(a: any, pkg: string, partial: boolean) {
  const [category, name, version] = pkg.split(/[/@]/);
  const tree = (view: any) => {
    for (const item of [category, name, version])
      assert.ok(view.rows.includes(item));
  };
  tree(a.rowBefore);
  control(a.original, pkg);
  assert.ok(a.original.enabled && !a.original.busy);
  assert.equal(a.notices[0], "Install " + name + " " + version + "?");
  assert.ok(a.notices[1].startsWith("Installing " + name));
  if (partial) return;
  const final = a.retryTree ?? a.afterRefresh;
  tree(final.tree);
  control(final.meta, pkg);
  assert.equal(
    final.installed,
    /\b1\/\d+ installed/.test(final.label) ||
      /codicon-check\b/.test(final.meta.html),
  );
  const cli = a.retryState ?? a.afterInstall;
  assert.equal(typeof cli.installed, "boolean");
  assert.equal(typeof cli.downloaded, "boolean");
}

export function installation(
  a: any,
  trace: any[],
  requests: any[],
  pkg: string,
  clock: Timeline,
) {
  const { gate, released } = a;
  assert.equal(gate.program, gate.binary);
  assert.equal(gate.state, a.unpaused ? "running" : "stopped");
  assert.equal(a.unpaused ? a.firstAlive : a.firstStillHeld, true);
  control(a.during, pkg);
  assert.equal(a.busy, a.during.busy);
  assert.equal(a.repeatAvailable, a.during.enabled);
  assert.equal(
    a.notices.filter((s: string) => s === a.notices[0]).length,
    a.repeatAvailable ? 2 : 1,
  );
  if (a.repeatAvailable) {
    assert.equal(a.notices[2], a.notices[0]);
    clock.during("repeatIfEnabled", a.secondConfirmAt);
  } else assert.equal(a.secondConfirmAt, undefined);
  assert.ok(a.starts === 1 || (a.starts === 2 && a.repeatAvailable));
  const extra = trace.filter((t) => t.event === "concurrent-exec");
  assert.deepEqual(
    a.concurrentAt,
    extra.map((e) => e.at),
  );
  const exits = trace.filter((t) => t.event === "exit");
  assert.deepEqual(
    a.exitCodes,
    exits.map((e) => e.code),
  );
  const launches = [gate, ...extra];
  assert.equal(requests.length, launches.length);
  const ids = launches.flatMap((e) => [pid(e.pid), pid(e.child)]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(gate.at < clock.start("repeatIfEnabled"));
  if (a.unpaused) {
    clock.during("repeatIfEnabled", a.aliveAt);
    assert.ok(gate.at < a.aliveAt && a.aliveAt < released.at);
  } else clock.during("releaseInstall", released.at);
  if (a.installEvidence || a.firstProcess) {
    const p = a.firstProcess;
    clock.during("repeatIfEnabled", p.at);
    assert.deepEqual(
      [p.child, p.parent, p.program],
      [gate.child, gate.pid, gate.binary],
    );
    assert.match(p.state, a.unpaused ? /^[RSD]$/ : /^T$/);
    if (a.unpaused) assert.equal(p.at, a.aliveAt);
    assert.ok(
      gate.at < p.at && p.at < released.at && extra.every((x) => x.at < p.at),
    );
  }
  for (const [i, req] of requests.entries()) {
    const child = launches[i];
    assert.deepEqual([child.pid, child.n], [req.pid, i + 1]);
    const exit = exits.find((x) => x.pid === req.pid);
    assert.ok(req.at < child.at && child.at < exit.at);
    if (a.afterRefresh) assert.ok(exit.at < clock.start("refreshAndCheck"));
    if (i === 0) assert.ok(req.at >= clock.start("install"));
    else {
      const until =
        a.firstProcess?.at ?? (a.unpaused ? a.aliveAt : released.at);
      assert.ok(a.secondConfirmAt < req.at && child.at < until);
    }
  }
}

// Account for every install in the path-filtered strace. In the older launcher
// experiment only a second execve with the same PID proves a real CLI start.
export function cancellation(
  a: any,
  log: string,
  path: string,
  clock: Timeline,
) {
  const { gate, released, retryAt, notices } = a;
  clock.during("cancel", a.cancelAt);
  clock.during("releaseVersion", released.at);
  if (a.direct) clock.during("releaseVersion", a.direct.at);
  clock.during("observeStop", retryAt);
  assert.ok(
    clock.start("install") < gate.at && gate.at < clock.start("cancel"),
  );
  assert.ok(released.at < retryAt && retryAt <= clock.start("retry"));
  assert.equal(typeof a.stopped, "boolean");
  assert.equal(typeof a.afterCancel.installed, "boolean");
  assert.equal(typeof a.afterCancel.downloaded, "boolean");
  assert.equal(notices[2], notices[1]);
  assert.equal(notices[3], a.cancelNotice);
  assert.match(
    a.cancelNotice,
    /Failed to install package|Successfully installed|cancell?ed/i,
  );
  assert.equal(notices[4], notices[0]);
  assert.ok(notices[5].includes("Successfully installed wlink " + a.version));
  const rows = log
    .split(/\r?\n/)
    .filter((l) => l.includes("execve") || l.includes('"install"'))
    .map((line) => {
      const m =
        /^\s*(\d+)\s+(\d+\.\d+)\s+execve\("([^"]+)", (\[.*?\]), [^)]*\)\s*=\s*0\s*$/.exec(
          line,
        );
      assert.ok(m, "无法核实 execve 调用");
      const args = JSON.parse(m[4]);
      assert.ok([path, gate.binary].includes(m[3]));
      assert.equal(args[0], m[3]);
      return {
        pid: pid(Number(m[1])),
        at: time(Number(m[2])),
        exe: m[3],
        args: args.slice(1),
      };
    });
  const probes = rows.filter(
    (r) => r.exe === path && r.args[0] === "--version",
  );
  assert.equal(
    probes.filter(
      (r) =>
        r.pid === gate.pid && r.at >= clock.start("install") && r.at < gate.at,
    ).length,
    1,
  );
  const retryProbe = probes.filter((r) => r.at >= clock.start("retry"));
  assert.equal(retryProbe.length, 1);
  const installs = rows.filter((r) => r.args.includes("install"));
  const launches = installs.filter((r) => r.exe === path);
  assert.equal(new Set(launches.map((r) => r.pid)).size, launches.length);
  assert.deepEqual(
    launches.map((r) => r.at),
    a.launches,
  );
  const executions = installs.filter((r) => r.exe === gate.binary);
  const observed = a.trace.filter((e: any) => e.event === "exec");
  assert.equal(executions.length, observed.length);
  for (const r of installs) {
    assert.deepEqual(r.args, [
      "--porcelain",
      "install",
      "board-util/wlink(==" + a.version + ")",
    ]);
    assert.ok(
      r.at >= released.at && r.at < clock.start("verify"),
      "安装不在释放后的观察窗口",
    );
    if (r.at >= retryAt)
      assert.ok(r.at > retryProbe[0].at, "重试前的启动被错误归入重试");
    if (r.exe === gate.binary) {
      assert.ok(!a.direct);
      const wrapper = launches.find((x) => x.pid === r.pid);
      const event = observed.find((x: any) => x.pid === r.pid);
      assert.ok(wrapper && event && wrapper.at < event.at && event.at < r.at);
      assert.equal(wrapper.at < retryAt, r.at < retryAt);
    }
  }
  const queries = rows.filter(
    (r) =>
      r.exe === gate.binary &&
      JSON.stringify(r.args) ===
        '["--porcelain","list","--name-contains","wlink"]',
  );
  assert.ok(queries.some((r) => released.at < r.at && r.at < retryAt));
  assert.ok(
    queries.some(
      (r) => r.at > retryProbe[0].at && r.at < clock.start("verify"),
    ),
  );
}

export function snapshots(
  a: any,
  choices: any[],
  log: string,
  versions: any[],
  clock: Timeline,
) {
  assert.equal(choices.length, 4);
  const [initial, newer, late, final] = choices;
  for (const [i, op] of [
    "observeOld",
    "readNew",
    "readLate",
    "confirmLatest",
  ].entries())
    clock.during(op, choices[i].at);
  clock.during("openFirst", a.gate.at);
  clock.during("publishInstalled", a.availableAt);
  clock.during("readNew", a.secondAt);
  clock.during("releaseScan", a.released.at);
  clock.during("readLate", a.lateAt);
  assert.ok(
    initial.at < a.gate.at &&
      a.gate.at < a.availableAt &&
      a.availableAt < newer.at &&
      newer.at <= a.secondAt &&
      a.secondAt < a.released.at &&
      a.released.at < late.at &&
      late.at <= a.lateAt &&
      a.lateAt < final.at,
    "管理列表快照不在对应的检查窗口",
  );

  const rows = log
    .split(/\r?\n/)
    .filter((l) =>
      /Scanning for Ruyi|Found \d+ Ruyi installation|Fetched \d+ releases/.test(
        l,
      ),
    );
  assert.deepEqual(rows, a.scans);
  const stamp = (l: string) =>
    time(Date.parse(l.slice(0, 23).replace(" ", "T") + "Z") / 1000);
  const scans = rows.filter((l) => l.includes("Scanning for Ruyi")).map(stamp);
  const found = rows.filter((l) => l.includes("Found ")).map(stamp);
  const fetched = rows.filter((l) => l.includes("Fetched ")).map(stamp);
  assert.deepEqual([scans.length, found.length, fetched.length], [8, 8, 8]);
  // Each management action makes two discoveries. A's second result arrives
  // after both of B's. Release fetches and scan starts still belong to A.
  const sequence = [0, 1, 2, 5, 3, 4, 6, 7];
  const windows = [
    [clock.start("observeOld"), initial.at],
    [clock.start("openFirst"), a.gate.at],
    [clock.start("openSecond"), newer.at],
    [clock.start("confirmLatest"), final.at],
  ];
  for (const [i, j] of sequence.entries()) {
    const [from, to] = windows[Math.floor(i / 2)];
    assert.ok(
      from <= scans[i] &&
        scans[i] <= to &&
        from <= fetched[i] &&
        fetched[i] <= to,
    );
    assert.ok(
      scans[i] < found[j] &&
        (j === 5
          ? a.released.at <= found[j] && found[j] <= late.at
          : found[j] <= to),
    );
  }
  const active = versions.filter((e) => e.n !== 0);
  assert.deepEqual(
    active.map((e) => e.n),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  for (const [i, v] of active.entries()) {
    const [from, to] = windows[1 + Math.floor(i / 3)];
    assert.ok(from <= v.at && v.at <= to);
  }
}

// Diagnose the failure itself. A new run on a historical commit may have an
// entirely different cause, e.g. an actual change of the latest release.
export function interruption(
  r: any,
  raw: string,
  preflight: any[],
  dom: () => any[],
) {
  const c = r.cases[0],
    a = c.actual,
    id = r.reach.id;
  if (c.status === "environment") return "环境异常";
  if (c.status === "script") return "脚本错误";
  const msg = String(c.error || r.error || "").split("\n")[0];
  if (c.status === "not-run" && id === "S061") {
    const file =
      /^Error: (\/tmp\/p0-[\w-]+\/trace\/staged) exit 1 see raw.log fatal error: the Ruyi toolchain mux is not configured$/.exec(
        msg,
      );
    if (
      file &&
      raw.includes(
        file[1] +
          " --version\nfatal error: the Ruyi toolchain mux is not configured",
      )
    )
      return "脚本错误";
  }
  if (c.status !== "blocked" || a?.actions?.length !== 1 || !raw.includes(msg))
    return "证据不足";
  if (
    id === "S061" &&
    a.actions[0].op === "observeOld" &&
    msg === "Error: 最新稳定版不再是该实验的目标"
  ) {
    const options = dom().filter(
      (x) => x.role === "option" && /Update Ruyi to /.test(x.label),
    );
    if (
      options.length === 1 &&
      /\bUpdate Ruyi to 0\.55\.0, /.test(options[0].label)
    )
      return "脚本错误";
  }
  if (id !== "S061" && a.actions[0].op === "selectPackage") {
    if (msg === "Error: 索引中缺少 wlink") {
      const pkg = preflight.find(
        (p) => p.category === "board-util" && p.name === "wlink",
      );
      if (
        pkg &&
        raw.includes('"name":"wlink"') &&
        pkg.vers.some((v: any) => v.remarks?.includes("latest")) &&
        selectVersion(preflight, r.preflight.versions).includes("-ruyi.")
      )
        return "脚本错误";
    }
    if (
      r.version === "0.1.8" &&
      msg === "Error: 缺少 wlink 所在分类" &&
      a.initial?.rows?.length &&
      !a.initial.rows.includes("board-util") &&
      dom().some(
        (x) => x.role === "button" && x.label === "Clear Package Search",
      )
    )
      return "旧版缺少对照入口";
  }
  return "证据不足";
}
