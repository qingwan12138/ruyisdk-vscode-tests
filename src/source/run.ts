import fs from "node:fs";
import os from "node:os";
import { join, resolve } from "node:path";
import { runTests } from "@vscode/test-electron";
import { resolveHost } from "../hostDownload";
import {
  blobs,
  revisions,
  release,
  lint,
  translations,
  source,
} from "./reference";
import { syncTrial } from "./translation";
import { fixtures, fixtureIds } from "./fixtures";
import { gapTests, gapsPlan, gapModules, edgePlan, edgeModules } from "./gaps";
import { record, results, tally, Trial } from "./records";
import { host } from "../explore/protocol";
import { sha } from "../planner/input";

async function inHost(extra: boolean, edges: boolean) {
  const root = fs.mkdtempSync(join(os.tmpdir(), "p3-fixture-"));
  const file = join(root, "observations.json");
  try {
    const ext = join(root, "test-extension");
    fs.mkdirSync(ext);
    fs.writeFileSync(
      join(ext, "package.json"),
      JSON.stringify({
        name: "p3-checked-source",
        version: "1.0.0",
        publisher: "p3-tests",
        engines: { vscode: "^1.88.0" },
      }),
    );
    const vscodeExecutablePath = await resolveHost(host, (attempt) =>
      console.log("vscode-host", JSON.stringify(attempt)),
    );
    const status = await runTests({
      version: host,
      vscodeExecutablePath,
      extensionDevelopmentPath: ext,
      extensionTestsPath: join(__dirname, "host.js"),
      extensionTestsEnv: {
        P3_FIXTURE_OUTPUT: file,
        P3_GAP_TESTS: edges ? "2" : extra ? "1" : "0",
      },
      launchArgs: [
        "--user-data-dir=" + join(root, "data"),
        "--extensions-dir=" + join(root, "extensions"),
        "--locale=en",
        "--disable-extensions",
        "--disable-workspace-trust",
        "--disable-telemetry",
        "--disable-gpu",
        "--skip-welcome",
        "--skip-release-notes",
      ],
    });
    if (fs.existsSync(file + ".error"))
      throw Error(
        "测试宿主执行异常 " + fs.readFileSync(file + ".error", "utf8"),
      );
    if (status !== 0 || !fs.existsSync(file))
      throw Error("测试宿主缺少证据，退出 " + status);
    const report = JSON.parse(fs.readFileSync(file, "utf8")) as ReturnType<
      typeof results
    >;
    const found = Object.entries(report.blobs);
    if (
      found.length !== (edges ? edgeModules : extra ? gapModules : 11) ||
      !found.every(
        ([file, digest]) =>
          file.startsWith(revisions.target + ":") &&
          sha(source(file.split(":")[1])) === digest,
      )
    )
      throw Error("宿主源文件证据与固定提交不符");
    if (report.rows.some((r) => r.layer !== "host-fixture"))
      throw Error("宿主测试层次不符");
    return report;
  } finally {
    fs.rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 500,
    });
  }
}

