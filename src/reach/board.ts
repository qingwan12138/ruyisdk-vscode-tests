import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { repository } from "../author/evidence";
import { pinned } from "../target";
import { contract, subjects } from "./contract";
import { betaDigest, oldDigest, stableDigest } from "./environment";
import { batches, findings } from "./report";
import { renderBoard, pictureKey } from "./board.view";

const archive = "docs/p3-6/reach";
const local = "reports/p3-reach";
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const run = z.string().regex(/^[1-9]\d{7,15}$/);
const text = z.string().min(1).max(600);
const statuses = [
  "passed",
  "failed",
  "blocked",
  "not-run",
  "script",
  "environment",
  "known-limit",
  "skipped",
] as const;
const row = z.object({
  id: z.enum(subjects),
  run,
  url: text,
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  version: z.enum(["0.1.8", "0.1.9-beta.1"]),
  sha256: digest,
  ruyi: z.enum(["0.54.0", "0.55.0"]),
  ruyiDigest: digest,
  indexRowsSha256: digest,
  program: digest,
  observer: digest,
  vscode: text.optional(),
  extester: text.optional(),
  status: z.enum(statuses),
  cause: text,
  summary: text,
  files: z.record(
    z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/),
    digest,
  ),
  faults: z.array(text).optional(),
  pkg: text.optional(),
  direct: z.boolean().optional(),
  late: z.array(z.number()).optional(),
  real: z.array(z.number()).optional(),
  cancelAt: z.number().optional(),
  releaseAt: z.number().optional(),
  retryAt: z.number().optional(),
  afterCancel: z
    .object({ installed: z.boolean(), downloaded: z.boolean() })
    .optional(),
  retry: z.boolean().optional(),
  notice: z.string().max(600).optional(),
  unpaused: z.boolean().optional(),
  busy: z.boolean().optional(),
  repeat: z.boolean().optional(),
  installed: z.boolean().optional(),
  exits: z
    .array(
      z.object({
        child: z.int().positive(),
        code: z.int(),
        conflict: z.boolean(),
      }),
    )
    .min(1)
    .max(2)
    .optional(),
  collision: z
    .object({
      bytes: z.int().positive(),
      secondDone: z.number(),
      deleted: z.number(),
      firstDone: z.number(),
      checksumAttempt: z.literal(1).optional(),
    })
    .optional(),
  offers: z.array(z.boolean()).length(4).optional(),
  counts: z.array(z.int()).length(8).optional(),
  additional: digest.optional(),
});
const schema = z.object({
  batches: text,
  counts: z.record(z.enum(statuses), z.int().nonnegative()),
  conclusions: z.array(
    z.object({ id: z.enum(subjects), summary: text, runs: z.array(run) }),
  ),
  rows: z.array(row).min(1).max(60),
});
export type BoardData = z.infer<typeof schema>;
export type ReachRow = BoardData["rows"][number];

