import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { fetchRun } from "../accept/evidence";
import { repository } from "../author/evidence";
import { linux64 } from "../explore/events";
import { preview } from "../explore/protocol";
import { readJson } from "../planner/input";
import { save } from "../planner/run";
import { betaDigest } from "./environment";
import { timeline } from "./evidence";
import { evidenceFiles } from "./report";
import { originalFaults, verifyOriginalObservations } from "./original-judge";
import { originalCause, programs } from "./original-session";
import { renderOriginal, type OriginalCard } from "./original-view";
import type { OriginalProgram } from "./original-contract";

type Run = { run: string; commit: string; conclusion: string };
const business = (s: string) => s === "passed" || s === "failed";
export function validateOriginalRun(t: OriginalProgram, r: any, ctx: Run) {
  assert.deepEqual(
    [r.run, r.revision, r.attempt, r.trial],
    [ctx.run, ctx.commit, 1, 1],
  );
  assert.deepEqual(r.requested, {
    version: t.job.version,
    backend: "real",
    "ruyi-version": t.job.cli,
    case: t.id,
  });
  assert.deepEqual(r.original, t);
  assert.deepEqual(r.exploration, t.job);
  const c = r.cases[0];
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
    ["ui", "real", "linux", "x64", 1, "ui", "real", t.id],
  );
  assert.equal(c.steps, t.steps.join(" → "));
  assert.equal(c.expected, t.checks);
  assert.ok(
    [
      "passed",
      "failed",
      "blocked",
      "not-run",
      "environment",
      "script",
      "skipped",
      "known-limit",
    ].includes(c.status),
  );
  assert.equal(r.counts[c.status], 1);
  assert.ok(
    Object.entries(r.counts).every(([k, n]) => k === c.status || n === 0),
  );
  assert.equal(
    r.exitCode,
    c.status === "passed" ? 0 : c.status === "failed" ? 1 : 2,
  );
  if (business(c.status))
    assert.equal(ctx.conclusion, c.status === "passed" ? "success" : "failure");
}