export const expected: Record<string, number> = {
  S002: 1,
  S003: 1,
  S004: 1,
  S005: 4,
  S006: 1,
  S021: 3,
  S028: 3,
  S029: 7,
  S030: 4,
  S031: 10,
  S032: 3,
  S035: 1,
  S036: 5,
  S040: 1,
  S041: 4,
  S047: 2,
};
export function missing(rows: Trial[], plan = expected) {
  return Object.entries(plan)
    .filter(([id, count]) => {
      const group = rows.filter((r) => r.id === id);
      return (
        group.length !== count ||
        new Set(group.map((t) => t.variant)).size !== count
      );
    })
    .map(([id]) => id);
}
async function main() {
  const args = process.argv.slice(2);
  if (
    (args.includes("--edges") && args.includes("--gaps")) ||
    args.some((x) => !["--host", "--gaps", "--edges"].includes(x)) ||
    new Set(args).size !== args.length
  )
    throw Error("用法 npm run p3:sources [-- --host --gaps|--edges]");
  const useHost = args.includes("--host");
  const edges = args.includes("--edges"),
    extra = edges || args.includes("--gaps"),
    plan = edges ? edgePlan : extra ? gapsPlan : expected;
  const dir = resolve(
    "reports/p3-source",
    (useHost ? "vscode" : "local") + (edges ? "-edges" : extra ? "-gaps" : ""),
  );
  fs.mkdirSync(dir, { recursive: true });
  const rows: Trial[] = [];
  let runtime = "未启动";
  const filename = join(dir, "results.json");
  const save = (complete = false) => {
    const data = {
      schema: 1,
      complete,
      run: process.env.GITHUB_RUN_ID,
      commit: process.env.GITHUB_SHA,
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      at: new Date().toISOString(),
      revisions,
      runtime,
      planned: plan,
      missing: missing(rows, plan),
      counts: tally(rows),
      blobs,
      rows,
    };
    fs.writeFileSync(filename, JSON.stringify(data, null, 2) + "\n");
  };
  save();
  if (!extra) {
    for (const [id, name, fn] of [
      ["S002", "版本与工具链", release],
      ["S003", "检查规则范围", lint],
      ["S006", "双语资源结构与重点语义", translations],
    ] as const) {
      rows.push(await record(id, name, "static", fn));
      save();
    }
    for (const mode of [
      "add",
      "keep",
      "only-extra",
      "default",
      "delete",
    ] as const) {
      rows.push(
        await record(mode === "add" ? "S004" : "S005", mode, "tool", (e) =>
          syncTrial(source("tools/sync-l10n.js"), mode, e),
        ),
      );
      save();
    }
  }
  try {
    const report = useHost
      ? await inHost(extra, edges)
      : await (extra ? gapTests : fixtures)(
          (s, ...args) => s.replace(/\{(\d+)\}/g, (_, n) => args[+n]),
          undefined,
          edges,
        );
    runtime = report.runtime;
    rows.push(...report.rows);
  } catch (err) {
    for (const id of extra ? Object.keys(plan) : fixtureIds) {
      rows.push(
        await record(
          id,
          "宿主启动或证据收集",
          useHost ? "host-fixture" : "node-fixture",
          () => {
            throw err;
          },
        ),
      );
    }
  }
  const absent = missing(rows, plan);
  save(!absent.length);
  const summary = [
    "# P3 上游源码专项",
    "",
    "上游提交 " +
      revisions.target +
      " · " +
      process.platform +
      " " +
      process.arch +
      " · " +
      runtime,
    "",
    "静态检查、真实翻译工具和受控模块输入分别统计。未安装被测 VSIX，未运行真实 Ruyi。边界样本失败须进一步核实真实可达性。",
    "",
    "用例变体 " +
      rows.length +
      " · " +
      JSON.stringify(tally(rows)) +
      " · 缺少完整记录 " +
      (absent.join(", ") || "无"),
    "",
    "|场景|变体|层次|结果|证据|",
    "|---|---|---|---|---|",
    ...rows.map(
      (r, i) =>
        "|" +
        [
          r.id,
          r.variant,
          r.layer,
          r.status,
          "[" + i + ".json](" + i + ".json)",
        ].join("|") +
        "|",
    ),
    "",
    extra
      ? "命令的进程响应和交互为受控输入。安装、更新命令和网络访问全部使用替身，不访问本机软件管理器。"
      : "S005 的 keep 是原始条件，only-extra、default 和 delete 是额外对照。S006 不覆盖所有译文的人类语义审校。S032 仅检验在给定请求序列下的进度跟踪器。",
    "",
  ];
  rows.forEach((r, i) =>
    fs.writeFileSync(join(dir, i + ".json"), JSON.stringify(r, null, 2) + "\n"),
  );
  fs.writeFileSync(join(dir, "summary.md"), summary.join("\n"));
  console.log(summary.join("\n"));
  if (absent.length || rows.some((r) => r.status !== "pass"))
    process.exitCode = 1;
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 2;
  });