// This is a view of verified.json, not another judge. Never merge different
// summaries to make a missing control or independent reproduction appear.
export function checkBoard(data: unknown) {
  const result = schema.parse(data);
  const requested = batches(result.batches);
  const keys = requested.flatMap((b) => b.cases.map((id) => b.run + "-" + id));
  assert.deepEqual(
    result.rows.map((r) => r.run + "-" + r.id).sort(),
    keys.sort(),
    "批次与记录不一致",
  );
  for (const s of statuses)
    assert.equal(
      result.counts[s],
      result.rows.filter((r) => r.status === s).length,
      "原始状态计数不一致",
    );
  for (const r of result.rows) {
    const stable = r.version === "0.1.8",
      scan = r.id === "S061";
    assert.equal(
      r.url,
      "https://github.com/" + repository + "/actions/runs/" + r.run,
      "Actions 地址与批次不一致",
    );
    assert.ok(!stable || r.id === "S038");
    assert.equal(r.sha256, stable ? pinned.get("0.1.8") : betaDigest);
    assert.equal(r.ruyi, scan ? "0.54.0" : "0.55.0");
    assert.equal(r.ruyiDigest, scan ? oldDigest : stableDigest);
    const required = (...names: string[]) =>
      names.forEach((name) => assert.ok(r.files[name], "缺少摘要 " + name));
    required("report.json", "raw.log", "preflight.jsonl");
    if (r.status !== "not-run") required("P3-VERIFY-" + r.id + ".json.result");
    const screenshots = Object.keys(r.files).filter((f) => f.endsWith(".png"));
    for (const name of screenshots) {
      if (name === r.version + "-P3-VERIFY-" + r.id + ".png") continue;
      const match = /^(S\d{3})-[1-6]-([a-zA-Z]+)\.png$/.exec(name);
      assert.ok(
        match && match[1] === r.id && contract[r.id].actions.includes(match[2]),
        "截图与场景不符",
      );
    }
    const partial = r.status === "blocked" && r.cause === "终态未判定";
    if (partial)
      assert.ok(
        r.id === "S038" &&
          r.unpaused &&
          r.exits?.length === 2 &&
          r.exits.every((e) => e.code !== 0),
      );
    else if (r.status === "passed" || r.status === "failed") {
      assert.ok(r.faults && r.faults.length > 0 === (r.status === "failed"));
      assert.equal(
        r.cause,
        r.status === "passed" ? "真实界面通过" : "真实界面断言失败",
      );
    } else {
      assert.ok(!r.collision && !r.faults && !r.exits && !r.offers && !r.late);
      continue;
    }
    assert.ok(
      r.vscode &&
        r.extester &&
        screenshots.some((name) => name.startsWith(r.id + "-")),
      "缺少界面证据摘要",
    );
    required("calls.jsonl", "timing.jsonl");
    if (scan) {
      required("choices.jsonl");
      assert.ok(
        r.offers &&
          r.counts &&
          Object.keys(r.files).some((n) => n.endsWith("RuyiSDK.log")),
      );
      assert.equal(r.additional, stableDigest);
    } else if (r.id === "S035") {
      required("launches.log");
      assert.ok(
        r.pkg &&
          r.real &&
          r.late &&
          r.afterCancel &&
          r.cancelAt! < r.releaseAt! &&
          r.releaseAt! < r.retryAt!,
      );
    } else {
      assert.ok(
        r.pkg &&
          r.exits &&
          r.busy != null &&
          r.repeat != null &&
          r.unpaused != null,
      );
      r.exits.forEach((_, i) => required("install-" + (i + 1) + ".stderr"));
      assert.equal(r.installed == null, partial, "安装终态与原始状态不一致");
      if (r.collision) {
        const { firstDone, secondDone, deleted, checksumAttempt } = r.collision;
        const [before, after] =
          checksumAttempt === 1
            ? [firstDone, secondDone]
            : [secondDone, firstDone];
        assert.ok(
          r.unpaused &&
            r.exits.length === 2 &&
            r.exits.every((e) => e.code !== 0) &&
            before < deleted &&
            deleted < after,
          "缓存冲突时序或进程证据不符",
        );
      }
    }
  }
  assert.deepEqual(
    result.conclusions,
    findings(result.rows),
    "跨批次结论与证据不符",
  );
  return result;
}

