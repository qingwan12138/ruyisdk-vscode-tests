import fs from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import assert from "node:assert/strict";
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
} from "@vscode/test-electron";

const commit = "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7";
const upstream = "ruyisdk/ruyisdk-vscode-extension";
const release = "ruyisdk-vscode-extension-0.1.8.vsix";
const win = process.platform === "win32",
  vscode = "1.149.0",
  driver = "150.0.7871.124";
const read = (file: string) => fs.readFileSync(file, "utf8");
const json = (file: string) => JSON.parse(read(file));
const hash = (file: string) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const cache = resolve(".cache");
const cases = [
  {
    id: "PKG-271",
    steps: "点击 Search Packages，输入 qemu，展开 emulator",
    expected: "显示 qemu-user-riscv-upstream，提示为 Searching 'qemu'",
  },
  {
    id: "PKG-272",
    steps: "核对 CLI，清空搜索，确认分类，搜索 wlink，展开分类和包",
    expected: "board-util/wlink 可见，版本集合为 0.1.0、0.2.0",
  },
];
const host = {
  id: "HOST",
  steps: "隔离安装、列出、激活、检查命令并执行清除搜索",
  expected: "ID、路径、版本、语言、配置正确，搜索和清除命令已注册",
};

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "cases") {
    console.table(cases);
    return;
  }
  const { values: o } = parseArgs({
    args,
    options: {
      version: { type: "string" },
      commit: { type: "string" },
      case: { type: "string" },
    },
  });
  const old = o.version === "0.1.8" && o.commit === undefined;
  if (!old && !(o.commit === commit && o.version === undefined))
    throw Error("指定 --version 0.1.8 或 --commit " + commit);
  const selected =
    mode === "host"
      ? [host]
      : cases.filter((c) => o.case === undefined || o.case === c.id);
  if (
    !["host", "ui", "baseline"].includes(mode) ||
    !selected.length ||
    (o.case !== undefined && mode !== "ui")
  )
    throw Error("模式或用例错误");
  const version = old ? "0.1.8" : "0.1.8-beta.1";
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync("reports", { recursive: true });
  const out = fs.mkdtempSync(resolve("reports", version + "-" + mode + "-"));
  const dir = fs.mkdtempSync(join(tmpdir(), "p0-"));
  const log = join(out, "raw.log");
  fs.writeFileSync(log, "");
  const started = Date.now();
  const report: any = {
    mode,
    version,
    source: old ? release : commit,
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
    const vsix = join(cache, old ? release : commit + ".vsix");
    if (old)
      fetch(
        "https://github.com/" +
          upstream +
          "/releases/download/0.1.8/" +
          release,
        vsix,
        "4b2b7882481d00e4147d67fc675f6b82349f67d7481ae214f402a439ea95d223",
      );
    else {
      const archive = join(cache, commit + ".tar.gz");
      fetch(
        "https://codeload.github.com/" + upstream + "/tar.gz/" + commit,
        archive,
        "576d6c28c54f478819c79bfb58006260d8eaf98900385bdd11f2781cf4d61d4f",
      );
      if (!fs.existsSync(vsix + ".sha256")) {
        const src = join(dir, "src");
        fs.mkdirSync(src);
        run("tar", ["-xzf", archive, "--strip-components=1", "-C", src]);
        assert.equal(json(join(src, "package.json")).version, version);
        const npm = win ? "npm.cmd" : "npm";
        run(npm, ["ci", "--no-audit", "--no-fund"], src);
        run(npm, ["run", "package", "--", "--out", vsix], src);
        fs.writeFileSync(vsix + ".sha256", hash(vsix));
      }
      assert.equal(hash(vsix), read(vsix + ".sha256"));
    }
    report.sha256 = hash(vsix);
    const code = process.env.P0_CODE || (await downloadAndUnzipVSCode(vscode));
    const cli = resolveCliPathFromVSCodeExecutablePath(code);
    const profile = join(dir, "profile"),
      workspace = join(dir, "workspace"),
      extensions = join(dir, "extensions");
    const id = "ruyisdk.ruyisdk-vscode-extension";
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
    fs.writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
    fs.writeFileSync(
      join(out, "report.md"),
      "# RuyiSDK " +
        version +
        " · " +
        mode +
        "\n\n" +
        report.cases
          .map(
            (c: any) =>
              "## " +
              c.id +
              " · " +
              c.status +
              "\n\n操作　" +
              c.steps +
              "\n\n预期　" +
              c.expected +
              "\n\n实际　" +
              JSON.stringify(c.actual ?? c.error ?? report.error) +
              "\n\n" +
              (c.screenshot ? "[截图](" + c.screenshot + ")" : ""),
          )
          .join("\n\n") +
        "\n\n[原始日志](raw.log)\n\n完整记录\n\n~~~json\n" +
        JSON.stringify(report, null, 2) +
        "\n~~~\n",
    );
    console.log(
      "REPORT",
      out,
      report.cases.map((c: any) => [c.id, c.status]),
    );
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
