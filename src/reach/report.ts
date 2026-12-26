import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { fetchRun } from "../accept/evidence";
import { repository } from "../author/evidence";
import { readJson, sha } from "../planner/input";
import { save } from "../planner/run";
import { hash, pinned } from "../target";
import { contract, subjects, type subject } from "./contract";
import { betaDigest, oldDigest, stableDigest } from "./environment";
import {
  executions,
  judge,
  readChoices,
  selectedPackage,
  selectVersion,
} from "./judge";
import { program } from "./plan";
import { installRecords, requireInstallEvidence } from "./install";
import {
  cancellation,
  installation,
  interruption,
  packageUI,
  processTrace,
  snapshots,
  timeline,
} from "./evidence";

export function batches(input: string) {
  const seen = new Set<string>();
  return input.split(",").map((part) => {
    const m = /^([1-9]\d{7,15}):(three|S035|S038|S061)$/.exec(part);
    assert.ok(
      m && !seen.has(m[1]) && seen.size < 20,
      "批次格式错误、重复或过多",
    );
    seen.add(m[1]);
    return {
      run: m[1],
      cases: m[2] === "three" ? subjects : [m[2] as subject],
    };
  });
}
export function checkScans(log: string) {
  assert.doesNotMatch(
    log,
    /Failed to fetch GitHub releases|Update check failed/,
  );
  assert.equal(
    [...log.matchAll(/Fetched [1-9]\d* releases from GitHub/g)].length,
    8,
  );
  const rows = [...log.matchAll(/Found (\d+) Ruyi installation/g)].map((m) =>
    Number(m[1]),
  );
  // Baseline pair, first list, both passes of the newer check, delayed result, recovery pair.
  assert.deepEqual(rows, [1, 1, 1, 2, 2, 1, 2, 2]);
  return rows;
}
export function childWindow(a: any, trace: any[]) {
  const extras = trace.filter((e) => e.event === "concurrent-exec");
  assert.equal(extras.length, a.starts - 1);
  for (const t of extras) assert.ok(a.gate.at < t.at && t.at < a.released.at);
  const rows = [a.gate, ...extras],
    children = rows.map((t) => t.child);
  const ids = rows.flatMap((t) => [t.pid, t.child]);
  assert.ok(ids.every((n) => Number.isSafeInteger(n) && n > 0));
  assert.equal(new Set(ids).size, ids.length);
  const exits = trace.filter((e) => e.event === "exit");
  assert.equal(exits.length, a.starts);
  for (const t of rows) {
    const exit = exits.find((e) => e.pid === t.pid);
    assert.ok(
      exit && exit.at > t.at && (t !== a.gate || exit.at >= a.released.at),
    );
  }
  return children;
}
// The request that finishes first can be either CLI. Keep source, stderr and
// completion timestamps in launch order, never in order of exit.
export function cacheConflict(
  first: string,
  second: string,
  source?: {
    distfiles: any[];
    root: string;
    requests: any[];
    trace: any[];
  },
) {
  function data(log: string) {
    const lines = log.split(/\r?\n/);
    const entries = lines.flatMap((l, line) =>
      l.startsWith("{") ? [{ ...JSON.parse(l), line }] : [],
    );
    const messages = entries
      .filter((e) => e.ty === "log-v1")
      .map((e) => ({
        at: e.t,
        line: e.line,
        text: e.msg.replaceAll("\n", "") as string,
      }));
    const done = entries.filter(
      (e) =>
        e.ty === "downloadprogress-v1" &&
        e.done === true &&
        e.error === null &&
        e.total_bytes > 0 &&
        e.total_bytes === e.progress_bytes,
    );
    const starts = messages.filter((m) => m.text.startsWith("downloading "));
    const requests = entries.filter((r) => r.ty === "downloadrequest-v1");
    return {
      messages,
      done: done.length === 1 ? done[0] : null,
      start: starts.length === 1 ? starts[0] : undefined,
      requests,
      lines,
    };
  }
  const one = data(first),
    two = data(second);
  const path = one.start?.text.split(" to ")[1];
  if (
    !path?.includes("/.cache/ruyi/distfiles/") ||
    one.start?.text !== two.start?.text
  )
    return;
  const parts = [one, two];
  const reports = parts.flatMap((p, index) =>
    p.messages
      .filter(
        (m) =>
          m.text.startsWith(
            "file " + path + " is corrupt: wrong sha256 checksum:",
          ) && m.text.endsWith("; deleting"),
      )
      .map((m) => ({ ...m, index })),
  );
  // Reject ambiguous ownership. A missing-file traceback is only evidence
  // for the other request if it follows that request's completed transfer.
  if (reports.length !== 1) return;
  const [removal] = reports;
  const checksum = parts[removal.index],
    missing = parts[1 - removal.index];
  const missingLine =
    "FileNotFoundError: [Errno 2] No such file or directory: '" + path + "'";
  const a = one.done,
    b = two.done;
  if (
    !a ||
    !b ||
    checksum.lines.includes(missingLine) ||
    missing.lines.indexOf(missingLine) <= missing.done.line ||
    removal.line <= checksum.done.line ||
    ![a.req_id, b.req_id].every((id) => typeof id === "string" && id.length) ||
    ![a.t, b.t, removal.at, one.start?.at, two.start?.at, a.total_bytes].every(
      Number.isSafeInteger,
    ) ||
    a.req_id === b.req_id ||
    a.total_bytes !== b.total_bytes ||
    !(
      one.start!.at < checksum.done.t &&
      two.start!.at < checksum.done.t &&
      checksum.done.t < removal.at &&
      removal.at < missing.done.t
    )
  )
    return;
  if (source) {
    const file = source.distfiles.find(
      (f) =>
        path === source.root + "/home/.cache/ruyi/distfiles/" + f.name &&
        f.size === a.total_bytes,
    );
    const hashes = /want ([0-9a-f]{64}), got ([0-9a-f]{64}); deleting$/.exec(
      removal.text,
    );
    if (
      !file ||
      !hashes ||
      hashes[1] !== file.checksums?.sha256 ||
      hashes[1] === hashes[2]
    )
      return;
    for (const [i, part] of parts.entries()) {
      const req = part.requests.filter((r) => r.req_id === part.done.req_id);
      const process = source.requests[i];
      if (!process || process.n !== i + 1) return;
      const exit = source.trace.find(
        (t) => t.event === "exit" && t.pid === process.pid,
      );
      if (
        !exit ||
        exit.code === 0 ||
        req.length !== 1 ||
        part.requests.length !== 1 ||
        req[0].dest_path !== path ||
        part.start?.text !== "downloading " + req[0].url + " to " + path ||
        !(part.start.line < req[0].line && req[0].line < part.done.line) ||
        !(part.start.at >= process.at * 1e6 && part.done.t < exit.at * 1e6) ||
        (i === removal.index && removal.at >= exit.at * 1e6)
      )
        return;
    }
  }
  return {
    bytes: a.total_bytes,
    secondDone: b.t,
    deleted: removal.at,
    firstDone: a.t,
    // The archived shape already denotes a checksum error in request two.
    ...(removal.index === 0 && { checksumAttempt: 1 as const }),
  };
}
export function evidenceFiles(dir: string) {
  assert.ok(fs.lstatSync(dir).isDirectory());
  const files: Record<string, string> = {};
  function proof(name: string) {
    assert.match(name, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    const f = join(dir, name);
    const stat = fs.lstatSync(f);
    assert.ok(
      stat.isFile() && stat.size > 0 && stat.size <= 32 * 1024 * 1024,
      name,
    );
    files[name] = hash(f);
    return f;
  }
  const text = (n: string) => fs.readFileSync(proof(n), "utf8");
  function png(name: string) {
    const buf = fs.readFileSync(proof(name));
    assert.ok(buf.length > 1000);
    assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(buf.subarray(12, 16).toString(), "IHDR");
    assert.equal(buf.subarray(-12).toString("hex"), "0000000049454e44ae426082");
  }
  const rows = (n: string) =>
    text(n)
      .trim()
      .split(/\r?\n/)
      .map((s) => JSON.parse(s));
  return { files, proof, text, png, rows };
}
function inspect(dir: string, ctx: any, id: subject) {
  const { files, proof, text, png, rows } = evidenceFiles(dir);
  const r = readJson(proof("report.json")) as any;
  const c = r.cases[0],
    a = c.actual;
  const t = program().find((p) => p.id === id)!;
  assert.equal(r.run, ctx.run);
  assert.equal(r.revision, ctx.commit);
  assert.equal(r.attempt, 1);
  assert.equal(r.trial, 1);
  assert.deepEqual(r.requested, {
    version: r.version,
    backend: "real",
    "ruyi-version": r.ruyi.version,
    case: c.id,
  });
  assert.equal(r.counts[c.status], 1);
  assert.ok(
    Object.entries(r.counts).every(([s, n]) => s === c.status || n === 0),
  );
  assert.equal(
    r.exitCode,
    c.status === "passed" ? 0 : c.status === "failed" ? 1 : 2,
  );
  assert.deepEqual(
    [
      r.mode,
      r.backend,
      r.platform,
      r.arch,
      r.cases.length,
      c.kind,
      c.backend,
      c.id,
    ],
    ["ui", "real", "linux", "x64", 1, "ui", "real", "P3-VERIFY-" + id],
  );
  assert.equal(c.steps, contract[id].actions.join(" → "));
  assert.equal(c.expected, contract[id].checks);
  assert.equal(r.reach.id, id);
  assert.deepEqual(r.reach.ops, t.ops);
  assert.equal(r.reach.hash, sha(t.typescript));
  // Both observer versions in the reviewed corpus. The first predates natural runs.
  const prior =
    "1fb2cbd5584a3238d258f81e3ac71d04ff1c955b2f382bb7a3d3e203ca171738";
  const current = sha(
    fs.readFileSync("src/reach/observe.py", "utf8").replaceAll("\r\n", "\n"),
  );
  assert.ok(
    r.reach.observer === current ||
      (r.reach.observer === prior && !r.reach.unpaused),
  );
  assert.ok(
    r.reach.unpaused === undefined || typeof r.reach.unpaused === "boolean",
  );
  assert.ok(!r.reach.unpaused || id === "S038");
  const old = r.version === "0.1.8";
  assert.ok(old ? id === "S038" : r.version === "0.1.9-beta.1");
  assert.equal(r.sha256, old ? pinned.get("0.1.8") : betaDigest);
  assert.equal(r.ruyi.sha256, id === "S061" ? oldDigest : stableDigest);
  assert.equal(r.ruyi.version, id === "S061" ? "0.54.0" : "0.55.0");
  assert.ok(!r.ruyi.simulated);
  assert.equal(r.ruyi.expected, "sha256:" + r.ruyi.sha256);
  assert.ok(r.ruyi.actual.startsWith("Ruyi " + r.ruyi.version + "\n"));
  const rawLog = text("raw.log");
  const preflight = rows("preflight.jsonl");
  assert.equal(preflight.length, r.preflight.count);
  const common = {
    indexRowsSha256: sha(
      preflight
        .map((p) => JSON.stringify(p))
        .sort()
        .join("\n"),
    ),
    id,
    run: ctx.run,
    commit: ctx.commit,
    url: "https://github.com/" + repository + "/actions/runs/" + ctx.run,
    version: r.version,
    sha256: r.sha256,
    ruyi: r.ruyi.version,
    ruyiDigest: r.ruyi.sha256,
    program: r.reach.hash,
    observer: r.reach.observer,
    vscode: r.vscode,
    extester: r.extester,
    status: c.status,
    files,
  };
  if (c.status !== "not-run") {
    const raw = readJson(proof(c.id + ".json.result")) as any;
    assert.deepEqual(raw.actual, a);
    assert.equal(raw.status, c.status);
    for (const k of ["error", "durationMs", "screenshot"])
      assert.deepEqual(raw[k], c[k]);
  }
  if (c.screenshot || ["passed", "failed"].includes(c.status)) {
    assert.equal(c.screenshot, r.version + "-" + c.id + ".png");
    png(c.screenshot);
  }
  const partial =
    id === "S038" &&
    c.status === "blocked" &&
    a?.unpaused === true &&
    a.starts === 2 &&
    a.firstAlive === true &&
    a.released?.event === "exit" &&
    c.error === "Error: 两次安装都未能完成，需复核 stderr 和下载状态";
  if (!partial && !["passed", "failed"].includes(c.status)) {
    const cause = interruption(r, rawLog, preflight, () =>
      JSON.parse(text(c.id + ".dom.json")),
    );
    return { ...common, cause, summary: cause };
  }
  assert.ok(c.screenshot);
  assert.equal(r.runnerExit, c.status === "passed" ? 0 : 1);
  assert.equal(r.vscode, r.expectedCode);
  assert.match(r.extester, /^\d+\.\d+\.\d+$/);
  assert.equal(r.installed, "ruyisdk.ruyisdk-vscode-extension@" + r.version);
  assert.equal(a.proposal, r.reach.hash);
  const expectedOps = partial
    ? t.ops.slice(0, t.ops.indexOf("observeFinish") + 1)
    : t.ops;
  const clock = timeline(a, expectedOps);
  for (const [i, s] of a.screens.entries()) {
    assert.equal(s.file, id + "-" + (i + 1) + "-" + s.stage + ".png");
    png(s.file);
  }
  const trace = rows("timing.jsonl"),
    calls = rows("calls.jsonl");
  assert.deepEqual(a.trace, trace);
  assert.equal(a.unpaused ?? false, r.reach.unpaused ?? false);
  const starts = processTrace(id, a, trace, calls);
  assert.ok(
    calls.some(
      (l) =>
        l.parent === a.gate.parent &&
        l.binary === a.gate.binary &&
        l.exit === 0 &&
        l.args[0] === "--porcelain" &&
        l.args[1] === "list",
    ),
  );
  const faults = partial ? undefined : judge(id, a);
  if (faults) {
    assert.deepEqual(faults, a.faults);
    assert.equal(c.status, faults.length ? "failed" : "passed");
  }
  const checked = {
    ...common,
    faults,
    cause: partial
      ? "终态未判定"
      : faults?.length
        ? "真实界面断言失败"
        : "真实界面通过",
  };

  if (id === "S061") {
    assert.equal(r.reach.additional.sha256, stableDigest);
    assert.ok(r.reach.additional.version.startsWith("Ruyi 0.55.0\n"));
    assert.equal(a.newHash, stableDigest);
    const log = fs.readdirSync(dir).filter((f) => f.endsWith("RuyiSDK.log"));
    assert.equal(log.length, 1);
    const logText = text(log[0]);
    const counts = checkScans(logText);
    const choices = rows("choices.jsonl");
    snapshots(a, choices, logText, starts, clock);
    const offers = ["initial", "newer", "late", "final"].map((key, i) => {
      const visible = readChoices(choices[i].text, choices[i].labels);
      assert.deepEqual(visible, a[key]);
      return visible.offer;
    });
    return {
      ...checked,
      counts,
      offers,
      additional: a.newHash,
      summary:
        "升级建议依次为 " + offers.map((v) => (v ? "有" : "无")).join(" → "),
    };
  }
  const shared = a.package?.shared ?? false;
  assert.equal(typeof shared, "boolean");
  assert.ok((!shared || id === "S038") && (!a.unpaused || shared));
  const { name, category } = selectedPackage(shared, !!a.unpaused);
  if (a.package) assert.deepEqual(a.package, { name, category, shared });
  const version = selectVersion(preflight, [a.version], shared, !!a.unpaused);
  assert.deepEqual(a.before, { installed: false, downloaded: false });
  const pkg = category + "/" + name + "@" + version;
  packageUI(a, pkg, partial);
  if (id === "S035") {
    const system = text("launches.log");
    const path = a.gate.binary.replace(/\/bin\/ruyi$/, "/trace/ruyi");
    assert.notEqual(path, a.gate.binary);
    cancellation(a, system, path, clock);
    const launches = executions(system, path, version);
    assert.deepEqual(launches, a.launches);
    if (a.direct) {
      assert.equal(a.direct.sha256, stableDigest);
      assert.equal(a.direct.path, path);
      assert.ok(a.cancelAt < a.direct.at && a.direct.at < a.released.at);
    }
    const real = executions(system, a.direct ? path : a.gate.binary, version);
    assert.deepEqual(real, a.realStarts);
    assert.deepEqual(
      a.auditBeforeRetry,
      system
        .split("\n")
        .filter(
          (l) =>
            l.includes('"install"') &&
            Number(l.trim().split(/\s+/)[1]) < a.retryAt,
        ),
    );
    const late = launches.filter((t) => t >= a.released.at && t < a.retryAt);
    assert.equal(a.lateLaunch, late.length);
    assert.equal(a.binaryBeforeRetry, real.filter((t) => t < a.retryAt).length);
    assert.equal(launches.filter((t) => t >= a.retryAt).length, 1);
    assert.equal(real.filter((t) => t >= a.retryAt).length, 1);
    assert.equal(
      a.retry,
      a.afterCancel.installed === false &&
        a.retryState.installed &&
        a.retryTree.installed,
    );
    return {
      ...checked,
      pkg,
      direct: !!a.direct,
      cancelAt: a.cancelAt,
      releaseAt: a.released.at,
      late,
      retryAt: a.retryAt,
      real,
      afterCancel: a.afterCancel,
      notice: a.cancelNotice,
      retry: a.retry,
      summary:
        "取消后调用 " +
        late.length +
        " 次，重试前官方二进制启动 " +
        a.binaryBeforeRetry +
        " 次，重试" +
        (a.retry ? "成功" : "失败"),
    };
  }
  const children = childWindow(a, trace);
  const requests = starts;
  installation(a, trace, requests, pkg, clock);
  assert.equal(requests.length, a.starts);
  assert.deepEqual(
    a.attempts,
    requests.map((t) => t.args),
  );
  if (!partial) {
    assert.equal(a.finalBusy, a.afterRefresh.meta.busy);
    if (a.installEvidence) {
      assert.equal(a.afterRefreshCli.installed, a.afterInstall.installed);
      assert.equal(typeof a.afterRefreshCli.downloaded, "boolean");
    }
    assert.equal(
      a.finish,
      a.afterInstall.installed && a.afterRefresh.installed,
    );
  }
  const exits = requests.map((e, i) => {
    assert.equal(e.n, i + 1);
    assert.deepEqual(e.args, [
      ...(old ? [] : ["--porcelain"]),
      "install",
      category + "/" + name + "(==" + version + ")",
    ]);
    const exit = trace.find((t) => t.event === "exit" && t.pid === e.pid);
    const err = text("install-" + e.n + ".stderr");
    return {
      child: children[i],
      code: exit.code,
      conflict:
        /OSError: \[Errno 39\] Directory not empty:/.test(err) &&
        err.includes("/" + name + "-" + version),
    };
  });
  if (a.installEvidence) {
    const reconstructed = installRecords(a, trace, old, (n) =>
      text("install-" + n + ".stderr"),
    );
    const { errors, ...observed } = a.installEvidence;
    assert.deepEqual(
      { ...observed, errors: [] },
      reconstructed.installEvidence,
    );
    assert.ok(Array.isArray(errors));
    requireInstallEvidence(a);
  }
  // A complete failed refresh and the historical blocked run use exactly
  // the same independent checks of both transfers and the preflight index.
  let collision: ReturnType<typeof cacheConflict>;
  if (exits.length === 2 && exits.every((e) => e.code !== 0) && !old) {
    const release = preflight
      .find((p) => p.name === name && p.category === category)
      .vers.find((v: any) => v.semver === version);
    collision = cacheConflict(
      text("install-1.stderr"),
      text("install-2.stderr"),
      {
        distfiles: release.pm.distfiles,
        root: a.gate.binary.slice(0, -"/bin/ruyi".length),
        requests,
        trace,
      },
    );
  }
  const detail =
    collision?.checksumAttempt === 1
      ? "。先发进程报告校验失败并提示删除，后发进程报告同一缓存文件缺失"
      : collision
        ? "。同一缓存文件校验失败后删除，随后报缺失"
        : "";
  if (partial) {
    assert.ok(
      exits.every((e) => e.code !== 0) &&
        a.afterInstall.installed === false &&
        typeof a.afterInstall.downloaded === "boolean" &&
        !a.afterRefresh &&
        !a.faults,
    );
    return {
      ...checked,
      pkg,
      exits,
      busy: a.busy,
      repeat: a.repeatAvailable,
      unpaused: true,
      collision,
      summary: "自然并发双进程均失败，终态未判定" + detail,
    };
  }
  return {
    ...checked,
    pkg,
    busy: a.busy,
    repeat: a.repeatAvailable,
    unpaused: !!a.unpaused,
    exits,
    ...(collision && { collision }),
    installed: a.finish,
    summary:
      (a.unpaused ? "自然运行" : "暂停首次进程") +
      "，启动 " +
      children.length +
      " 个进程，退出码按发起顺序为 " +
      exits.map((e) => e.code).join("、") +
      (exits.some((e) => e.conflict) ? "，发生同目录写入冲突" : "") +
      detail,
  };
}
// Only consume rows checked against screenshots, process records and restored contracts above.
// No finding is evidence of a pass by itself.
export function duplicatePairs(
  rows: Record<string, any>[],
): { beta: string; control: string }[] {
  return rows
    .filter(
      (r) =>
        r.id === "S038" &&
        r.version === "0.1.9-beta.1" &&
        (r.status === "failed" || (r.status === "blocked" && r.collision)) &&
        r.busy === false &&
        r.repeat === true &&
        r.exits?.length === 2,
    )
    .flatMap((b) => {
      const matches = rows.filter(
        (o) =>
          o.id === b.id &&
          o.run !== b.run &&
          o.version === "0.1.8" &&
          o.status === "passed" &&
          o.busy === true &&
          o.repeat === false &&
          o.exits?.length === 1 &&
          o.exits[0].code === 0 &&
          [
            "pkg",
            "program",
            "observer",
            "vscode",
            "extester",
            "ruyiDigest",
            "unpaused",
            "indexRowsSha256",
          ].every((k) => o[k] != null && o[k] === b[k]),
      );
      // Never let an older equivalent run hide the control dispatched alongside this sample.
      const older =
        matches.find((o) => b.commit && o.commit === b.commit) ?? matches[0];
      return older ? [{ beta: b.run, control: older.run }] : [];
    });
}

export function findings(rows: Record<string, any>[]) {
  const confirmed: { id: subject; summary: string; runs: string[] }[] = [];
  const beta = (id: subject) =>
    rows.filter(
      (r) =>
        r.id === id && r.version === "0.1.9-beta.1" && r.status === "failed",
    );
  const direct = beta("S035").filter(
    (r) =>
      r.direct &&
      r.late.some(
        (t: number) => r.real.includes(t) && r.releaseAt <= t && t < r.retryAt,
      ),
  );
  if (direct.length)
    confirmed.push({
      id: "S035",
      summary: "取消后仍启动官方安装进程，已在延迟版本响应的真实插件路径复现。",
      runs: direct.map((r) => r.run),
    });
  const pairs = duplicatePairs(rows).flatMap(({ beta, control }) => [
    beta,
    control,
  ]);
  if (pairs.length)
    confirmed.push({
      id: "S038",
      summary:
        "同包同版本的旧版对照只启动一次，测试版允许重复安装，确认插件回归。",
      runs: [...new Set<string>(pairs)],
    });
  const ordinary = new Set<string>(
    beta("S061")
      .filter((r) => JSON.stringify(r.offers) === "[true,false,true,false]")
      .map((r) => r.run),
  );
  if (ordinary.size >= 2)
    confirmed.push({
      id: "S061",
      summary:
        "普通检查乱序时已满足的升级建议重新出现。仅验证本机安装集合变化。",
      runs: [...ordinary],
    });
  return confirmed;
}
export async function verifyBatches(
  requested: string,
  offline: boolean,
  out = join("reports", "p3-reach"),
  validateSelection?: (rows: ReturnType<typeof inspect>[]) => void,
) {
  const rows: ReturnType<typeof inspect>[] = [];
  // Recompute the judgment from raw evidence. Only the file digests and
  // identities, never the verdicts, are taken from the reviewed archive.
  const archived = ["verified.json", "probe.json"].flatMap(
    (file) =>
      (
        readJson(join("docs", "p3-6", "reach", file)) as {
          rows: {
            run: string;
            id: string;
            commit: string;
            files: Record<string, string>;
          }[];
        }
      ).rows,
  );
  for (const { run, cases } of batches(requested)) {
    const folder = join("reports", "p3-actions", run);
    for (const dir of ["reports", join("reports", "p3-actions"), folder])
      if (offline || fs.existsSync(dir))
        assert.ok(fs.lstatSync(dir).isDirectory(), "批次目录无效");
    const meta = join(folder, "context.json");
    if (offline || fs.existsSync(meta))
      assert.ok(fs.lstatSync(meta).isFile(), "批次上下文无效");
    const { ctx, fetch } = await fetchRun(run, "p3-replay", offline);
    for (const id of cases) {
      const name = "p3-verify-" + id;
      await fetch(name);
      const base = join(folder, name);
      assert.ok(fs.lstatSync(base).isDirectory(), "附件目录无效");
      const dirs = fs.readdirSync(base).filter((d) => /^p1-ui-[\w-]+$/.test(d));
      assert.equal(dirs.length, 1);
      console.log("复核", run, id);
      try {
        const row = inspect(join(base, dirs[0]), ctx, id);
        const prior = archived.find((r) => r.run === run && r.id === id);
        if (prior) {
          assert.equal(prior.commit, ctx.commit);
          for (const [file, digest] of Object.entries(prior.files))
            assert.equal(row.files[file], digest, "归档哈希不符");
        }
        rows.push(row);
      } catch (e) {
        // Assertion diffs may contain complete DOM, command lines or logs.
        const source =
          e instanceof Error &&
          e.stack
            ?.split("\n")
            .find((s) =>
              /^\s+at .*[/\\]reach[/\\](?:report|evidence|judge)\.js:\d+/.test(
                s,
              ),
            );
        const line =
          source && source.match(/(?:report|evidence|judge)\.js:\d+/)?.[0];
        throw Error(
          "复验证据不完整或不一致 " + run + " " + id + (line ? " " + line : ""),
        );
      }
    }
  }
  validateSelection?.(rows);
  fs.mkdirSync(out, { recursive: true });
  const counts = Object.fromEntries(
    [
      "passed",
      "failed",
      "blocked",
      "not-run",
      "script",
      "environment",
      "known-limit",
      "skipped",
    ].map((key) => [key, rows.filter((r) => r.status === key).length]),
  );
  assert.equal(
    Object.values(counts).reduce((x, y) => x + y, 0),
    rows.length,
  );
  const conclusions = findings(rows);
  const report = { batches: requested, counts, conclusions, rows };
  save(join(out, "verified.json"), report);
  fs.writeFileSync(
    join(out, "verified.md"),
    [
      "# " + [...new Set(rows.map((r) => r.id))].join("、") + " 真实界面复验",
      "",
      "按运行次数统计，包含未判定记录和旧版对照。初次失败独立保留。",
      "",
      "共 " +
        rows.length +
        " 条，" +
        counts.passed +
        " 通过，" +
        counts.failed +
        " 断言失败，" +
        counts.blocked +
        " 阻塞，" +
        counts["not-run"] +
        " 未执行，其他 " +
        (counts.script +
          counts.environment +
          counts["known-limit"] +
          counts.skipped) +
        "。",
      "",
      ...conclusions.map((f) => "- **" + f.id + "** " + f.summary),
      "",
      "|用例|Actions|插件|原始状态|复核|",
      "|---|---|---|---|---|",
      ...rows.map(
        (r) =>
          "|" +
          [
            r.id,
            "[" + r.run + "](" + r.url + ")",
            r.version,
            r.status,
            r.summary,
          ].join("|") +
          "|",
      ),
      "",
    ].join("\n"),
  );
  return report;
}
async function main() {
  const [requested, mode, ...rest] = process.argv.slice(2);
  assert.ok(
    requested && (!mode || mode === "--offline") && !rest.length,
    "提供 批次号:场景，多个用逗号分隔，可追加 --offline",
  );
  const { counts, rows } = await verifyBatches(requested, mode === "--offline");
  console.log(counts);
  // Evidence collection success is distinct from business acceptance.
  if (rows.some((r) => r.status !== "passed")) process.exitCode = 1;
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      String(e).slice(0, 500),
      e.stack?.split("\n").find((s: string) => s.includes("report.js:")),
    );
    process.exitCode = 2;
  });