// Only allow regular files beneath the fixed repository roots. Do not follow
// symlinks or junctions, including a link in the middle of an artifact path.
function directory(parts: string[]) {
  let dir = process.cwd();
  for (const part of parts) {
    dir = join(dir, part);
    if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  }
  return dir;
}
function cache(r: ReachRow) {
  const parts = ["reports", "p3-actions", r.run, "p3-verify-" + r.id];
  const base = directory(parts);
  if (!base) return;
  const dirs = fs.readdirSync(base).filter((n) => /^p1-ui-[\w-]+$/.test(n));
  if (dirs.length === 1) return directory([...parts, dirs[0]]);
}
function picture(file: string) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024 || stat.size < 45)
    return false;
  const bytes = fs.readFileSync(file);
  if (
    bytes.subarray(0, 16).toString("hex") !==
      "89504e470d0a1a0a0000000d49484452" ||
    bytes.subarray(-12).toString("hex") !== "0000000049454e44ae426082" ||
    !bytes.readUInt32BE(16) ||
    !bytes.readUInt32BE(20) ||
    bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 24000000
  )
    return false;
  return bytes;
}
// Only these manually reviewed bytes may carry the archived-review label.
const reviewedFiles = {
  "S035-cancelled.png":
    "cd9491a5c00d8dfaa64d6d2c61564e3c7590059bc2879ac94cf77ddb6cfd272a",
  "S035-pending.png":
    "c234df6c48553d4d780f36e8c70b922d27b5ff896a98b43fd1ed569cbbb3ef15",
  "S038-beta.png":
    "457cc4d7b5188c5689f559c6856338301377c367804c1ca68f02ea8d5300b837",
  "S038-conflict.png":
    "3c4751aa2c587750bf06705c3494b09408994fed2ad9388c4f002247ebba405a",
  "S038-live.png":
    "2d2dd51c935c0fde21f66c351a23e71fdf0e3834be8c60dd9b156744b2beb805",
  "S038-stable.png":
    "5437725ab83d52bd9f03726e719e78757da8538ff0632ad1176de556f1ea6b4a",
  "S061-late.png":
    "80d512a089c492d7a8f6647457eb30506e56ed02069c5459eac4cbf241c4695d",
  "S061-new.png":
    "be182d13892e07b34007929dbbf2723118bd7c648ddaf729d0dd31b3d9d9ce49",
  "S061-recheck.png":
    "ad737bf3f101fd35f7003bcf0141c86337601e357d77c513cac2df757498bf73",
};
export type Pictures = {
  images: Map<string, Buffer>;
  sources: Map<string, string>;
  missing: number;
  omitted: number;
};
// Identical PNGs can recur in separate runs. Keep the original selection for
// the historical archive and add reviewed terminal captures for the new pair.
const sampleFiles = {
  "S038-live-beta-end.png":
    "53ed25fb785dab0240ef3f584c2379bacd016b2f52d333b98f3dbc180518274e",
  "S038-live-stable-end.png":
    "d74053ce5f4bd4a763219e7591aa9d8dba32e8af9c6c5297f8ab8f2968abd2f9",
};
function collect(data: BoardData, archiveOnly: boolean, historical: boolean) {
  const dir = directory(archive.split("/"));
  const reviewed = new Map<string, Buffer>();
  const allowlist = historical
    ? reviewedFiles
    : { ...reviewedFiles, ...sampleFiles };
  const selected = new Set(Object.values(allowlist));
  if (dir)
    for (const [name, expected] of Object.entries(allowlist)) {
      const bytes = picture(join(dir, name));
      if (bytes && sha(bytes) === expected) reviewed.set(expected, bytes);
    }
  const out: Pictures = {
    images: new Map(),
    sources: new Map(),
    missing: 0,
    omitted: 0,
  };
  let total = 0;
  for (const r of data.rows) {
    const folder = archiveOnly ? undefined : cache(r);
    for (const [name, hash] of Object.entries(r.files)) {
      if (!name.endsWith(".png")) continue;
      const known = reviewed.get(hash);
      const raw = known || (folder ? picture(join(folder, name)) : undefined);
      let source = raw === undefined ? "缺少图片" : "图片校验失败";
      if (raw && sha(raw) === hash) {
        source = known ? "归档已核对" : "本地哈希一致";
        if (!out.images.has(hash)) {
          total += raw.length;
          assert.ok(
            total <= 64 * 1024 * 1024,
            "图片合计超过 64 MiB，请减少批次",
          );
          out.images.set(hash, raw);
        }
      } else if (raw === undefined && !selected.has(hash) && archiveOnly) {
        out.omitted++;
        source = "未收入归档";
      } else out.missing++;
      out.sources.set(pictureKey(r, name), source);
    }
  }
  return out;
}

export function buildBoard(input: string, output: string) {
  assert.ok(
    /\.html$/i.test(output) && resolve(input) !== resolve(output),
    "输出必须是独立 HTML",
  );
  const stat = fs.lstatSync(input);
  assert.ok(
    stat.isFile() && stat.size <= 2 * 1024 * 1024,
    "请输入有效的 verified.json",
  );
  const raw = fs.readFileSync(input);
  const data = checkBoard(JSON.parse(raw.toString("utf8")));
  const historical = resolve(input) === resolve(archive, "verified.json");
  const archiveOnly =
    historical || resolve(input) === resolve(archive, "probe.json");
  const pictures = collect(data, archiveOnly, historical);
  const html = renderBoard(data, pictures, sha(raw), archiveOnly);
  fs.mkdirSync(dirname(output), { recursive: true });
  const tmp = output + "." + randomUUID() + ".tmp";
  fs.writeFileSync(tmp, html, { flag: "wx" });
  fs.renameSync(tmp, output);
  return {
    rows: data.rows.length,
    batches: batches(data.batches).length,
    images: pictures.images.size,
    missing: pictures.missing,
    omitted: pictures.omitted,
  };
}
if (require.main === module) {
  try {
    const { values } = parseArgs({
      options: {
        archive: { type: "boolean" },
        sample: { type: "boolean" },
        out: { type: "string" },
      },
    });
    assert.ok(!(values.archive && values.sample), "请选择一份归档");
    const file = join(local, "verified.json");
    const archived =
      values.archive || !fs.lstatSync(file, { throwIfNoEntry: false });
    const input = values.sample
      ? join(archive, "probe.json")
      : archived
        ? join(archive, "verified.json")
        : file;
    const output =
      values.out ??
      join(
        local,
        values.sample
          ? "sample.html"
          : values.archive
            ? "archive.html"
            : "board.html",
      );
    const stats = buildBoard(input, output);
    console.log(input, "→", output, stats);
  } catch (error) {
    console.error("生成复验报告失败", String(error).slice(0, 350));
    process.exitCode = 2;
  }
}