function inspect(
  t: OriginalProgram,
  dir: string,
  ctx: Run,
  pictures: Map<string, Buffer>,
): OriginalCard {
  const { proof, text, png, rows, files } = evidenceFiles(dir);
  const r = readJson(proof("report.json")) as any;
  validateOriginalRun(t, r, ctx);
  const c = r.cases[0],
    a = c.actual;
  proof("raw.log");
  const card: OriginalCard = {
    id: t.key,
    run: ctx.run,
    commit: ctx.commit,
    version: r.version ?? "未安装",
    vscode: r.vscode ?? "未启动",
    ruyi: r.ruyi?.version ?? "未安装",
    status: c.status,
    cause: originalCause(t.key, c.status, []),
    facts: [],
    faults: [],
    hash: t.hash,
    files,
    screens: [],
  };
  if (c.status !== "not-run") {
    const raw = readJson(proof(c.id + ".json.result")) as any;
    for (const k of ["actual", "status", "error", "durationMs", "screenshot"])
      assert.deepEqual(raw[k], c[k], "原始记录与报告不符 " + k);
  }
  if (c.screenshot || business(c.status)) {
    assert.equal(c.screenshot, r.version + "-" + c.id + ".png");
    png(c.screenshot);
  }
  const expected = t.ops.flatMap((s, i) =>
    s === "capture" ? [t.ops[i - 1]] : [],
  );
  for (const [i, s] of (a?.screens ?? []).entries()) {
    assert.ok(i < expected.length);
    assert.equal(s.stage, expected[i]);
    assert.equal(s.file, t.key + "-" + (i + 1) + "-" + s.stage + ".png");
    png(s.file);
    pictures.set(files[s.file], fs.readFileSync(proof(s.file)));
    card.screens.push({ stage: s.stage, file: s.file });
  }
  if (!business(c.status)) {
    for (const name of [
      "calls.jsonl",
      "before.jsonl",
      "afterInstall.jsonl",
      "afterRefreshCli.jsonl",
      "install.stderr",
      c.id + ".dom.json",
    ])
      if (fs.existsSync(join(dir, name))) proof(name);
    card.facts.push({
      name: "停留步骤",
      value: t.ops.find((s) => s === a?.actions?.at(-1)?.op) ?? "准备环境",
    });
    return card;
  }
  assert.equal(r.runnerExit, c.status === "passed" ? 0 : 1);
  assert.equal(r.version, t.job.version);
  assert.equal(r.vscode, t.job.host);
  assert.equal(r.expectedCode, t.job.host);
  assert.equal(
    r.installed,
    "ruyisdk.ruyisdk-vscode-extension@" + t.job.version,
  );
  assert.equal(r.extester, "8.32.0");
  assert.match(r.driver, /^ChromeDriver 148\./);
  assert.equal(r.sha256, betaDigest);
  assert.equal(r.ruyi.version, preview);
  assert.ok(
    !r.ruyi.simulated && r.ruyi.actual.startsWith("Ruyi " + preview + "\n"),
  );
  assert.equal(r.ruyi.expected, linux64[preview]);
  assert.equal("sha256:" + r.ruyi.sha256, linux64[preview]);
  assert.ok(r.preflight.count > 0);
  assert.equal(rows("preflight.jsonl").length, r.preflight.count);
  assert.equal(a.proposal, t.hash);
  timeline(a, t.ops);
  verifyOriginalObservations(t.key, a, text);
  const faults = originalFaults(t.key, a);
  assert.deepEqual(a.faults, faults);
  assert.equal(c.status, faults.length ? "failed" : "passed");
  card.faults = faults;
  card.cause = originalCause(t.key, c.status, faults);
  card.pkg = a.package.category + "/" + a.package.name + "@" + a.version;
  card.facts = [
    {
      name: "同一请求连续进度",
      value:
        a.transfer.records.map((p: any) => p.progress_bytes).join(" → ") +
        " 字节",
    },
    {
      name: "操作时已下载",
      value: a.activeTransfer.bytes + " / " + a.activeTransfer.total + " 字节",
    },
    ...(t.key === "I312"
      ? [
          { name: "取消后通知", value: a.cancelNotice },
          {
            name: "详情",
            value: a.detailsClicked ? "Command cancelled" : "未打开",
          },
        ]
      : [
          { name: "安装按钮", value: a.during.enabled ? "可用" : "禁用" },
          { name: "安装中标记", value: a.during.busy ? "可见" : "未见" },
          { name: "完成通知", value: a.finishNotice },
        ]),
    {
      name: "终态 CLI / 版本行",
      value: [a.afterRefreshCli.installed, a.afterRefresh.installed]
        .map((x) => (x ? "已安装" : "未安装"))
        .join(" / "),
    },
    { name: "进度通知", value: a.stopped ? "已关闭" : "仍存在" },
  ];
  return card;
}

