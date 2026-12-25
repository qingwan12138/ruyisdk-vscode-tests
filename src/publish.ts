import { fixes, ancestry, channel, type Inclusion } from "./fixes";
import semver from "semver";
import { formatDraft } from "./draft";
import fs from "node:fs";
import { dirname, join, basename, resolve, sep } from "node:path";
import { catalog } from "./catalog";
import type { Finding } from "./analyze";
type Issue = { number: number; state: "open" | "closed"; title: string };
import { scope } from "./unified";
type Row = {
  artifact?: string;
  id: string;
  ext: string;
  cli: string;
  mode: string;
  backend: string;
  status: string;
  reason: string;
  related?: Issue[];
  note?: string;
  repeat?: string;
  image?: string;
  group?: string;
  review?: "linked" | "recheck" | "new" | "historical" | "unknown";
  fix?: string;
  inclusion?: Inclusion;
  change?: string;
  previousRun?: string;
  previousStatus?: string;
};
import { trend } from "./trend";
import { monitor } from "./monitor";
import { issueTarget } from "./issueQueue";
import {
  markerEvidence,
  verdict as auditVerdict,
  type Receipt,
} from "./issueAudit";
import { summarize } from "./manual";
import { supplements } from "./supplements";
type Batch = {
  supplemental?: ReturnType<typeof supplements>;
  tracking?: (Issue & { target?: string; checks: string[]; audit?: Receipt })[];
  manuals?: {
    version: string;
    cli: string;
    summary: ReturnType<typeof summarize>;
  }[];
  scope?: ReturnType<typeof scope>;
  releases?: ReturnType<typeof monitor>;
  run: string;
  mode: string;
  full: boolean;
  complete: boolean;
  rows: Row[];
};
const url =
  "https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/";
const upstream = "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/";
const read = (file: string) =>
  JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const write = (file: string, obj: unknown) =>
  fs.writeFileSync(file, JSON.stringify(obj));
const key = (r: Row) => [r.id, r.mode, r.backend].join("/");
export function signatureNumber(reason: string) {
  const number =
    Number(
      reason.match(
        /^(?:已知|历史)特征 #(271|272|295|304|30[789]|31[0-3])\b/,
      )?.[1],
    ) ||
    (
      { "版本提示重复 Ruyi": 273, 下载总量与悬浮提示不一致: 270 } as Record<
        string,
        number
      >
    )[reason];
  return number;
}
export function reviewAction(
  reason: string,
  index: Issue[],
  inclusion: Inclusion = "unknown",
) {
  const exact = index.find((i) => i.number === signatureNumber(reason));
  return exact?.state === "open"
    ? "linked"
    : exact?.state === "closed"
      ? inclusion === "included"
        ? "recheck"
        : inclusion === "absent"
          ? "historical"
          : "unknown"
      : "new";
}
export function matchIssues(reason: string, index: Issue[]) {
  const number = signatureNumber(reason);
  const words =
    reason.match(
      /wlink|下载|进度|搜索|安装|更新|提示|版本|重复|虚拟环境|新闻|软件包/gi,
    ) ?? [];
  return index
    .filter(
      (i) =>
        i.number === number ||
        new Set(
          words.filter((w) => i.title.toLowerCase().includes(w.toLowerCase())),
        ).size >= 2,
    )
    .sort((a, b) => Number(b.number === number) - Number(a.number === number))
    .slice(0, 5);
}

