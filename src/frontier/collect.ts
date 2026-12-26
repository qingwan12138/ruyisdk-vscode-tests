import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { linux64 } from "../explore/events";
import {
  cliVersion,
  details,
  variants,
  followups,
  schema,
  selection,
} from "./catalog";
import { fetchRun } from "../accept/evidence";
import { pinned, hash } from "../target";
import { interrupted } from "./interrupt";
import { betaDigest, stableDigest, oldDigest } from "../reach/environment";
import { readJson, sha } from "../planner/input";
import { save } from "../planner/run";
import { revisions } from "../source/reference";
import { host } from "../explore/protocol";

type Context = { branch: string; commit: string; run: string; title: string };
type Attempt = { key: string; status: string; complete: boolean; run: string };
const terminal = new Set(["passed", "failed"]);
const valid = new Set([
  ...terminal,
  "script",
  "environment",
  "blocked",
  "not-run",
]);
export function parseFrontRun(ctx: Context) {
  assert.match(ctx.branch, /^codex\/(?!p3-s042-)[\w-]+$/);
  assert.match(ctx.run, /^[1-9]\d{7,15}$/);
  const m =
    /^P3 verify frontier ([a-zA-Z0-9,-]+) ([a-f0-9]{16})-([a-f0-9]{40})$/.exec(
      ctx.title,
    );
  assert.ok(m && m[3] === ctx.commit);
  selection(m[1]);
  return m[1];
}
export function assignment(spec: string, name: string) {
  const job = selection(spec).find((it) => it.name === name);
  assert.ok(job);
  return job;
}
export function validateTask(
  record: any,
  ctx: Context,
  g: ReturnType<typeof assignment>,
) {
  const d = details(g.keys.split(",")[0]);
  assert.deepEqual(
    [
      record.schema,
      record.keys,
      record.name,
      record.run,
      record.branch,
      record.commit,
      record.attempt,
      record.platform,
      record.arch,
    ],
    [
      1,
      g.keys,
      g.name,
      ctx.run,
      ctx.branch,
      ctx.commit,
      "1",
      d.platform,
      d.platform === "linux" ? "x64" : "arm64",
    ],
  );
  assert.deepEqual(
    record.rows.map((r: any) => r.task),
    g.keys.split(",").map(details),
  );
  for (const r of record.rows) assert.ok(valid.has(r.status));
}
export function reduceRows(rows: Attempt[]) {
  assert.equal(new Set(rows.map((r) => r.key + "@" + r.run)).size, rows.length);
  for (const r of rows)
    assert.ok(
      (variants.includes(r.key) || followups.includes(r.key)) &&
        valid.has(r.status),
    );
  return Object.keys(schema).map((id) => {
    const keys = variants.filter((k) => k.slice(0, 4) === id);
    const attempts = keys.map((k) => rows.filter((r) => r.key === k));
    const endpoint = (when: "first" | "last") => {
      const states = attempts.map((a) => a.at(when === "first" ? 0 : -1));
      if (states.some((r) => r?.complete && r.status === "failed"))
        return "failed";
      if (states.every((r) => r?.complete && r.status === "passed"))
        return "passed";
      if (states.some((r) => r)) return "incomplete";
      return "not-run";
    };
    const seen = attempts.map((set) =>
      set.some((r) => r.complete && terminal.has(r.status)),
    );
    const d = details(keys[0]);
    return {
      id,
      keys,
      layer: d.layer,
      risk: d.risk,
      title: d.title,
      any: seen.some(Boolean),
      all: seen.every(Boolean),
      first: endpoint("first"),
      last: endpoint("last"),
    };
  });
}
function attestUI(row: any, ctx: Context, dir: string) {
  const t = details(row.task.key);
  assert.match(row.dir, /^p1-ui-[a-zA-Z0-9]{6}$/);
  const path = join(dir, row.dir);
  const file = join(path, "report.json");
  assert.equal(hash(file), row.sha256);
  const r = readJson(file) as any;
  assert.deepEqual(r.frontier, t);
  assert.equal(r.revision, ctx.commit);
  assert.equal(r.run, ctx.run);
  assert.equal(r.exitCode, row.code);
  assert.deepEqual(
    [r.mode, r.backend, r.platform, r.arch, r.language],
    [
      "ui",
      "real",
      t.platform,
      t.platform === "linux" ? "x64" : "arm64",
      t.locale,
    ],
  );
  assert.equal(r.cases.length, 1);
  const c = r.cases[0],
    a = c.actual;
  assert.equal(c.id, "P3-FRONT-" + t.id);
  assert.equal(c.status, row.status);
  const files = fs.readdirSync(path);
  const png = files.filter((f) => f.endsWith(".png"));
  const raw = join(path, "raw.log");
  const cli = join(path, "calls.jsonl");
  const records: any[] = fs.existsSync(cli)
    ? fs
        .readFileSync(cli, "utf8")
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
  const calls = records.filter(
    (i) =>
      i.exit === 0 &&
      i.args?.[0] === "--porcelain" &&
      i.args?.[1] === "list" &&
      /\/bin\/ruyi$/.test(i.binary) &&
      (t.platform === "linux"
        ? i.parent.endsWith("/code")
        : i.parent.includes("/Visual Studio Code.app/Contents/") &&
          /\/(Code Helper \(Plugin\)|Electron|Code Helper)$/.test(i.parent)),
  );
  const receipt: any = {
    file: row.dir + "/report.json",
    report: row.sha256,
    version: r.version,
    extension: r.sha256,
    host: r.vscode,
    extester: r.extester,
    platform: r.platform,
    arch: r.arch,
    cli: r.ruyi?.version,
    cliHash: r.ruyi?.sha256,
    origin: r.source,
    driver: r.driver?.split(" ").slice(0, 2).join(" "),
    calls: records.length,
    listCalls: calls.length,
    images: png.length,
    raw: fs.existsSync(raw) ? hash(raw) : null,
    trace: fs.existsSync(cli) ? hash(cli) : null,
    observer:
      a?.observerRepair ??
      a?.repo?.observerRepair ??
      a?.repoEnabled?.observerRepair,
    program: a?.program?.hash,
  };
  if (!terminal.has(row.status)) return receipt;
  assert.equal(r.installed, "ruyisdk.ruyisdk-vscode-extension@" + t.version);
  assert.equal(r.version, t.version);
  assert.equal(
    r.sha256,
    t.version === "0.1.8" ? pinned.get(t.version) : betaDigest,
  );
  const version = cliVersion(t.key);
  assert.equal(r.ruyi.version, version);
  assert.equal(
    r.ruyi.sha256,
    t.platform === "linux"
      ? version === "0.55.0"
        ? stableDigest
        : version === "0.54.0"
          ? oldDigest
          : linux64[version].slice(7)
      : "cc5a2070d87eb27823bcf2c7e7b21b55d79439e43adb51098dcb0d4bbaf0dad2",
  );
  assert.equal(r.vscode, t.minimum ? "1.88.0" : host);
  assert.ok(
    calls.length && receipt.raw && receipt.trace && png.includes(c.screenshot),
    "缺 UI 截图、原始日志或插件调用真实 CLI 的证据",
  );
  assert.equal(
    r.exitCode,
    c.status === "passed" ? 0 : 1,
    "进程退出与业务状态不一致",
  );
  assert.deepEqual(a.origin, { digest: t.digest, key: t.key });
  receipt.capture = c.screenshot;
  receipt.screenshot = hash(join(path, c.screenshot));
  if (t.recordVideo) {
    const video = join(dir, "p3-frontier", "session.mp4");
    const info = readJson(join(dir, "p3-frontier", "video.json")) as any;
    assert.ok(
      info.streams.some(
        (s: any) =>
          s.codec_type === "video" &&
          Number(s.nb_frames) > 1 &&
          Number(s.duration) > 0,
      ),
    );
    receipt.video = hash(video);
  }
  return receipt;
}
function attestSource(row: any) {
  const d = details(row.task.key),
    a = row.actual;
  assert.ok(d.layer === "source-controlled");
  if (terminal.has(row.status))
    assert.ok(
      Object.keys(a).length && Object.keys(row.blobs).length,
      "缺少固定源码输入或观察",
    );
  return {
    source: revisions.target,
    observation: sha(JSON.stringify(a)),
    blobs: sha(JSON.stringify(row.blobs)),
    faultCount: a.faults?.length,
  };
}
export type Receipt = Attempt & {
  id: string;
  commit: string;
  name: string;
  layer: string;
  artifact: string;
  raw: string;
  error?: string;
  proof: any;
};
export async function collect(run: string, offline = false) {
  assert.match(run, /^[1-9]\d{7,15}$/);
  const { ctx, fetch } = await fetchRun(run, "p3-replay", offline);
  const spec = parseFrontRun(ctx);
  const rows: Receipt[] = [];
  const failures: string[] = [];
  for (const g of selection(spec)) {
    const artifact = "p3-front-" + g.name;
    const base = join("reports", "p3-actions", run, artifact);
    const front = join(base, "p3-frontier", "front.json");
    const stop = !fs.existsSync(base) && interrupted(ctx, g.name);
    if (stop) {
      for (const key of g.keys.split(",")) {
        const d = details(key);
        rows.push({
          id: d.id,
          key,
          run,
          commit: ctx.commit,
          name: g.name,
          layer: d.layer,
          status: "environment",
          complete: false,
          artifact,
          raw: "",
          proof: { interrupted: stop },
          error:
            "Actions 任务超时 " +
            stop.limit +
            "，未执行产物上传。没有业务判定。",
        });
      }
      continue;
    }
    try {
      await fetch(artifact);
      const record = readJson(front) as any;
      validateTask(record, ctx, g);
      assert.deepEqual(record.revisions, revisions);
      for (const row of record.rows) {
        const { key, id, layer } = details(row.task.key);
        const proof =
          g.name === "controls" ? attestSource(row) : attestUI(row, ctx, base);
        const error = row.error
          ?.split("\n")[0]
          .replace(/(?:\/(?:home|Users|tmp)\/)[^ ]+/g, "[isolated]")
          .slice(0, 260);
        rows.push({
          id,
          key,
          run,
          commit: ctx.commit,
          name: g.name,
          layer,
          status: row.status,
          complete: terminal.has(row.status),
          artifact,
          raw: hash(front),
          proof,
          error,
        });
      }
    } catch (e) {
      const reason = String(e).split("\n")[0].slice(0, 150);
      failures.push(g.name + " " + reason);
      for (const key of g.keys.split(",")) {
        if (rows.some((r) => r.key === key)) continue;
        const { id, layer } = details(key);
        rows.push({
          id,
          key,
          run,
          commit: ctx.commit,
          name: g.name,
          layer,
          status: "not-run",
          complete: false,
          artifact,
          raw: fs.existsSync(front) ? hash(front) : "",
          proof: {},
          error: "无法核实 " + reason,
        });
      }
    }
  }
  assert.deepEqual(rows.map((r) => r.key).sort(), spec.split(",").sort());
  if (!failures.length)
    assert.equal(
      ctx.conclusion,
      rows.every((r) => r.status === "passed") ? "success" : "failure",
    );
  return { ctx, rows, failures };
}
export async function collectAll(runs: string[], offline = false) {
  assert.ok(runs.length > 0 && new Set(runs).size === runs.length);
  const groups = [];
  for (const id of runs) {
    const group = await collect(id, offline);
    groups.push(group);
    console.log(
      id,
      group.rows.map((r) => r.key + " " + r.status).join(" · "),
      group.failures,
    );
  }
  const rows = groups
    .flatMap((g) => g.rows)
    .sort((a, b) => Number(a.run) - Number(b.run));
  const receipt = {
    schema: 1,
    context: groups.map((g) => g.ctx),
    rows,
    summary: reduceRows(rows),
  };
  const out = "reports/p3-frontier";
  fs.mkdirSync(out, { recursive: true });
  save(
    join(out, "attested-" + sha(JSON.stringify(runs)).slice(0, 10) + ".json"),
    receipt,
  );
  return { receipt, invalid: groups.flatMap((g) => g.failures) };
}
if (require.main === module) {
  const args = process.argv.slice(2),
    offline = args[0] === "--offline";
  collectAll(offline ? args.slice(1) : args, offline)
    .then((r) => {
      if (r.invalid.length) process.exitCode = 2;
    })
    .catch((e) => {
      console.error(String(e).slice(0, 520));
      process.exitCode = 2;
    });
}
