import assert from "node:assert/strict";
import fs from "node:fs";
import { join, dirname } from "node:path";
import type { backend } from "../ruyi";
import { hash, Tools, pinned } from "../target";
import { sha } from "../planner/input";
import { program } from "./plan";
import type { subject } from "./contract";

export const stableDigest =
  "27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292";
export const oldDigest =
  "8c5aa27a46fa7b65642c578bd6590a2f5310fe90db7841dbab135aea9ef3ef6e";
export const betaDigest =
  "394668711cc02c47f568e20c57f369e5f94e53eea021dbf7c5eda46543300115";
export function prepareProbe(
  id: subject,
  t: Tools,
  ctx: ReturnType<typeof backend>,
  report: any,
) {
  assert.equal(
    report.sha256,
    report.version === "0.1.8" ? pinned.get("0.1.8") : betaDigest,
  );
  assert.equal(report.ruyi.sha256, id === "S061" ? oldDigest : stableDigest);
  const root = dirname(ctx.ruyi);
  const candidate = program().find((x) => x.id === id)!;
  const unpaused = process.env.VERIFY_LIVE === "1";
  if (unpaused)
    assert.ok(
      id === "S038" &&
        ["0.1.9-beta.1", "0.1.8"].includes(report.version) &&
        process.env.VERIFY_SHARED === "1",
    );
  const spec = { id, binary: ctx.binary, out: report.out, unpaused };
  fs.writeFileSync(join(root, "reach.json"), JSON.stringify(spec), {
    flag: "wx",
  });
  fs.renameSync(ctx.ruyi, join(root, "normal"));
  const python = fs
    .readFileSync("src/reach/observe.py", "utf8")
    .replaceAll("\r\n", "\n");
  fs.writeFileSync(ctx.ruyi, python, { flag: "wx", mode: 0o755 });
  report.reach = {
    id,
    hash: sha(candidate.typescript),
    ops: candidate.ops,
    observer: sha(python),
    unpaused,
  };
  if (id === "S061") {
    // Only the monitored old installation is initially on PATH. No host installation changes.
    process.env.VSCODE_CLI = "1";
    process.env.PATH = root + ":" + process.env.PATH;
    const next = join(t.cache, "ruyi-0.55.0.amd64");
    t.fetch(
      "https://github.com/ruyisdk/ruyi/releases/download/0.55.0/ruyi-0.55.0.amd64",
      next,
      stableDigest,
    );
    // Ruyi uses argv[0] to distinguish the CLI from its toolchain mux.
    fs.mkdirSync(join(root, "staged"));
    const staged = join(root, "staged", "ruyi");
    fs.copyFileSync(next, staged, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(staged, 0o755);
    assert.equal(hash(staged), stableDigest);
    const version = t.run(staged, ["--version"]).stdout.trim();
    assert.ok(version.split(/\s+/).includes("0.55.0"));
    report.reach.additional = { version, sha256: hash(staged) };
  }
}
export function auditedLaunch(ctx: ReturnType<typeof backend>, out: string) {
  // Track the extension's CLI shim and the official CLI, never environment contents.
  return [
    "strace",
    "-f",
    "-qq",
    "-ttt",
    "-s",
    "300",
    "-e",
    "trace=execve,execveat",
    "-e",
    "signal=none",
    "-P",
    ctx.ruyi,
    "-P",
    ctx.binary,
    "-o",
    join(out, "launches.log"),
    process.execPath,
  ];
}
