import fs from "node:fs";
import { createRequire } from "node:module";
import { join, resolve, dirname, delimiter } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";
import { sha } from "../planner/input";
import { decline } from "./contracts";

const pkg = resolve("tools/source-check");
const translation = "首行 {0}\\n中间一行\\n末行 D:\\ruyi\\libs";
const key = "Three lines with {0}";
const extra = "Old text kept at operator request";
type Reply = { prompt: RegExp; input: string };
async function execute(node: string, dir: string, answers: Reply[]) {
  const env: NodeJS.ProcessEnv = {
    PATH: dirname(node) + delimiter + process.env.PATH,
    HOME: dir,
    USERPROFILE: dir,
    TMP: dir,
    TEMP: dir,
    TMPDIR: dir,
    npm_config_offline: "true",
    npm_config_ignore_scripts: "true",
    npm_config_update_notifier: "false",
    npm_config_loglevel: "error",
    npm_config_audit: "false",
    npm_config_fund: "false",
    npm_config_cache: join(dir, ".npm"),
    npm_config_userconfig: join(dir, "local.npmrc"),
  };
  for (const k of [
    "SystemRoot",
    "ComSpec",
    "PATHEXT",
    "WINDIR",
    "LANG",
    "LC_ALL",
  ])
    if (process.env[k]) env[k] = process.env[k];
  const script = join(dir, "tools", "sync-l10n.js");
  let trace = "",
    i = 0,
    from = 0;
  const child = spawn(node, [script], {
    cwd: dir,
    env,
    stdio: "pipe",
    windowsHide: true,
    shell: false,
    timeout: 50000,
  });
  child.stdin.on("error", () => {});
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (s) => {
    trace += s;
    const item = answers[i];
    if (item && item.prompt.test(trace.slice(from))) {
      from = trace.length;
      trace += "[输入] " + item.input + "\n";
      i++;
      child.stdin.write(item.input + "\n");
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (s) => {
    trace += s;
  });
  const status = await new Promise<number | null>((ok, bad) => {
    child.once("error", bad);
    child.once("close", ok);
  });
  const log = trace.split(dir).join("<isolated>").split(pkg).join("<tools>");
  if (status !== 0 || i !== answers.length)
    throw Error(
      "翻译命令未完成，退出 " +
        status +
        "，已交互 " +
        i +
        "。" +
        log.slice(-460),
    );
  return log;
}
export type Mode = "add" | "keep" | "only-extra" | "delete" | "default";
export async function syncTrial(
  script: string,
  mode: Mode,
  a: Record<string, any>,
) {
  const hasExtra = mode !== "add";
  const missing = mode === "add" || mode === "keep";
  const node = process.env.P3_NODE22 || process.execPath;
  const version = execFileSync(node, ["--version"], {
    windowsHide: true,
    encoding: "utf8",
  }).trim();
  if (version !== "v22.12.0")
    throw Error("请指定 P3_NODE22 指向 Node.js 22.12.0");
  const dev = JSON.parse(
    fs.readFileSync(
      join(pkg, "node_modules", "@vscode", "l10n-dev", "package.json"),
      "utf8",
    ),
  ).version;
  assert.equal(dev, "0.0.35");
  const dir = fs.mkdtempSync(join(pkg, ".trial-"));
  a.node = version;
  a.exporter = dev;
  a.script = sha(script);
  try {
    for (const name of ["src", "l10n", "tools"]) fs.mkdirSync(join(dir, name));
    const path = join(dir, "l10n", "bundle.l10n.zh-cn.json");
    fs.writeFileSync(join(dir, "tools", "sync-l10n.js"), script);
    fs.writeFileSync(
      join(dir, "local.npmrc"),
      "offline=true\nignore-scripts=true\n",
    );
    fs.writeFileSync(
      join(dir, "src", "sample.ts"),
      "import * as vscode from 'vscode'\nvscode.l10n.t('Existing text')\nvscode.l10n.t('" +
        key +
        "', 'Demo')\n",
    );
    const expected = translation.replaceAll("\\n", "\n");
    a.before = {
      "Existing text": "已有译文",
      ...(!missing ? { [key]: expected } : {}),
      ...(hasExtra ? { [extra]: "请保留我 {0}" } : {}),
    };
    fs.writeFileSync(path, JSON.stringify(a.before, null, 2) + "\n");
    a.mode = mode;
    a.log = await execute(node, dir, [
      ...(hasExtra
        ? [
            {
              prompt: /Delete extra entries from zh-cn file\? \[n\]:\s*$/,
              input: mode === "delete" ? "y" : mode === "default" ? "" : "n",
            },
          ]
        : []),
      ...(missing
        ? [
            {
              prompt:
                /Missing key: Three lines with \{0}[\s\S]*\[Three lines with \{0}\]:\s*$/,
              input: translation,
            },
          ]
        : []),
    ]);
    a.after = JSON.parse(fs.readFileSync(path, "utf8"));
    a.exported = JSON.parse(
      fs.readFileSync(join(dir, "l10n", "bundle.l10n.json"), "utf8"),
    );
    assert.deepEqual(Object.keys(a.exported).sort(), ["Existing text", key]);
    assert.equal(a.after["Existing text"], "已有译文");
    if (mode === "delete") {
      assert.match(a.log, /Deleted:.*1 extra entry/);
      assert.deepStrictEqual(a.after, {
        "Existing text": "已有译文",
        [key]: expected,
      });
    } else if (hasExtra) {
      assert.match(a.log, /Kept extra entries without deleting them/);
      if (missing) decline(a.before, a.after, key, expected);
      else
        assert.deepStrictEqual(
          a.after,
          a.before,
          "没有缺失译文时拒绝删除也应保留所有原始键值",
        );
    } else {
      assert.equal(a.after[key], expected);
      assert.equal(a.after[key].split("\n").length, 3);
      const l10n = createRequire(join(pkg, "package.json"))("@vscode/l10n");
      l10n.config({ contents: a.after });
      a.preview = l10n.t(key, "示例").split("\n");
      assert.deepStrictEqual(a.preview, [
        "首行 示例",
        "中间一行",
        "末行 D:\\ruyi\\libs",
      ]);
      const before = fs.readFileSync(path, "utf8");
      a.replay = await execute(node, dir, []);
      assert.match(a.replay, /All keys are synchronized/);
      assert.equal(fs.readFileSync(path, "utf8"), before);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
