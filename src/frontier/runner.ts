import fs from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { save } from "../planner/run";
import { details, selection, cliVersion } from "./catalog";
import { category } from "../results";
import { hash } from "../target";
import { blobs, revisions } from "../source/reference";

async function control(key: string) {
  const d = details(key),
    actual: any = {},
    at = Date.now();
  let status = "passed",
    error;
  try {
    if (key === "S024")
      await (await import("./build-control.js")).buildControl(key, actual);
    else if (key === "S053")
      await (await import("./update.js")).deferredUpdate(actual);
    else await (await import("./content.js")).contentControl(key, actual);
    if (!Object.keys(actual).length) throw Error("受控测试缺少观察结果");
  } catch (e) {
    status = e instanceof assert.AssertionError ? "failed" : category(e);
    error = String(e).split("\n")[0].slice(0, 320);
  }
  return {
    task: d,
    actual,
    status,
    error,
    ms: Date.now() - at,
    blobs: { ...blobs },
  };
}
async function main() {
  const keys = process.argv.slice(2);
  assert.equal(keys.length, 1);
  const group = selection(keys[0]);
  assert.equal(group.length, 1);
  const { name } = group[0];
  assert.ok(
    !process.env.GH_TOKEN && !process.env.GITHUB_TOKEN,
    "禁止携带凭据启动",
  );
  const out = "reports/p3-frontier";
  fs.mkdirSync(out, { recursive: true });
  const rows: any[] = [];
  const report = {
    schema: 1,
    keys: keys[0],
    name,
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    commit: process.env.GITHUB_SHA,
    branch: process.env.GITHUB_REF_NAME,
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    revisions,
    rows,
  };
  const checkpoint = () => save(join(out, "front.json"), report);
  checkpoint();
  if (name === "controls") {
    for (const key of keys[0].split(",")) {
      const row = await control(key);
      rows.push(row);
      checkpoint();
      console.log(key, row.status, row.error ?? "");
    }
  } else {
    const d = details(name);
    const res = spawnSync(
      process.execPath,
      [
        "dist/cli.js",
        "ui",
        "--case",
        "P3-FRONT-" + d.id,
        "--version",
        d.version,
        "--backend",
        "real",
        "--ruyi-version",
        cliVersion(name),
      ],
      {
        env: { ...process.env, P3_FRONTIER: d.key },
        stdio: "inherit",
        timeout: 1_510_000,
      },
    );
    if (res.error) throw res.error;
    const dirs = fs
      .readdirSync("reports")
      .filter((d) => /^p1-ui-[\w-]+$/.test(d));
    assert.equal(dirs.length, 1, "每个真实任务只允许一个独立输出");
    const file = join("reports", dirs[0], "report.json");
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.deepEqual(raw.frontier, d);
    assert.equal(raw.exitCode, res.status);
    assert.equal(raw.cases.length, 1);
    const c = raw.cases[0];
    rows.push({
      task: d,
      status: c.status,
      code: res.status,
      dir: dirs[0],
      sha256: hash(file),
      error: c.error ?? raw.error,
    });
    checkpoint();
  }
  const md =
    [
      "## P3 增量测试 · " + name,
      "",
      "|编号|检查|层次|首轮原始状态|",
      "|---|---|---|---|",
      ...rows.map(
        (r) =>
          "|" +
          r.task.key +
          "|" +
          r.task.title +
          "|" +
          (name === "controls"
            ? "固定源码 · 受控输入"
            : "真实 VSIX + Ruyi · UI") +
          "|" +
          r.status +
          "|",
      ),
    ].join("\n") + "\n";
  fs.writeFileSync(join(out, "summary.md"), md);
  console.log(md);
  process.exitCode = rows.some((r) => !["passed", "failed"].includes(r.status))
    ? 2
    : rows.some((r) => r.status === "failed" || r.code)
      ? 1
      : 0;
}
if (require.main === module)
  main().catch((e) => {
    console.error(String(e).slice(0, 400));
    process.exitCode = 2;
  });
