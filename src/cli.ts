import fs from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

import { parseArgs } from "node:util";
import assert from "node:assert/strict";
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
} from "@vscode/test-electron";

import { validate, prepare, hash, id } from "./target";
import { select, catalog } from "./catalog";
import { finish, Blocked } from "./results";
const win = process.platform === "win32",
  vscode = "1.149.0",
  driver = "150.0.7871.124";
const read = (file: string) => fs.readFileSync(file, "utf8");
const json = (file: string) => JSON.parse(read(file));
const cache = resolve(".cache");
async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "cases") {
    console.table(catalog);
    return;
  }
  const { values: o } = parseArgs({
    args,
    options: {
      vsix: { type: "string" },
      module: { type: "string" },
      version: { type: "string" },
      commit: { type: "string" },
      case: { type: "string" },
    },
  });
  validate(o, mode === "baseline");
  if (mode === "all") {
    if (o.case || (o.module && o.module !== "all"))
      throw Error("all 不接受筛选，请用指定入口");
    const statuses = ["host", "ui"].map(
      (kind) =>
        spawnSync(process.execPath, [__filename, kind, ...args], {
          stdio: "inherit",
          windowsHide: true,
        }).status ?? 2,
    );
    process.exitCode = Math.max(...statuses);
    return;
  }
  const selected = select(mode, o);
  const old = o.version === "0.1.8";
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync("reports", { recursive: true });
  const out = fs.mkdtempSync(resolve("reports", "p1-" + mode + "-"));
  const dir = fs.mkdtempSync(join(tmpdir(), "p0-"));
  const log = join(out, "raw.log");
  fs.writeFileSync(log, "");
  const started = Date.now();
  const report: any = {
    mode,
    backend: "fixture",
    requested: o,
    source: o.commit ?? o.vsix ?? o.version ?? "latest",
    node: process.version,
    platform: process.platform,
    fixture: "固定索引，模拟 Ruyi 0.45.0",
    started: new Date().toISOString(),
    language: "en",
    expectedCode: vscode,
    log: "raw.log",
    cases: selected.map((c) => ({ ...c, status: "not-run" })),
  };
  function run(
    file: string,
    args: string[],
    cwd = process.cwd(),
    check = true,
  ) {
    const cmd = win && file.endsWith(".cmd");
    if (cmd && [file, ...args].some((a) => /["%\r\n]/.test(a)))
      throw Error("不支持的 Windows 路径");
    const result = spawnSync(
      cmd ? [file, ...args].map((a) => '"' + a + '"').join(" ") : file,
      cmd ? [] : args,
      {
        cwd,
        shell: cmd,
        encoding: "utf8",
        windowsHide: true,
        timeout: 480000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    fs.appendFileSync(
      log,
      [file, ...args].join(" ") +
        "\n" +
        (result.stdout || "") +
        (result.stderr || "") +
        "\nexit=" +
        result.status +
        "\n",
    );
    if (result.error) throw result.error;
    if (result.status === null || (check && result.status !== 0))
      throw Error(file + " exit " + result.status + " see raw.log");
    return result;
  }
  function fetch(url: string, file: string, digest?: string) {
    if (!fs.existsSync(file)) {
      run("curl", [
        "-fsSL",
        "--retry",
        "3",
        "--max-time",
        "240",
        "-o",
        file + ".part",
        url,
      ]);
      fs.renameSync(file + ".part", file);
    }
    if (digest) assert.equal(hash(file), digest, file + " SHA-256");
  }
  try {
    assert.equal(process.version, "v24.22.1");
    const tools = { dir, cache, fetch, run };
    const { vsix, info } = await prepare(o, tools);
    Object.assign(report, info);
    const { version } = info;
    const code = process.env.P0_CODE || (await downloadAndUnzipVSCode(vscode));
    const cli = resolveCliPathFromVSCodeExecutablePath(code);
    const profile = join(dir, "profile"),
      workspace = join(dir, "workspace"),
      extensions = join(dir, "extensions");

    const fixture = join(dir, "fixtures");
    fs.cpSync("fixtures", fixture, { recursive: true });
    const ruyi = join(fixture, win ? "ruyi.exe" : "ruyi");
    if (win)
      run(
        join(
          process.env.SystemRoot!,
          "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
        ),
        ["/out:" + ruyi, join(fixture, "launcher.cs")],
      );
    else fs.chmodSync(ruyi, 0o755);
    const pre = run(ruyi, [
      "--porcelain",
      "list",
      "--name-contains",
      "wlink",
    ]).stdout.trim();
    report.preflight = pre;
    const pkg = JSON.parse(pre);
    assert.equal(pkg.ty, "pkglistoutput-v1");
    assert.equal(pkg.category + "/" + pkg.name, "board-util/wlink", "数据错误");
    assert.deepEqual(
      pkg.vers.map((v: any) => v.semver).sort(),
      ["0.1.0", "0.2.0"],
      "数据错误",
    );
    fs.truncateSync(join(fixture, "calls.jsonl"));
    const settings = {
      "ruyi.ruyiPath": ruyi,
      "ruyi.quietRuyiPath": true,
      "ruyi.checkForUpdates": false,
      "ruyi.telemetry": false,
      "telemetry.telemetryLevel": "off",
      "extensions.autoUpdate": false,
      "extensions.autoCheckUpdates": false,
      "update.mode": "none",
      "workbench.startupEditor": "none",
      "window.zoomLevel": -1,
      "chat.disableAIFeatures": true,
    };
    fs.mkdirSync(workspace);
    fs.mkdirSync(join(profile, "User"), { recursive: true });
    fs.writeFileSync(
      join(profile, "User/settings.json"),
      JSON.stringify(settings),
    );
    const flags = [
      "--user-data-dir=" + profile,
      "--extensions-dir=" + extensions,
      "--locale=en",
    ];
    report.vscode = run(cli, [...flags, "--version"])
      .stdout.trim()
      .split(/\s/)[0];
    assert.equal(report.vscode, vscode);
    run(cli, [...flags, "--install-extension", vsix, "--force"]);
    assert.ok(
      run(cli, [...flags, "--list-extensions", "--show-versions"])
        .stdout.toLowerCase()
        .split(/\r?\n/)
        .includes(id + "@" + version),
    );
    report.installed = id + "@" + version;
    const ui = mode !== "host";
    if (ui) {
      const platform = win ? "win64" : "linux64";
      const zip = join(cache, win ? "driver.zip" : "linux-driver.zip");
      fetch(
        "https://storage.googleapis.com/chrome-for-testing-public/" +
          driver +
          "/" +
          platform +
          "/chromedriver-" +
          platform +
          ".zip",
        zip,
      );
      run(
        win ? "tar" : "unzip",
        win ? ["-xf", zip, "-C", dir] : ["-q", zip, "-d", dir],
      );
      report.driver = run(
        join(
          dir,
          "chromedriver-" + platform,
          win ? "chromedriver.exe" : "chromedriver",
        ),
        ["--version"],
      ).stdout.trim();
      assert.equal(report.driver.split(" ")[1], driver);
      report.extester = json(
        "node_modules/vscode-extension-tester/package.json",
      ).version;
      process.env.TEST_RESOURCES = dir;
      process.env.EXTENSIONS_FOLDER = extensions;
      delete process.env.EXTENSION_DEV_PATH;
    }
    process.env.P0 = JSON.stringify({
      out,
      id,
      version,
      code,
      profile,
      extensions,
      workspace,
      vscode,
      ruyi,
      settings,
      selected,
    });
    const testStart = Date.now();
    const test = run(
      process.execPath,
      ui
        ? [
            "node_modules/mocha/bin/mocha.js",
            "--fail-zero",
            "--timeout",
            "120000",
            "dist/ui.test.js",
          ]
        : ["node_modules/@vscode/test-cli/out/bin.mjs", "--fail-zero"],
      process.cwd(),
      false,
    );
    report.runnerExit = test.status;
    for (const c of report.cases) {
      const file = join(out, c.id + ".json.result");
      if (fs.existsSync(file))
        Object.assign(c, { durationMs: Date.now() - testStart }, json(file));
    }
    const calls = read(join(fixture, "calls.jsonl"));
    fs.writeFileSync(join(out, "calls.jsonl"), calls);
    assert.ok(
      calls
        .split(/\r?\n/)
        .filter(Boolean)
        .some((l) => jsonCall(l, fixture)),
      "插件未调用样本 list",
    );
    if (ui) {
      if (fs.existsSync(join(dir, "chromedriver.log")))
        fs.copyFileSync(
          join(dir, "chromedriver.log"),
          join(out, "chromedriver.log"),
        );
    }
    assert.ok(
      report.cases.every((c: any) => ["passed", "failed"].includes(c.status)),
      "未执行或运行异常",
    );
    report.exitCode = report.cases.some((c: any) => c.status === "failed")
      ? 1
      : 0;
    assert.equal(
      test.status,
      report.cases.filter((c: any) => c.status === "failed").length,
      "Mocha 退出码与实际失败数不同",
    );
    if (mode === "baseline") {
      const [q, b] = report.cases;
      for (const c of report.cases)
        assert.ok(fs.statSync(join(out, c.screenshot)).size > 1000);
      assert.ok(fs.statSync(join(out, b.actual.unfiltered)).size > 1000);
      assert.equal(report.exitCode, old ? 1 : 0);
      if (old) {
        assert.equal(q.signature, "#271");
        assert.equal(b.signature, "#272");
      }
      report.matched = true;
    }
  } catch (e) {
    fs.appendFileSync(log, String(e) + "\n");
    report.error = String(e);
    report.failureKind =
      e instanceof Blocked
        ? "blocked"
        : (report.cases.find((c: any) =>
            ["script", "environment", "blocked"].includes(c.status),
          )?.status ?? "environment");
    if (e instanceof Blocked)
      for (const c of report.cases)
        if (c.status === "not-run")
          Object.assign(c, { status: "blocked", error: String(e) });
    report.exitCode = 2;
    console.error(e);
  } finally {
    // On Windows Electron helpers can still hold the profile after WebDriver quits.
    try {
      await fs.promises.rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 8,
        retryDelay: 250,
      });
    } catch (error) {
      report.cleanupError = String(error);
      report.exitCode = 2;
      fs.appendFileSync(log, "Cleanup: " + String(error) + "\n");
      console.error(error);
    }
    report.durationMs = Date.now() - started;
    finish(report, out);
    process.exitCode =
      report.matched && !report.cleanupError ? 0 : report.exitCode;
  }
}
function jsonCall(line: string, dir: string) {
  const { script, args } = JSON.parse(line);
  return (
    script === join(dir, "ruyi") &&
    args[0] === "--porcelain" &&
    args[1] === "list"
  );
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 2;
});
