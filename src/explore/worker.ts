import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { verifySlot, enroll, start, scopes } from "./queue";
import { recipes } from "./protocol";
import { verifyBundle, fromDisk } from "./bundle";
import { save } from "../planner/run";
import type { Slot } from "./queue";

export function writeMatrix(slots: Slot[]) {
  const data = JSON.stringify({
    include: slots.map((s) => ({ spec: verifySlot(s) })),
  });
  if (!process.env.GITHUB_OUTPUT) console.log(data);
  else
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      "matrix=" + data + "\ncount=" + slots.length + "\n",
    );
}
export function invoke(s: Slot) {
  const item = verifySlot(s);
  const { job } = item;
  const id = recipes[job.recipe].id;
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (
      /TOKEN|SECRET|PASSWORD|_KEY$|^ACTIONS_|^GH_|^OPENAI_|^P3_API/.test(name)
    )
      delete env[name];
  assert.ok(
    process.env.GITHUB_ACTIONS === "true" &&
      process.platform === "linux" &&
      process.arch === "x64" &&
      /^VERSION_ID="24\.04"$/m.test(readFileSync("/etc/os-release", "utf8")),
  );
  mkdirSync("reports", { recursive: true });
  save("reports/slot.json", {
    slot: item,
    run: env.GITHUB_RUN_ID,
    revision: env.GITHUB_SHA,
    attempt: env.GITHUB_RUN_ATTEMPT,
  });
  const args = [
    "-a",
    "-s",
    "-screen 0 1600x1000x24",
    process.execPath,
    "dist/cli.js",
    "ui",
    "--case",
    id,
    "--version",
    job.version,
    "--ruyi-version",
    job.cli,
    "--backend",
    "real",
  ];
  const r = spawnSync("xvfb-run", args, {
    env: { ...env, P1_RELEASE_CACHE: "1", P3_JOB: JSON.stringify(job) },
    stdio: "inherit",
    timeout: 1600000,
  });
  process.exitCode = r.status ?? 2;
}
if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === "prepare") {
    const scope = scopes.parse(process.env.P3_SCOPE);
    const b = verifyBundle(fromDisk());
    const slots = start(enroll(b, scope), scope === "probe");
    writeMatrix(slots);
  } else if (cmd === "run" || cmd === "check") {
    const s = verifySlot(JSON.parse(process.env.P3_SLOT!));
    if (cmd === "run") invoke(s);
    else console.log(s.id, s.job.recipe, recipes[s.job.recipe].id);
  } else throw Error("非法入口");
}
