import fs from "node:fs";
import assert from "node:assert/strict";
import { join, dirname, basename } from "node:path";
import { select } from "./catalog";
import { limited } from "./limits";
import { Plan, Probe, probe, output, summary } from "./discover";

export function hasWlink(file: string) {
  const path = join(root, dirname(file), "preflight.jsonl");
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
    if (
      c.id === "SDK-DOWNLOAD" &&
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
type Finding = {
  task: Probe;
  status: string;
  reason: string;
  file: string;
  retry?: string;
  controls: string[];
};
const read = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const write = (f: string, o: unknown) =>
  fs.writeFileSync(f, JSON.stringify(o, null, 2) + "\n");
const root = "collected";
function reports() {
  return fs
    .readdirSync(root, { recursive: true })
    .map(String)
    .filter((f) => basename(f) === "report.json")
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
function scan(p: Plan) {
  const retries: Probe[] = [],
    findings: Finding[] = [],
    errors: string[] = [];
  const expected = [...p.work];
  const incomplete = new Set<string>();
  const primary = p.e.stable + "/" + p.r.stable;
  const keyFor = (t: Probe) =>
    p.keys.find(
      (k) => k === t.ext + "/" + t.cli || k.endsWith("/" + t.ext + "/" + t.cli),
    ) ?? primary;
  const sources = reports();
  if (p.full) {
    for (const [backend, modes] of [
      ["fixture", ["host", "ui", "setup"]],
      ["real", ["host", "ui", "cli", "offline", "recovery", "channels"]],
    ] as const)
      for (const mode of modes)
        expected.push(
          probe(p.e.stable, p.r.stable, mode, backend, "", "results-"),
        );
    for (const [job, count] of [
      ["release", 3],
      ["control", 3],
      ["upgrade", 1],
      ["curl", 1],
    ] as const) {
      const rows = sources.filter((a) => a.job === "results-" + job);
      if (
        rows.reduce((n, a) => n + a.r.cases.length, 0) !== count ||
        rows.some(
          ({ r }) =>
            r.failureKind ||
            r.cleanupError ||
            (r.mode === "host" ? r.exitCode !== 0 : !r.matched),
        )
      ) {
        errors.push(job + " 历史对照异常");
        incomplete.add(primary);
      }
    }
  }
  const add = (task: Probe) => {
    const scheduled = retries.find(
      (a) =>
        a.ext === task.ext &&
        a.cli === task.cli &&
        a.id === task.id &&
        a.backend === task.backend &&
        a.mode === task.mode,
    );
    if (scheduled) return scheduled.name;
    const name = "retry-" + retries.length;
    retries.push({ ...task, name });
    return name;
  };
  const control = (t: Probe) => {
    const found = p.work.find(
      (a) =>
        a.ext === t.ext &&
        a.cli === t.cli &&
        a.backend === t.backend &&
        a.id === t.id &&
        a.mode === t.mode,
    );
    return found?.name ?? add(t);
  };
  for (const t of expected) {
    const group = sources.filter(
      ({ r, job }) =>
        matches(r, t) &&
        (t.name === "results-"
          ? job.startsWith("results-") &&
            !/^results-(release|control|upgrade|curl)$/.test(job)
          : job === t.name),
    );
    for (const c of select(t.mode, { backend: t.backend }).filter(
      (c) => !t.id || c.id === t.id,
    )) {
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
        controls: [],
      };
      findings.push(row);
      if (
        item.status === "failed" ||
        ["启动异常", "网络异常", "UI 定位异常"].includes(reason)
      ) {
        if (
          item.status === "not-run" &&
          findings.some((f) => f.file === file && f.retry)
        ) {
          continue;
        }
        row.retry = add(task);
        if (
          item.status === "failed" &&
          !findings.some(
            (f) =>
              f !== row &&
              f.reason === reason &&
              f.task.backend === task.backend &&
              f.task.ext === task.ext &&
              f.task.cli === task.cli &&
              reason !== "业务断言失败",
          )
        ) {
          const ext = t.ext === p.e.stable ? p.e.previous : p.e.stable;
          if (ext && t.mode !== "cli")
            row.controls.push(control({ ...task, ext }));
          const cli = t.cli === p.r.stable ? p.r.previous : p.r.stable;
          if (cli && t.backend === "real" && t.mode !== "channels")
            row.controls.push(control({ ...task, cli }));
        }
      }
    }
  }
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
        " 项，复验及对照 " +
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
      const controls = [
        ...checks,
        ...findings
          .filter((v) => v.task.name.startsWith("probe-"))
          .map((v) => ({
            ...v.task,
            status: v.status,
            reason: v.reason,
            file: v.file,
          })),
      ].filter((t) => f.controls.includes(t.name));
      const indication = controls
        .filter((t) => t.status === "passed")
        .map((t) =>
          t.ext !== f.task.ext ? "切换插件后通过" : "切换 CLI 后通过",
        );
      const verdict = !repeat
        ? "需人工分析"
        : repeat.status === "not-run"
          ? "复验证据缺失"
          : repeat.status === "passed"
            ? "未复现，保留首轮失败"
            : repeat.status === "failed" && repeat.reason === f.reason
              ? "同类断言再次失败"
              : "复验结果不一致";
      return { ...f, verdict, repeat, controls, indication };
    });
  const complete =
    errors.length === 0 &&
    findings.every((f) => ["passed", "failed"].includes(f.status));
  const ledger = { ...p.seen };
  // A comparison never changes the result of a completed primary run.
  const recorded = p.keys.filter(
    (key) =>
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
  write("verdict.json", {
    run: process.env.GITHUB_RUN_ID,
    complete,
    errors,
    issues,
    checks,
    first: findings.length,
    recorded,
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
      ...issues.map(
        (f) =>
          f.task.id +
          " · " +
          f.reason +
          " · " +
          f.verdict +
          " " +
          f.indication.join("、") +
          "\n\n" +
          f.controls
            .map((c) => c.ext + " / " + c.cli + " " + c.reason)
            .join(" · "),
      ),
    ].join("\n\n"),
  );
  if (!complete || issues.length || checks.some((c) => c.status !== "passed"))
    process.exitCode = 1;
}
if (require.main === module) {
  const p: Plan = read("collected/p2-plan/plan.json");
  if (process.argv[2] === "finish") finish(p);
  else scan(p);
}