export function compareResult(r: Row, history: Batch[]) {
  const candidates = history.flatMap((b) =>
    b.rows
      .filter(
        (p) =>
          key(p) === key(r) &&
          p.cli === r.cli &&
          channel(p.ext) === channel(r.ext),
      )
      .map((p) => ({ p, run: b.run })),
  );
  const prior = candidates.find(
    ({ p }) =>
      p.ext === r.ext ||
      (channel(r.ext) === "开发版"
        ? ancestry(p.ext, r.ext) === "included"
        : semver.valid(r.ext) &&
          semver.valid(p.ext) &&
          semver.gt(r.ext, p.ext)),
  );
  if (!prior) return;
  const { p, run } = prior;
  r.previousRun = run;
  r.previousStatus = p.status;
  if (
    r.status === "passed" &&
    p.status === "failed" &&
    p.repeat === "同类断言再次失败"
  )
    r.change = p.ext === r.ext ? "疑似恢复" : "疑似修复";
  if (p.status === "passed" && r.status === "failed" && r.review === "new")
    r.change = "疑似新增";
  return p;
}
export function events(batch: Batch, history: Batch[]) {
  if (history.some((b) => +b.run >= +batch.run)) return [];
  const notes = new Set<string>();
  if (batch.full)
    notes.add(batch.complete ? "完整回归已结束" : "完整回归含异常，请核查");
  for (const r of batch.rows) {
    const prev = compareResult(r, history);
    if (r.group) continue;
    if (
      r.status === "failed" &&
      r.repeat === "同类断言再次失败" &&
      !(
        prev?.reason === r.reason &&
        prev.repeat === r.repeat &&
        prev.review === r.review
      )
    ) {
      if (r.review === "recheck")
        notes.add("疑似复发 #" + signatureNumber(r.reason) + " · " + r.id);
      if (!r.review || r.review === "new")
        notes.add((r.change ?? "待核实") + " " + r.id + " · " + r.reason);
    }
    if (r.status === "passed" && r.change)
      notes.add(
        r.change + " " + r.id + " · " + r.ext.slice(0, 10) + " / " + r.cli,
      );
    if (
      ["environment", "blocked", "script"].includes(r.status) &&
      prev?.ext === r.ext &&
      prev.status === r.status &&
      prev.reason === r.reason
    )
      notes.add("连续异常 " + r.id + " · " + r.reason);
  }
  return [...notes];
}
function seed(): Batch[] {
  return ["49973860308", "49840317924"].map((run) => {
    const d = read("docs/archive/matrix-" + run + ".json");
    return {
      run,
      mode: "matrix",
      full: true,
      complete: true,
      rows: Object.entries<string>(d.results).map(([key, status]) => {
        const [job, mode, id] = key.split("/");
        return {
          id,
          mode,
          status,
          backend: job.split("-")[0],
          ext: "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7",
          cli: job.startsWith("fixture") ? "—" : "0.55.0",
          reason: "归档记录",
        };
      }),
    };
  });
}
function generate() {
  const [root, run] = process.argv.slice(2);
  if (!/^\d+$/.test(run)) throw Error("需要 Actions 编号");
  const verdict = read(join(root, "p2-verdict/verdict.json"));
  const analysis = read(join(root, "p2-analysis/analysis.json"));
  const plan = read(join(root, "p2-plan/plan.json"));
  if (String(verdict.run) !== run || analysis.findings.length !== verdict.first)
    throw Error("报告不一致");
  const index: Issue[] = fs
    .readFileSync("reports/p2-index.jsonl", "utf8")
    .trim()
    .split(/\r?\n/)
    .map((s) => JSON.parse(s));
  if (!index.length) throw Error("上游索引为空");
  const site = "reports/site",
    review = "reports/review";
  for (const path of [site, review]) fs.mkdirSync(path, { recursive: true });
  const history: Batch[] = fs.existsSync("reports/previous/records.json")
    ? read("reports/previous/records.json")
    : seed();
  if (
    process.env.GITHUB_REF_NAME === "codex/beta1-issues" &&
    fs.existsSync("reports/preview/records.json")
  ) {
    const preview: Batch[] = read("reports/preview/records.json");
    for (const b of preview)
      if (b.releases?.length && !history.some((h) => h.run === b.run))
        history.push(b);
    history.sort((a, b) => Number(b.run) - Number(a.run));
  }
  const earlier = history.filter((b) => +b.run < +run);
  const drafts = new Map<string, string[]>();
  const rows: Row[] = analysis.findings.map((f: Finding, n: number) => {
    const { id, ext, cli, backend, mode } = f.task;
    const { status, reason } = f;
    if (![id, ext, cli, backend, mode].every((x) => /^[\w.+-]+$/.test(x)))
      throw Error("无效版本或用例");
    const r: Row = {
      artifact: f.file.split(/[\\/]/)[0],
      id,
      ext,
      cli,
      backend,
      mode,
      status,
      reason,
      group: f.affectedBy,
    };
    if (status !== "failed") {
      compareResult(r, earlier);
      return r;
    }
    r.related = matchIssues(reason, index);
    const issue = verdict.issues.find(
      (i: Finding) => i.file === f.file && i.task.id === id,
    );
    r.repeat = issue?.verdict;
    const file = resolve(root, f.file);
    if (
      !file.startsWith(resolve(root) + sep) ||
      basename(file) !== "report.json"
    )
      throw Error("报告路径异常");
    const report = read(file);
    const test = report.cases.find((c: any) => c.id === id);
    const a = test?.actual;
    if (Array.isArray(a?.rawProgress) && Array.isArray(a?.progress))
      r.note =
        "CLI 进度记录 " +
        a.rawProgress.length +
        " 条，界面进度记录 " +
        a.progress.length +
        " 条";
    const image = run + "-" + id + ".png";
    if (fs.existsSync(join("web", image))) {
      r.image = image;
    }

    const number = signatureNumber(reason);
    if (
      number &&
      index.some((i) => i.number === number && i.state === "closed")
    ) {
      r.fix = fixes[number];
      r.inclusion = r.fix ? ancestry(r.fix, ext) : "unknown";
    }
    r.review = reviewAction(reason, index, r.inclusion);
    compareResult(r, earlier);
    if (r.group || r.review === "linked" || r.review === "historical") return r;

    const def = catalog.find((c) => c.id === id);
    let shot = "";
    if (
      test?.screenshot &&
      /^[\w.-]+\.png$/.test(test.screenshot) &&
      fs.existsSync(join(dirname(file), test.screenshot))
    ) {
      const png = id + "-" + n + ".png";
      fs.copyFileSync(join(dirname(file), test.screenshot), join(review, png));
      shot = "![失败截图](" + png + ")";
    }

    const known = signatureNumber(reason);
    const title =
      r.review === "recheck"
        ? "复核-" + known
        : r.review === "unknown"
          ? "待核实-" + known
          : id;
    const prior = drafts.get(title);
    const comparison = analysis.findings
      .filter(
        (x: Finding) =>
          x !== f &&
          x.task.id === id &&
          x.task.backend === backend &&
          x.task.mode === mode,
      )
      .map(
        (x: Finding) =>
          "| " +
          x.task.ext +
          " | " +
          (backend === "fixture" ? "模拟 CLI" : x.task.cli) +
          " | " +
          id +
          " | " +
          x.status +
          " · " +
          x.reason +
          " |",
      );
    const details = [
      r.review === "recheck"
        ? "疑似复发，请核对已关闭的 [#" +
          known +
          "](" +
          upstream +
          known +
          ")。"
        : "",
      r.inclusion === "unknown" ? "未确认修复提交是否包含在被测版本中。" : "",
      r.note,
      r.repeat ?? "未复测",
    ]
      .filter(Boolean)
      .join(" · ");
    if (prior) {
      prior.push("### " + ext + " + " + cli + " · " + id, details, shot);
    } else
      drafts.set(title, [
        formatDraft(
          {
            ...report,
            source: ext,
            backend,
            platform: "Ubuntu 24.04 x86_64",
            ruyi: { version: cli },
          },
          {
            ...test,
            id,
            steps: test?.steps || def?.steps || id,
            expected: test?.expected || def?.expected || "待核对",
            error: test?.error || reason,
          },
          url + run,
          shot,
          details,
          comparison,
        ),
      ]);
    return r;
  });
  const current: Batch = {
    run,
    rows,
    mode: plan.mode,
    full: !!plan.full,
    releases: monitor(root, plan),
    complete: !!verdict.complete,
  };
  if (current.releases?.length) {
    write(review + "/platforms.json", current.releases);
    if (plan.expanded) {
      current.scope = scope(
        root,
        plan,
        run,
        analysis.findings,
        current.releases,
      );
      current.complete =
        current.complete &&
        !current.scope.missing.length &&
        current.scope.cross.every((x) => x.complete) &&
        current.scope.history.every((x) => x.matched) &&
        current.releases.every((x) => x.complete);
      write(review + "/coverage.json", current.scope);
    }
  }
  const receipts: Receipt[] = fs.existsSync("reports/audit/history.json")
    ? read("reports/audit/history.json")
    : [];
  const selected = new Set<string>(),
    cached = new Set<string>();
  for (const f of analysis.findings as Finding[]) {
    if (
      !["NEWS-06", "VENV-05"].includes(f.task.id) ||
      !f.file ||
      !fs.existsSync(join(root, f.file))
    )
      continue;
    const c = read(join(root, f.file)).cases.find(
      (x: any) => x.id === f.task.id,
    );
    if (markerEvidence(c?.actual, "isolated-news-cache"))
      cached.add(f.task.ext + "/" + f.task.cli);
    if (c?.actual?.multi?.length === 2)
      selected.add(f.task.ext + "/" + f.task.cli);
  }
  current.manuals = current.releases?.map(({ version, cli, platforms }) => {
    const results: Record<string, string> = {};
    for (const row of [...rows, ...(current.scope?.missing ?? [])]) {
      if (row.ext !== version || row.cli !== cli) continue;
      const key = row.backend + "/" + row.mode + "/";
      results[key + row.id] = row.status;
      if (row.id === "VENV-05" && selected.has(version + "/" + cli))
        results[key + "selection:VENV-05"] = row.status;
    }
    for (const p of platforms)
      if (p.id.startsWith("macos")) {
        const c = p.cases.find((x) => x.id === "NEWS-02");
        if (c?.verified && c.cacheVerified)
          results[p.id + "/macos:NEWS-02"] = c.status;
      }
    return { version, cli, summary: summarize(results) };
  });
  current.tracking = index.map((x) => {
    const t = issueTarget(x.number);
    const checks = rows
      .filter(
        (r) => r.id === t?.id && r.backend === t.backend && r.mode === t.mode,
      )
      .map((r) => {
        const result =
          x.number === 294 && !cached.has(r.ext + "/" + r.cli)
            ? "缺少自定义缓存证据"
            : x.number === 295 && !selected.has(r.ext + "/" + r.cli)
              ? "缺少多选证据"
              : r.group
                ? "关联失败，待核查"
                : auditVerdict(r.status, r.previousStatus);
        return r.ext + " × " + r.cli + " · " + result;
      });
    return {
      ...x,
      target: t?.id,
      checks,
      audit: receipts.find((a) => a.number === x.number),
    };
  });
  write(review + "/issues.json", current.tracking);
  write(review + "/manual.json", current.manuals);
  current.supplemental = supplements(run);
  write(review + "/supplements.json", current.supplemental);
  const notes = events(current, history);
  const batches = [current, ...history.filter((b) => b.run !== run)]
    .sort((a, b) => +b.run - +a.run)
    .slice(0, 40);
  for (const [i, b] of batches.entries()) {
    for (const t of b.releases ?? [])
      for (const platform of t.platforms)
        for (const c of platform.cases) {
          const past = batches
            .slice(i + 1)
            .flatMap((old) => old.releases ?? [])
            .filter((old) => old.version === t.version && old.cli === t.cli)
            .map(
              (old) =>
                old.platforms
                  .find((p) => p.id === platform.id)
                  ?.cases.find((item) => item.id === c.id)?.status,
            )
            .filter((s): s is string => !!s);
          c.stability = trend([c.status, ...past]);
        }
  }
  for (const b of batches)
    for (const r of b.rows)
      if (r.image && /^\d+-[\w-]+\.png$/.test(r.image))
        fs.copyFileSync(join("web", r.image), join(site, r.image));

  const summary = rows.reduce<Record<string, number>>((counts, r) => {
    const k = r.review ?? r.status;
    counts[k] = (counts[k] ?? 0) + 1;
    return counts;
  }, {});
  console.log("判定分布", summary);
  write(review + "/summary.json", {
    run,
    summary,
    rows: rows.filter((r) => r.change || r.inclusion || r.status !== "passed"),
  });
  write(site + "/records.json", batches);
  const template = fs.readFileSync("web/index.html", "utf8");
  const snapshot = JSON.stringify([batches, catalog]).replaceAll(
    "<",
    "\\u003c",
  );
  fs.writeFileSync(
    site + "/index.html",
    template.replace(/\/\*SNAPSHOT\*\/\s*null/, () => snapshot),
  );
  write(site + "/cases.json", catalog);
  for (const [id, lines] of drafts)
    fs.writeFileSync(review + "/" + id + ".md", lines.join("\n\n"));
  write(
    review + "/matches.json",
    rows.filter((r) => r.status === "failed"),
  );
  const stats =
    rows.filter((r) => r.status === "passed").length +
    "/" +
    rows.length +
    " 通过 · " +
    drafts.size +
    " 份审核草稿";
  const digest = [
    "[查看看板](https://qingwan12138.github.io/ruyisdk-vscode-tests/) · [回归记录](" +
      url +
      run +
      ") · [审核附件](" +
      url +
      process.env.GITHUB_RUN_ID +
      ")",
    stats,
    ...notes,
  ].join("\n\n");
  write("reports/notice.json", { run, digest, send: notes.length > 0 });
  console.log(stats, notes);
}
if (require.main === module) generate();
