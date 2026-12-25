import fs from "node:fs";
import assert from "node:assert/strict";
import { join, dirname, basename } from "node:path";
import { select } from "./catalog";
import { limited } from "./limits";
import { Plan, Probe, probe, output, summary } from "./discover";

export function hasWlink(file: string, folder = root) {
  const path = join(folder, dirname(file), "preflight.jsonl");
  if (!fs.existsSync(path)) return false;
  return fs
    .readFileSync(path, "utf8")
    .split(/\r?\n/)
    .some((line) => {
      if (!line.includes("wlink")) return false;
      try {
        const row = JSON.parse(line);
        return (
          row.ty === "pkglistoutput-v1" &&
          row.category === "board-util" &&
          row.name === "wlink" &&
          Array.isArray(row.vers) &&
          row.vers.some((v: any) => v.semver)
        );
      } catch {
        return false;
      }
    });
}
export function classify(c: any, raw = "", cliHasWlink = false) {
  const msg = c.error ?? "";
  if (c.status === "passed") return "通过";
  if (limited(c.id, c.status, msg, c.actual?.upstream ?? ""))
    return "GitHub 限流";
  if (c.status === "failed") {
    if (c.id === "VENV-05" && msg.includes("#295 ")) return "已知特征 #295";
    const issue = c.id?.match(/-(30[789]|31[0-3])$/)?.[1];
    if (issue && msg.includes("#" + issue + " ")) return "已知特征 #" + issue;
    if (
      (c.id === "SDK-DOWNLOAD" ||
        (c.id === "SDK-07" &&
          c.actual?.protocol === "curl" &&
          c.actual?.totals?.every((x: string) => x === "1.9 MiB"))) &&
      c.actual?.totals?.length &&
      c.actual?.expectedTotal &&
      !c.actual.totals.includes(c.actual.expectedTotal)
    )
      return "下载总量与悬浮提示不一致";
    if (c.id === "SDK-DOWNLOAD" && msg.includes("无可见下载进度"))
      return "已知特征 #304";
    if (
      ["PKG-271", "PKG-272"].includes(c.id) &&
      c.signature === "#" + c.id.slice(4)
    )
      return "历史特征 " + c.signature;
    const a = c.actual;
    if (
      [
        a?.search,
        a?.offline?.search,
        a?.official?.search,
        a?.mirror?.search,
      ].some(
        (v) =>
          v?.message === "Searching 'wlink': No results found." &&
          v?.rows?.length === 0,
      )
    )
      return cliHasWlink &&
        a.before?.rows?.length &&
        !a.before.rows.includes("board-util")
        ? "历史特征 #272（CLI 存在、侧栏缺分类、搜索为空）"
        : "wlink 搜索为空，原因待查";
    if (a?.notices?.some((v: string) => /^Ruyi version Ruyi /.test(v)))
      return "版本提示重复 Ruyi";
    return "业务断言失败";
  }
  if (c.status === "blocked") return "前置条件阻塞";
  const evidence = msg + " " + raw.slice(-2400);
  if (
    /curl: \((6|7|18|28|35|52|56)\)|ECONNRESET|ETIMEDOUT|EAI_AGAIN/.test(
      evidence,
    )
  )
    return "网络异常";
  if (
    /SessionNotCreated|DevToolsActivePort|Failed to launch|Chrome failed to start/i.test(
      evidence,
    )
  )
    return "启动异常";
  if (
    /NoSuchElement|ElementNotInteractable|stale element|TimeoutError|未定位到/.test(
      evidence,
    )
  )
    return "UI 定位异常";
  return (
    (
      {
        script: "脚本异常",
        environment: "环境异常",
        "not-run": "未执行",
        skipped: "跳过",
      } as Record<string, string>
    )[c.status] ?? "待分析"
  );
}
export type Finding = {
  task: Probe;
  status: string;
  reason: string;
  file: string;
  retry?: string;
  affectedBy?: string;
};
// Only merge explicit, shared signatures in the same environment.
function signature(f: Finding) {
  const issue = f.reason.match(
    /^(?:历史特征|已知特征) (#271|#272|#295|#304|#30[789]|#31[0-3])(?:（|$)/,
  )?.[1];
  return issue ?? (f.reason === "版本提示重复 Ruyi" ? f.reason : undefined);
}
export function scheduleRetries(rows: Finding[]) {
  const work: Probe[] = [];
  const representatives = new Map<string, Finding>();
  for (const f of rows) {
    delete f.retry;
    delete f.affectedBy;
    if (
      f.status !== "failed" &&
      !["启动异常", "网络异常", "UI 定位异常"].includes(f.reason)
    )
      continue;
    const { task: t } = f;
    const shared = f.status === "failed" ? signature(f) : undefined;
    const key = JSON.stringify([
      t.ext,
      t.cli,
      t.backend,
      shared ?? (f.status === "not-run" ? f.file : [t.mode, t.id]),
    ]);
    const other = representatives.get(key);
    if (other) {
      f.affectedBy = other.task.id;
      continue;
    }
    representatives.set(key, f);
    f.retry = "retry-" + work.length;
    work.push({ ...t, name: f.retry });
  }
  return work;
}
export function describe(rows: Finding[]) {
  const known = new Set<string>(),
    candidates = new Set<string>(),
    environment: string[] = [],
    clear: string[] = [];
  const tracking: Record<string, string> = {
    "PKG-271": "#271",
    "PKG-272": "#272",
    "SDK-DOWNLOAD": "#304",
    "BUILD-307": "#307",
    "SDK-308": "#308",
    "VENV-309": "#309",
    "PKG-310": "#310",
    "SDK-311": "#311",
    "PKG-312": "#312",
    "PKG-313": "#313",
  };
  for (const f of rows) {
    if (f.status === "passed") continue;
    if (f.status !== "failed") {
      environment.push(f.task.id + " " + f.reason);
      continue;
    }
    const sig = signature(f);
    if (sig?.startsWith("#")) known.add(sig);
    else candidates.add(sig ?? f.task.id + " " + f.reason);
  }
  for (const [id, number] of Object.entries(tracking)) {
    const cases = rows.filter(
      (r) => r.task.id === id && r.task.backend === "real",
    );
    if (
      cases.length &&
      cases.every((r) => r.status === "passed") &&
      !known.has(number)
    )
      clear.push(number);
  }
  const affected = rows.filter((f) => f.affectedBy).length;
  const lines = [
    "已知问题特征 " +
      known.size +
      " 组 · 待核实 " +
      candidates.size +
      " 组 · 关联失败 " +
      affected +
      " 项 · 非业务异常 " +
      environment.length +
      " 项",
    "已知特征 " +
      ([...known].join("、") || "无") +
      "；真实检查通过且未复现 " +
      (clear.join("、") || "无") +
      "。未复现仅针对本次测试组合。",
    "待核实 " +
      ([...candidates].join("、") || "无") +
      "。首次观察到的断言不等于新缺陷。",
  ];
  return {
    known: [...known],
    candidates: [...candidates],
    environment,
    clear,
    affected,
    lines,
  };
}
const read = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const write = (f: string, o: unknown) =>
  fs.writeFileSync(f, JSON.stringify(o, null, 2) + "\n");
const root = "collected";
import { monitor } from "./monitor";
function reports() {
  return fs
    .readdirSync(root, { recursive: true })
    .map(String)
    .filter((f) => !f.startsWith("platform-") && basename(f) === "report.json")
    .map((file) => {
      const r = read(join(root, file));
      assert.ok(
        r.run === process.env.GITHUB_RUN_ID &&
          r.revision === process.env.GITHUB_SHA,
        "报告批次不一致",
      );
      return { file, job: file.split(/[\\/]/)[0], r };
    });
}
function matches(r: any, t: Probe) {
  return (
    r.mode === t.mode &&
    r.backend === t.backend &&
    (r.requested.commit ?? r.requested.version) === t.ext &&
    (t.backend === "fixture" || r.requested["ruyi-version"] === t.cli)
  );
}
export function expectedTasks(p: Plan) {
  const expected = [...p.work];
  if (p.full)
    for (const t of p.expanded
      ? (p.releases ?? [])
      : [{ version: p.e.stable, cli: p.r.stable }]) {
      const prefix = p.expanded
        ? "results-" + t.version + "_" + t.cli + "-"
        : "results-";
      for (const [backend, modes] of [
        ["fixture", ["host", "ui", "setup"]],
        ["real", ["host", "ui", "cli", "offline", "recovery", "channels"]],
      ] as const)
        for (const mode of modes)
          expected.push(probe(t.version, t.cli, mode, backend, "", prefix));
    }
  return expected;
}
export function expectedCases(t: Probe) {
  return select(t.mode, {
    backend: t.backend,
    ...(t.id ? { case: t.id } : {}),
  });
}
function scan(p: Plan) {
  const retries: Probe[] = [],
    findings: Finding[] = [],
    errors: string[] = [];
  const expected = expectedTasks(p);
  const incomplete = new Set<string>();
  const primary = p.e.stable + "/" + p.r.stable;
  const keyFor = (t: Probe) =>
    p.keys.find(
      (k) => k === t.ext + "/" + t.cli || k.endsWith("/" + t.ext + "/" + t.cli),
    ) ?? primary;
  const sources = reports();
  for (const t of expected) {
    const group = sources.filter(
      ({ r, job }) =>
        matches(r, t) &&
        (t.name.startsWith("results-")
          ? job.startsWith(t.name) &&
            !["release", "control", "upgrade", "curl"].includes(
              job.slice(t.name.length),
            )
          : job === t.name),
    );
    for (const c of expectedCases(t)) {
      const hits = group.flatMap((x) =>
        x.r.cases
          .filter((v: any) => v.id === c.id)
          .map((item: any) => ({ ...x, item })),
      );
      if (hits.length !== 1) {
        incomplete.add(keyFor(t));
        errors.push([t.name, t.mode, c.id, "报告数", hits.length].join(" "));
        continue;
      }
      const { r, item, file } = hits[0],
        log = join(root, dirname(file), "raw.log");
      if (r.cleanupError || r.failureKind)
        errors.push(file + " " + (r.failureKind ?? "cleanup"));
      if (
        r.failureKind ||
        r.cleanupError ||
        !["passed", "failed"].includes(item.status)
      )
        incomplete.add(keyFor(t));
      const reason = classify(
        item,
        item.status !== "passed" && fs.existsSync(log)
          ? fs.readFileSync(log, "utf8")
          : "",
        item.status === "failed" && t.backend === "real" && hasWlink(file),
      );
      const task = { ...t, id: c.id };
      const row: Finding = {
        task,
        status: item.status,
        reason,
        file,
      };
      findings.push(row);
    }
  }
  retries.push(...scheduleRetries(findings));
  const problems = findings.filter((f) => f.status !== "passed");
  write("analysis.json", {
    findings,
    errors: [...new Set(errors)],
    retries,
    incomplete: [...incomplete],
  });
  output("retries", retries);
  summary(
    [
      "### 首轮分析",
      "检查 " +
        findings.length +
        " 项，异常 " +
        problems.length +
        " 项，独立复验 " +
        retries.length +
        " 项",
      ...errors,
      ...problems.map((f) => f.task.id + " · " + f.reason + " · " + f.file),
    ].join("\n\n"),
  );
}
function finish(p: Plan) {
  const {
    findings,
    errors,
    retries,
    incomplete = [],
  }: {
    findings: Finding[];
    errors: string[];
    retries: Probe[];
    incomplete?: string[];
  } = read("collected/p2-analysis/analysis.json");
  const rows = reports();
  const checks = retries.map((t) => {
    const hits = rows.filter((a) => a.job === t.name && matches(a.r, t));
    const r = hits[0]?.r,
      c = r?.cases[0];
    if (
      hits.length !== 1 ||
      r.cases.length !== 1 ||
      c.id !== t.id ||
      r.failureKind ||
      r.cleanupError ||
      !["passed", "failed"].includes(c.status)
    )
      errors.push(t.name + " 复验不完整");
    return {
      ...t,
      status: c?.status ?? "not-run",
      reason: c
        ? classify(c, "", t.backend === "real" && hasWlink(hits[0].file))
        : "缺报告",
      file: hits[0]?.file,
    };
  });
  const issues = findings
    .filter((f) => f.status !== "passed")
    .map((f) => {
      const repeat = checks.find((t) => t.name === f.retry);
      const verdict = f.affectedBy
        ? "关联失败，未单独复验"
        : !repeat
          ? "需人工分析"
          : repeat.status === "not-run"
            ? "复验证据缺失"
            : repeat.status === "passed"
              ? "未复现，保留首轮失败"
              : repeat.status === "failed" && repeat.reason === f.reason
                ? "同类断言再次失败"
                : "复验结果不一致";
      return { ...f, verdict, repeat };
    });
  const releases = monitor(root, p);
  for (const t of releases) {
    if (!t.complete) errors.push(t.version + " 版本差异或平台证据不完整");
    const cases = t.platforms.flatMap((x) => x.cases);
    summary(
      t.version +
        " · 跨平台基础回归 " +
        cases.filter((c) => c.status === "passed").length +
        "/" +
        cases.length +
        " · " +
        (t.change?.complete ? "变更已采集" : "变更不完整"),
    );
  }
  const complete =
    errors.length === 0 &&
    findings.every((f) => ["passed", "failed"].includes(f.status));
  const ledger = { ...p.seen };
  // A comparison never changes the result of a completed primary run.
  const recorded = p.keys.filter(
    (key) =>
      !releases.some((t) => t.key === key && !t.complete) &&
      !incomplete.includes(key) &&
      findings.some((f) => key.endsWith(f.task.ext + "/" + f.task.cli)) &&
      !issues.some(
        (f) =>
          key.endsWith(f.task.ext + "/" + f.task.cli) &&
          f.retry &&
          (!f.repeat || !["passed", "failed"].includes(f.repeat.status)),
      ),
  );
  for (const key of recorded) ledger[key] = process.env.GITHUB_RUN_ID!;
  if (p.mode === "auto" || p.mode === "force") write("ledger.json", ledger);
  const overview = describe(findings);
  write("verdict.json", {
    overview,
    run: process.env.GITHUB_RUN_ID,
    complete,
    errors,
    issues,
    checks,
    first: findings.length,
    recorded,
    releases,
  });
  summary(
    [
      "### 复验结论",
      "首轮 " +
        findings.length +
        " 项，记录组合 " +
        recorded.length +
        " 个。记录表示已执行，不代表通过。",
      ...errors,
      ...overview.lines,
      ...issues.map((f) =>
        [
          f.task.backend,
          f.task.id,
          f.reason,
          f.verdict,
          f.affectedBy ? "代表用例 " + f.affectedBy : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    ].join("\n\n"),
  );
  if (
    releases.some((t) =>
      t.platforms.some((x) => x.cases.some((c) => c.status !== "passed")),
    ) ||
    !complete ||
    issues.length ||
    checks.some((c) => c.status !== "passed")
  )
    process.exitCode = 1;
}
if (require.main === module) {
  const p: Plan = read("collected/p2-plan/plan.json");
  if (process.argv[2] === "finish") finish(p);
  else scan(p);
}
