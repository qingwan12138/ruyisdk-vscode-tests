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
  assert.ok(children.every((n) => Number.isInteger(n) && n > 0));
  assert.equal(new Set(children).size, a.starts);
  assert.equal(new Set(rows.map((t) => t.pid)).size, a.starts);
  for (const t of rows)
    assert.equal(
      trace.filter((e) => e.event === "exit" && e.pid === t.pid && e.at > t.at)
        .length,
      1,
    );
  return children;
}
// A partially observed run stays blocked, even if the raw records prove that
// an independent failure already occurred before the final refresh.
export function cacheConflict(first: string, second: string) {
  function data(log: string) {
    const entries = log
      .split(/\r?\n/)
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l));
    const messages = entries
      .filter((e) => e.ty === "log-v1")
      .map((e) => ({ at: e.t, text: e.msg.replaceAll("\n", "") as string }));
    const done = entries.filter(
      (e) =>
        e.ty === "downloadprogress-v1" &&
        e.done === true &&
        e.error === null &&
        e.total_bytes > 0 &&
        e.total_bytes === e.progress_bytes,
    );
    const start = messages.find((m) => m.text.startsWith("downloading "));
    return { messages, done: done.length === 1 ? done[0] : null, start };
  }
  const one = data(first),
    two = data(second);
  const path = one.start?.text.split(" to ")[1];
  if (
    !path?.includes("/.cache/ruyi/distfiles/") ||
    one.start?.text !== two.start?.text ||
    !first.includes(
      "FileNotFoundError: [Errno 2] No such file or directory: '" + path + "'",
    )
  )
    return;
  const removal = two.messages.find(
    (m) =>
      m.text.startsWith(
        "file " + path + " is corrupt: wrong sha256 checksum:",
      ) && m.text.endsWith("; deleting"),
  );
  const a = one.done,
    b = two.done;
  if (
    !a ||
    !b ||
    !removal ||
    a.req_id === b.req_id ||
    a.total_bytes !== b.total_bytes ||
    !(
      one.start!.at < b.t &&
      two.start!.at < b.t &&
      b.t < removal.at &&
      removal.at < a.t
    )
  )
    return;
  return {
    bytes: a.total_bytes,
    secondDone: b.t,
    deleted: removal.at,
    firstDone: a.t,
  };
}
function inspect(dir: string, ctx: any, id: subject) {
  const files: Record<string, string> = {};
  function proof(name: string) {
    assert.match(name, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    const f = join(dir, name);
    assert.ok(fs.lstatSync(f).isFile() && fs.statSync(f).size > 0, name);
    files[name] = hash(f);
    return f;
  }
  const text = (n: string) => fs.readFileSync(proof(n), "utf8");
  const rows = (n: string) =>
    text(n)
      .trim()
      .split(/\r?\n/)
      .map((s) => JSON.parse(s));
  const r = readJson(proof("report.json")) as any;
  const c = r.cases[0],
    a = c.actual;
  const t = program().find((p) => p.id === id)!;
  assert.equal(r.run, ctx.run);
  assert.equal(r.revision, ctx.commit);
  assert.equal(r.attempt, 1);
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
  const old = r.version === "0.1.8";
  assert.ok(old ? id === "S038" : r.version === "0.1.9-beta.1");
  assert.equal(r.sha256, old ? pinned.get("0.1.8") : betaDigest);
  assert.equal(r.ruyi.sha256, id === "S061" ? oldDigest : stableDigest);
  assert.equal(r.ruyi.version, id === "S061" ? "0.54.0" : "0.55.0");
  assert.ok(r.ruyi.actual.startsWith("Ruyi " + r.ruyi.version + "\n"));
  proof("raw.log");
  const preflight = rows("preflight.jsonl");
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
  if (c.screenshot) {
    assert.equal(c.screenshot, r.version + "-" + c.id + ".png");
    proof(c.screenshot);
  }
  if (c.status !== "not-run") {
    const raw = readJson(proof(c.id + ".json.result")) as any;
    assert.deepEqual(raw.actual, a);
    assert.equal(raw.status, c.status);
  }
  const partial =
    id === "S038" &&
    c.status === "blocked" &&
    a?.unpaused === true &&
    a.starts === 2 &&
    a.firstAlive === true &&
    a.released?.event === "exit" &&
    String(c.error).includes("两次安装都未能完成");
  if (!partial && !["passed", "failed"].includes(c.status)) {
    const msg = String(c.error || r.error || "");
    const cause =
      c.status === "environment"
        ? "环境异常"
        : c.status === "script"
          ? "脚本错误"
          : /索引中缺少 wlink|toolchain mux is not configured|最新稳定版不再是该实验的目标/.test(
                msg,
              ) && ["ea9f23eac", "c1a037b51"].includes(ctx.commit.slice(0, 9))
            ? "脚本错误"
            : old && /缺少 wlink 所在分类/.test(msg)
              ? "旧版缺少对照入口"
              : "证据不足";
    return { ...common, cause, summary: cause };
  }
  assert.equal(r.installed, "ruyisdk.ruyisdk-vscode-extension@" + r.version);
  assert.equal(a.proposal, r.reach.hash);
  const expectedOps = partial
    ? t.ops.slice(0, t.ops.indexOf("observeFinish") + 1)
    : t.ops;
  assert.deepEqual(
    a.actions.map((x: any) => x.op),
    expectedOps,
  );
  assert.equal(
    a.screens.length,
    expectedOps.filter((n) => n === "capture").length,
  );
  for (const [i, s] of a.screens.entries()) {
    assert.equal(s.file, id + "-" + (i + 1) + "-" + s.stage + ".png");
    const buf = fs.readFileSync(proof(s.file));
    assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  }
  const trace = rows("timing.jsonl"),
    calls = rows("calls.jsonl");
  assert.deepEqual(a.trace, trace);
  assert.ok(!trace.some((e) => e.event === "expired"));
  assert.deepEqual(
    trace.find((e) => e.event === (a.unpaused ? "active" : "held")),
    a.gate,
  );
  assert.deepEqual(
    trace.find(
      (e) =>
        e.pid === a.gate.pid && e.event === (a.unpaused ? "exit" : "released"),
    ),
    a.released,
  );
  assert.ok(a.gate.parent.endsWith("/code"));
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
    assert.equal(a.newHash, stableDigest);
    assert.ok(
      a.gate.n === 3 &&
        a.gate.at < a.availableAt &&
        a.availableAt < a.secondAt &&
        a.released.at < a.lateAt,
    );
    const log = fs.readdirSync(dir).filter((f) => f.endsWith("RuyiSDK.log"));
    assert.equal(log.length, 1);
    const counts = checkScans(text(log[0]));
    const choices = rows("choices.jsonl");
    assert.equal(choices.length, 4);
    assert.ok(
      choices[0].at < a.gate.at &&
        choices[1].at >= a.availableAt &&
        choices[1].at < a.released.at &&
        choices[2].at > a.released.at &&
        choices[2].at < choices[3].at,
    );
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
  const { name, category } = selectedPackage(shared, !!a.unpaused);
  if (a.package) assert.deepEqual(a.package, { name, category, shared });
  const version = selectVersion(preflight, [a.version], shared, !!a.unpaused);
  assert.deepEqual(a.before, { installed: false, downloaded: false });
  const pkg = category + "/" + name + "@" + version;
  if (id === "S035") {
    const system = text("launches.log");
    const path = a.gate.binary.replace(/\/bin\/ruyi$/, "/trace/ruyi");
    assert.notEqual(path, a.gate.binary);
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
  const requests = trace.filter((t) => t.event === "requested");
  assert.equal(requests.length, a.starts);
  assert.deepEqual(
    a.attempts,
    requests.map((t) => t.args),
  );
  assert.equal(a.firstStillHeld ?? a.firstAlive, true);
  assert.equal(
    a.busy,
    /codicon-loading|codicon-modifier-spin|aria-busy="true"|installing/i.test(
      a.during.html,
    ),
  );
  if (!partial)
    assert.equal(
      a.finish,
      a.afterInstall.installed && a.afterRefresh.installed,
    );
  assert.equal(!!a.unpaused, !!r.reach.unpaused);
  if (a.unpaused)
    assert.ok(!trace.some((t) => ["held", "released"].includes(t.event)));
  const exits = requests.map((e, i) => {
    assert.equal(e.parent, a.gate.parent);
    assert.equal(e.binary, a.gate.binary);
    assert.equal(e.n, i + 1);
    assert.deepEqual(e.args, [
      ...(old ? [] : ["--porcelain"]),
      "install",
      category + "/" + name + "(==" + version + ")",
    ]);
    const exit = trace.find((t) => t.event === "exit" && t.pid === e.pid);
    assert.ok(
      exit &&
        calls.some(
          (l) =>
            l.pid === e.pid && l.exit === exit.code && l.binary === e.binary,
        ),
    );
    const err = text("install-" + e.n + ".stderr");
    return {
      child: children[i],
      code: exit.code,
      conflict:
        /OSError: \[Errno 39\] Directory not empty:/.test(err) &&
        err.includes("/" + name + "-" + version),
    };
  });
  if (partial) {
    assert.ok(
      a.gate.at < a.concurrentAt[0] &&
        a.concurrentAt[0] < a.aliveAt &&
        a.aliveAt < a.released.at,
    );
    assert.deepEqual(
      a.concurrentAt,
      trace.filter((e) => e.event === "concurrent-exec").map((e) => e.at),
    );
    assert.ok(
      exits.every((e) => e.code !== 0) && a.afterInstall.installed === false,
    );
    const collision = cacheConflict(
      text("install-1.stderr"),
      text("install-2.stderr"),
    );
    return {
      ...checked,
      pkg,
      exits,
      busy: a.busy,
      repeat: a.repeatAvailable,
      unpaused: true,
      collision,
      summary:
        "自然并发双进程均失败，终态未判定" +
        (collision ? "。同一缓存文件校验失败后删除，随后报缺失" : ""),
    };
  }
  return {
    ...checked,
    pkg,
    busy: a.busy,
    repeat: a.repeatAvailable,
    unpaused: !!a.unpaused,
    exits,
    installed: a.finish,
    summary:
      (a.unpaused ? "自然运行" : "暂停首次进程") +
      "，启动 " +
      children.length +
      " 个进程，退出码按发起顺序为 " +
      exits.map((e) => e.code).join("、") +
      (exits.some((e) => e.conflict) ? "，发生同目录写入冲突" : ""),
  };
}
// Only consume rows checked against screenshots, process records and restored contracts above.
// No finding is evidence of a pass by itself.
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
  const pairs = rows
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
      const older = rows.find(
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
      return older ? [b.run, older.run] : [];
    });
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
async function main() {
  const [requested, mode, ...rest] = process.argv.slice(2);
  assert.ok(
    requested && (!mode || mode === "--offline") && !rest.length,
    "提供 批次号:场景，多个用逗号分隔，可追加 --offline",
  );
  const rows: ReturnType<typeof inspect>[] = [];
  for (const { run, cases } of batches(requested)) {
    const { ctx, fetch } = await fetchRun(
      run,
      "p3-replay",
      mode === "--offline",
    );
    for (const id of cases) {
      const name = "p3-verify-" + id;
      await fetch(name);
      const base = join("reports", "p3-actions", run, name);
      const dirs = fs.readdirSync(base).filter((d) => /^p1-ui-[\w-]+$/.test(d));
      assert.equal(dirs.length, 1);
      console.log("复核", run, id);
      rows.push(inspect(join(base, dirs[0]), ctx, id));
    }
  }
  const out = join("reports", "p3-reach");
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
  save(join(out, "verified.json"), {
    batches: requested,
    counts,
    conclusions,
    rows,
  });
  fs.writeFileSync(
    join(out, "verified.md"),
    [
      "# S035、S038、S061 真实界面复验",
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