export async function collectOriginal(
  tasks: OriginalProgram[],
  ids: string[],
  state: { commit: string; branch: string },
  offline: boolean,
  out: string,
  expectedCards?: OriginalCard[],
) {
  assert.ok(
    tasks.length &&
      tasks.length === ids.length &&
      ids.length === new Set(ids).size,
  );
  const pictures = new Map<string, Buffer>(),
    cards: OriginalCard[] = [];
  for (const [i, run] of ids.entries()) {
    const t = tasks[i];
    assert.match(run, /^[1-9]\d{7,15}$/);
    const root = join("reports", "p3-actions", run);
    for (const dir of ["reports", join("reports", "p3-actions"), root])
      if (offline || fs.existsSync(dir))
        assert.ok(fs.lstatSync(dir).isDirectory(), "批次目录无效");
    const meta = join(root, "context.json");
    if (offline || fs.existsSync(meta))
      assert.ok(fs.lstatSync(meta).isFile(), "批次上下文无效");
    const { ctx, fetch } = await fetchRun(run, "p3-replay", offline);
    assert.equal(ctx.commit, state.commit);
    assert.equal(ctx.branch, state.branch);
    const name = "p3-verify-" + t.key;
    await fetch(name);
    const base = join(root, name);
    assert.ok(fs.lstatSync(base).isDirectory());
    const dirs = fs.readdirSync(base).filter((d) => /^p1-ui-[\w-]+$/.test(d));
    assert.equal(dirs.length, 1);
    try {
      const card = inspect(t, join(base, dirs[0]), ctx, pictures);
      cards.push(card);
      console.log(t.key, run, card.status, card.cause, card.faults.join("；"));
    } catch (e) {
      const line =
        e instanceof Error &&
        e.stack?.match(
          /(?:original-(?:report|judge)|report|evidence)\.js:\d+/,
        )?.[0];
      throw Error(
        "证据不完整或不一致 " + t.key + " " + run + (line ? " " + line : ""),
        { cause: e },
      );
    }
  }
  if (expectedCards)
    assert.deepEqual(cards, expectedCards, "原始证据与归档不一致，停止输出");
  fs.mkdirSync(out, { recursive: true });
  const dest = join(out, "verified.json");
  if (fs.existsSync(dest))
    assert.deepEqual(
      readJson(dest),
      cards,
      "本批次归档证据或结论变化，停止覆盖",
    );
  else save(dest, cards);
  fs.writeFileSync(join(out, "board.html"), renderOriginal(cards, pictures));
  fs.writeFileSync(
    join(out, "verified.md"),
    [
      "# 原始 Issue 复验",
      "",
      "仅统计本次原问题，不含相邻场景或旧版测试。",
      "",
      ...cards.flatMap((c) => [
        "## " + c.id + " · " + c.cause,
        "",
        "[Actions " +
          c.run +
          "](https://github.com/" +
          repository +
          "/actions/runs/" +
          c.run +
          ") · " +
          c.status,
        "",
        "VS Code " + c.vscode + " · 插件 " + c.version + " · Ruyi " + c.ruyi,
        "",
        ...(c.pkg ? [c.pkg, ""] : []),
        ...c.faults.map((f) => "- " + f),
        "",
        ...c.facts.map((f) => "- " + f.name + "　" + f.value),
        "",
      ]),
    ].join("\n"),
  );
  console.log("原例复核看板", join(out, "board.html"));
  return cards;
}

// The small, reviewed archive is enough to see the findings. To reproduce a
// verdict, independently re-read the original logs and compare every digest.
export async function readOriginalArchive(recheck: boolean, offline: boolean) {
  const root = join("docs", "p3-6", "reach", "issues");
  const cards = readJson(join(root, "verified.json")) as OriginalCard[];
  const tasks = programs();
  assert.deepEqual(
    cards.map((c) => c.id),
    ["I312", "I313"],
  );
  assert.equal(new Set(cards.map((c) => c.commit)).size, 1);
  assert.equal(new Set(cards.map((c) => c.run)).size, 2);
  const pictures = new Map<string, Buffer>();
  const { proof, png, files } = evidenceFiles(root);
  for (const [i, c] of cards.entries()) {
    const t = tasks[i];
    assert.match(c.run, /^[1-9]\d{7,15}$/);
    assert.match(c.commit, /^[a-f0-9]{40}$/);
    assert.deepEqual(
      [c.id, c.hash, c.version, c.vscode, c.ruyi],
      [t.key, t.hash, t.job.version, t.job.host, t.job.cli],
    );
    assert.equal(c.cause, originalCause(t.key, c.status, c.faults));
    assert.equal(c.status, c.faults.length ? "failed" : "passed");
    const screens = t.ops.flatMap((op, k) =>
      op === "capture" ? [t.ops[k - 1]] : [],
    );
    assert.deepEqual(
      c.screens,
      screens.map((stage, k) => ({
        stage,
        file: t.key + "-" + (k + 1) + "-" + stage + ".png",
      })),
    );
    for (const { file } of c.screens) {
      png(file);
      assert.equal(files[file], c.files[file], "归档截图摘要不匹配 " + file);
      pictures.set(files[file], fs.readFileSync(proof(file)));
    }
  }
  const out = join("reports", "p3-reach", "issues");
  if (recheck) {
    const state = { commit: cards[0].commit, branch: "codex/beta1-issues" };
    await collectOriginal(
      tasks,
      cards.map((c) => c.run),
      state,
      offline,
      join(out, "rechecked-" + state.commit.slice(0, 12)),
      cards,
    );
    return cards.every((c) => c.status === "passed") ? 0 : 1;
  }
  fs.mkdirSync(out, { recursive: true });
  const path = join(out, "sample.html");
  fs.writeFileSync(path, renderOriginal(cards, pictures, true));
  console.log("离线归档，未执行新测试", path);
  return 0;
}
