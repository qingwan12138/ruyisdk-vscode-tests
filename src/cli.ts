import { releaseChecks, runWithRetry } from "./limits";
import { runSuite } from "./progress";
import fs from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

import { parseArgs } from "node:util";
import assert from "node:assert/strict";
import { resolveCliPathFromVSCodeExecutablePath } from "@vscode/test-electron";

import { control, validate, prepare, hash, id } from "./target";
import { select, catalog } from "./catalog";
import { realPlatform, backend, verifyCalls, isolate } from "./ruyi";
import { finish, Blocked } from "./results";
import { resolveHost } from "./hostDownload";
import { identifyControl, wizardLanguage } from "./controls/contract";
import { focus } from "./reach/contract";
import { validateUI } from "./frontier/catalog";
import { selectIssue } from "./reach/original-contract";
import { decodeJob, recipes, originalHost, host } from "./explore/protocol";
const win = process.platform === "win32";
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
      backend: { type: "string", default: "fixture" },
      "ruyi-version": { type: "string" },
      vsix: { type: "string" },
      module: { type: "string" },
      version: { type: "string" },
      commit: { type: "string" },
      case: { type: "string" },
    },
  });
  if (
    !["real", "fixture"].includes(o.backend) ||
    (mode === "baseline" && o.backend !== "fixture") ||
    (o.backend === "fixture" && o["ruyi-version"] !== undefined)
  )
    throw Error("后端参数无效");
  if (
    ["cli", "offline", "recovery", "channels"].includes(mode) &&
    o.backend !== "real"
  )
    throw Error("cli、recovery、channels 和 offline 模式必须使用 real");
  validate(o, mode === "baseline");
  const front = validateUI(
    mode,
    o,
    process.env.P3_FRONTIER,
    !!(
      process.env.P3_JOB ||
      process.env.P3_AUTHORED ||
      process.env.P3_ORIGINAL ||
      process.env.P0_CODE
    ),
  );
  const frontier = front?.task;
  if (frontier)
    assert.ok(
      process.platform === frontier.platform &&
        process.arch === (frontier.platform === "linux" ? "x64" : "arm64"),
      "平台与测试前提不符",
    );
  const original = selectIssue(
    mode,
    o,
    process.env.P3_ORIGINAL,
    !!(process.env.P3_JOB || process.env.P3_AUTHORED || process.env.P0_CODE),
  );
  const exploration =
    original?.job ??
    (process.env.P3_JOB
      ? decodeJob(JSON.parse(process.env.P3_JOB))
      : undefined);
  const authored = process.env.P3_AUTHORED === "1";
  if (
    authored &&
    (exploration ||
      mode !== "ui" ||
      o.case !== "P3-AUTO-S042" ||
      o.version !== "0.1.9-beta.1" ||
      o.backend !== "real" ||
      o["ruyi-version"] !== "0.55.0" ||
      o.module ||
      o.commit ||
      o.vsix ||
      process.env.P0_CODE ||
      process.platform !== "linux" ||
      process.arch !== "x64" ||
      !/^VERSION_ID="24\.04"$/m.test(read("/etc/os-release")))
  )
    throw Error("隔离补丁仅允许指定版本和真实 Ubuntu 后端");
  const reach = focus(
    mode,
    o,
    !!(exploration || authored || process.env.P0_CODE),
  );
  if (
    reach &&
    (process.platform !== "linux" ||
      process.arch !== "x64" ||
      !/^VERSION_ID="24\.04"$/m.test(read("/etc/os-release")))
  )
    throw Error("定向复验需要 Ubuntu 24.04 x64");
  const sample = identifyControl(
    mode,
    o,
    !!(exploration || authored || process.env.P0_CODE),
  );
  if (sample && (process.platform !== "linux" || process.arch !== "x64"))
    throw Error("受控 UI 专项仅支持 Linux x64");
  const chain = authored
    ? {
        id: "P3-AUTO-S042",
        steps: ["查询索引", "匹配", "展开", "无匹配", "清除"],
        checks: "单分类命中不误报，未命中时为空，清除恢复 CLI 分类",
      }
    : (front ??
      original ??
      reach ??
      sample ??
      (exploration && recipes[exploration.recipe]));
  if (
    exploration &&
    (mode !== "ui" ||
      process.platform !== "linux" ||
      process.arch !== "x64" ||
      !/^ID=ubuntu$/m.test(read("/etc/os-release")) ||
      !/^VERSION_ID="24\.04"$/m.test(read("/etc/os-release")) ||
      o.version !== exploration.version ||
      o["ruyi-version"] !== exploration.cli ||
      o.case !== chain?.id ||
      o.backend !== "real" ||
      o.module ||
      o.commit ||
      o.vsix ||
      process.env.P0_CODE)
  )
    throw Error("探索环境或参数与批准的动作不一致");
  const minimum = frontier?.minimum;
  const vscode = minimum ? "1.88.0" : (exploration?.host ?? host),
    legacyHost = vscode === originalHost,
    driver = minimum ? "28.2.8" : legacyHost ? "42.8.1" : "150.0.7871.124";
  const selectedCases = () =>
    chain && chain.id.startsWith("P3-")
      ? [
          {
            id: chain.id,
            module: "explore",
            steps: chain.steps.join(" → "),
            expected: chain.checks,
            kind: "ui",
            backend: sample ? "fixture" : "real",
          },
        ]
      : select(mode, o).filter(
          (c) =>
            !(
              process.env.P1_CORE === "1" &&
              !o.case &&
              o.backend === "fixture" &&
              releaseChecks.includes(c.id)
            ),
        );
  if (mode === "setup" || mode === "offline") {
    if (mode === "setup" && o.backend !== "fixture")
      throw Error("启动场景需要 fixture");
    if (!o.case) {
      process.exitCode = Math.max(
        ...selectedCases().map(
          (c) =>
            spawnSync(
              process.execPath,
              [__filename, mode, ...args, "--case", c.id],
              { stdio: "inherit", windowsHide: true },
            ).status ?? 2,
        ),
      );
      return;
    }
  }
  const market = mode === "setup" && o.case === "SDK-01";
  const upgrade = mode === "upgrade";
  if (
    upgrade &&
    (o.backend !== "fixture" ||
      o.commit ||
      o.vsix ||
      (o.version && o.version !== "0.1.5"))
  )
    throw Error("升级场景仅支持固定历史版本");
  const chinese =
    wizardLanguage(sample?.id, process.env.P3_WIZARD_LOCALE) === "zh-cn" ||
    frontier?.locale === "zh-cn" ||
    upgrade ||
    (mode === "setup" && o.case === "SDK-02");
  const missing = mode === "setup" && o.case === "SDK-14";
  const locale = chinese ? "zh-cn" : "en";

  if (mode === "all") {
    if (o.case || (o.module && o.module !== "all"))
      throw Error("all 不接受筛选，请用指定入口");
    const statuses = (
      o.backend === "real"
        ? ["host", "ui", "offline", "recovery", "channels", "cli"]
        : ["host", "ui", "setup"]
    ).map(
      (kind) =>
        spawnSync(process.execPath, [__filename, kind, ...args], {
          stdio: "inherit",
          windowsHide: true,
        }).status ?? 2,
    );
    process.exitCode = Math.max(...statuses);
    return;
  }
  if (mode === "curl" && (o.commit !== control || o.backend !== "fixture"))
    throw Error("curl 历史对照仅允许固定提交和 fixture");
  let selected = selectedCases();
  if (mode === "ui" && selected.some((c) => /-(30[789]|31[0-3])$/.test(c.id))) {
    if (o.backend !== "real") throw Error("新增 Issue 用例要求真实后端");
    if (selected.length > 1) {
      process.exitCode = Math.max(
        ...selected.map(
          (c) =>
            spawnSync(
              process.execPath,
              [__filename, mode, ...args, "--case", c.id],
              { stdio: "inherit", windowsHide: true },
            ).status ?? 2,
        ),
      );
      return;
    }
  }
  if (
    process.env.P1_RELEASE_RETRY === "1" &&
    selected.some((c) => releaseChecks.includes(c.id))
  ) {
    process.exitCode = await runWithRetry(__filename, [mode, ...args]);
    return;
  }
  let progressExit = 0;
  if (selected.some((c) => c.id === "SDK-07")) {
    if (o.backend !== "fixture")
      throw Error("SDK-07 仅支持固定样本，真实进度使用 SDK-DOWNLOAD");
    // Version detection is cached by the extension. Keep the modern CLI in a separate profile.
    if (selected.length > 1) {
      progressExit =
        spawnSync(
          process.execPath,
          [__filename, mode, ...args, "--case", "SDK-07"],
          { stdio: "inherit", windowsHide: true },
        ).status ?? 2;
      selected = selected.filter((c) => c.id !== "SDK-07");
    }
  }
  const old = o.version === "0.1.8";
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync("reports", { recursive: true });
  const out = fs.mkdtempSync(resolve("reports", "p1-" + mode + "-"));
  // macOS /tmp is a symlink. Keep plugin host and Ruyi's resolved index under the same real root.
  const dir = fs.mkdtempSync(
    join(
      process.platform === "darwin" ? fs.realpathSync(tmpdir()) : tmpdir(),
      "p0-",
    ),
  );
  const log = join(out, "raw.log");
  fs.writeFileSync(log, "");
  const started = Date.now();
  const report: any = {
    mode,
    backend: o.backend,
    out,
    requested: o,
    attempt: Number(process.env.P1_ATTEMPT ?? 1),
    trial: Number(process.env.P3_TRIAL ?? 1),
    source: o.commit ?? o.vsix ?? o.version ?? "latest",
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    runner: process.env.ImageOS,
    run: process.env.GITHUB_RUN_ID,
    revision: process.env.GITHUB_SHA,
    fixture: o.backend === "fixture" ? "固定索引，模拟 Ruyi 0.45.0" : undefined,
    started: new Date().toISOString(),
    language: locale,
    expectedCode: vscode,
    frontier,
    exploration,
    original,
    ...(authored ? { generated: process.env.P3_SOURCE } : {}),
    log: "raw.log",
    cases: selected.map((c) => ({ ...c, status: "not-run" })),
  };
  function collect(status: number) {
    report.runnerExit = status;
    for (const c of report.cases) {
      const file = join(out, c.id + ".json.result");
      if (fs.existsSync(file))
        Object.assign(c, { durationMs: Date.now() - started }, json(file));
    }
    const incomplete = report.cases.filter(
      (c: any) =>
        !["passed", "failed"].includes(c.status) &&
        !(upgrade && c.id === "SDK-13" && c.status === "known-limit"),
    );
    if (incomplete.length)
      throw Error(
        incomplete
          .map(
            (c: any) =>
              c.id + " " + c.status + " " + (c.error ?? "检查 raw.log"),
          )
          .join("\n"),
      );
    report.exitCode = report.cases.some((c: any) => c.status === "failed")
      ? 1
      : 0;
    assert.equal(
      status,
      report.cases.filter((c: any) => c.status === "failed").length,
      "Mocha 退出码与实际失败数不同",
    );
  }
  function run(
    file: string,
    args: string[],
    cwd = process.cwd(),
    check = true,
    suiteTimeout?: number,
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
        timeout:
          suiteTimeout ??
          (mode === "cli"
            ? 1350000
            : mode === "ui" && o.backend === "real"
              ? 900000
              : 480000),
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
      throw Error(
        file +
          " exit " +
          result.status +
          " see raw.log " +
          result.stderr.slice(-280),
      );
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
    if (o.backend === "real") realPlatform(process.platform, process.arch);
    const tools = { dir, cache, fetch, run };
    if (mode === "cli") {
      console.log("准备真实 Ruyi CLI，更新索引");
      isolate(dir);
      const ctx = backend(tools, report, o["ruyi-version"] ?? "0.55.0");
      const workspace = join(dir, "workspace");
      fs.mkdirSync(workspace);
      Object.assign(report, {
        version: report.ruyi.version,
        source: report.ruyi.url,
      });
      process.env.P0 = JSON.stringify({ ...ctx, workspace, out, selected });
      collect(await runSuite(out));
      return;
    }
    const { vsix, info } = await prepare(
      upgrade ? { version: "0.1.5" } : o,
      tools,
    );
    const prior = minimum
      ? await prepare({ version: "0.1.8" }, tools)
      : undefined;
    if (prior) report.from = prior.info;
    const next = upgrade
      ? await prepare({ version: "0.1.6-beta.1" }, tools)
      : undefined;
    report.upgrade = next?.info;
    Object.assign(report, info);
    if (frontier && info.version === "0.1.9-beta.1")
      assert.equal(
        info.sha256,
        (await import("./reach/environment.js")).betaDigest,
      );
    const { version } = info;
    const code =
      process.env.P0_CODE ||
      (await resolveHost(vscode, (attempt) => {
        (report.hostAttempts ??= []).push(attempt);
        fs.appendFileSync(log, "vscode-host " + JSON.stringify(attempt) + "\n");
      }));
    const cli = resolveCliPathFromVSCodeExecutablePath(code);
    const profile = join(dir, chinese ? "settings" : "profile"),
      workspace = join(
        dir,
        frontier?.id === "S048"
          ? "含空格的长路径 真实解压目标 工作区 abcdefghijklmnopqrstuvwxyz"
          : "workspace",
      ),
      extensions = join(dir, "extensions");

    if (process.platform === "linux" || process.platform === "darwin")
      isolate(dir);
    if (o.backend === "real" && selected.some((c) => c.id === "NEWS-06")) {
      process.env.XDG_CACHE_HOME = join(dir, "home", "isolated-news-cache");
      fs.mkdirSync(process.env.XDG_CACHE_HOME, { recursive: true });
    }
    if (
      process.platform === "darwin" &&
      o.backend === "real" &&
      selected.some((c) => c.id === "NEWS-02")
    )
      delete process.env.XDG_CACHE_HOME;
    if (frontier?.id === "S019") delete process.env.XDG_CACHE_HOME;
    if (frontier?.id === "S020") {
      process.env.XDG_CACHE_HOME = join(dir, "home", "news-A");
      fs.mkdirSync(process.env.XDG_CACHE_HOME, { recursive: true });
    }
    report.preflightStarted = new Date().toISOString();
    const ctx = backend(tools, report, o["ruyi-version"] ?? "0.55.0");
    report.preflightCompleted = new Date().toISOString();
    if (reach)
      (await import("./reach/environment.js")).prepareProbe(
        reach.key,
        tools,
        ctx,
        report,
      );
    const { ruyi, expected } = ctx;
    for (const c of report.cases) {
      if (c.id === "PKG-271")
        c.expected =
          "显示 " + (expected.qemu ?? "CLI 缺少 qemu") + "，提示匹配 qemu";
      if (c.id === "PKG-272")
        c.expected =
          "board-util/wlink 版本 " + JSON.stringify(expected.versions);
    }
    const includes = (key: string) => selected.some((c) => c.id === key);
    const alt = join(dir, "alternate", "ruyi");
    if (o.backend === "fixture") {
      if (sample) {
        report.fixture =
          "模拟 Ruyi 0.55.0 和受控 CLI 响应，真实 VSIX 与 VS Code";
        report.ruyi.version = "0.55.0";
        fs.writeFileSync(
          join(dir, "fixtures", "boundary"),
          report.ruyi.version,
        );
      }
      if (includes("SDK-07")) {
        report.fixture =
          "固定索引，模拟 Ruyi 0.56.0，按实际安装参数输出 JSON 或 curl";
        report.ruyi.version = "0.56.0";
        fs.writeFileSync(
          join(dir, "fixtures", "boundary"),
          report.ruyi.version,
        );
      }
      if (includes("SDK-BOUNDARY"))
        fs.writeFileSync(join(dir, "fixtures", "boundary"), "0.50.0");
      if (includes("SDK-16"))
        fs.writeFileSync(join(dir, "fixtures", "prefixed"), "");
      if ((includes("SDK-11") || includes("SDK-06")) && !win) {
        fs.mkdirSync(join(dir, "alternate"));
        fs.writeFileSync(
          alt,
          "#!/bin/sh\nif [ \"$1\" = --version ]; then echo 'Ruyi 0.44.0'; else exit 2; fi\n",
          { mode: 0o755 },
        );
        process.env.PATH =
          join(dir, "fixtures") +
          ":" +
          join(dir, "alternate") +
          ":" +
          process.env.PATH;
      }
    }
    const channels = mode === "channels";
    const pip = join(dir, "python-env", "bin");
    if (channels) {
      fs.mkdirSync(join(dir, "alternate"));
      try {
        const python = process.env.pythonLocation
          ? join(process.env.pythonLocation, "bin/python3")
          : "/usr/bin/python3";
        run(python, ["--version"]);
        run(python, ["-m", "venv", join(dir, "python-env")]);
        run(join(pip, "python"), [
          "-m",
          "pip",
          "install",
          "--disable-pip-version-check",
          "https://files.pythonhosted.org/packages/8e/87/c7602782a492a03400886bb4f5892cbe6d922e088b98ddf2c4d23bbcbb39/ruyi-0.54.0-py3-none-any.whl#sha256=55a4bd9cf7a765022ca53a758af623a8ad87093ee9ec21ff8e3a92643dd73bec",
        ]);
        run(join(pip, "ruyi"), ["--version"]);
      } catch {
        throw new Blocked("PyPI 0.54.0 初始化失败，见 raw.log");
      }
      // Keep the two test channels in PATH even with a login shell that resets PATH.
      process.env.VSCODE_CLI = "1";
      process.env.PATH =
        pip + ":" + join(dir, "alternate") + ":" + process.env.PATH;
    }
    const welcomeStartup =
      includes("SDK-WELCOME") ||
      (includes("SDK-08") && process.env.SDK08_SKIP_WELCOME !== "1");
    if (includes("SDK-08") || includes("SDK-WELCOME"))
      report.welcomeStartup = welcomeStartup;
    const detect = frontier?.id === "S051";
    const realUpdate = frontier?.key === "S053-real";
    if (detect || realUpdate) {
      process.env.VSCODE_CLI = "1";
      process.env.PATH = join(dir, "trace") + ":" + process.env.PATH;
    }
    const settings = {
      "ruyi.ruyiPath":
        missing || detect ? "" : channels ? join(pip, "ruyi") : ruyi,
      "ruyi.quietRuyiPath": !includes("SDK-15"),
      "ruyi.checkForUpdates":
        realUpdate ||
        channels ||
        includes("SDK-BOUNDARY") ||
        includes("SDK-16") ||
        includes("SDK-06"),
      "ruyi.telemetry": false,
      "telemetry.telemetryLevel": "off",
      "extensions.autoUpdate": false,
      "extensions.autoCheckUpdates": false,
      "update.mode": "none",
      "workbench.startupEditor": welcomeStartup ? "welcomePage" : "none",
      "window.zoomLevel": -1,
      ...(frontier || includes("VENV-SYSROOT") || includes("VENV-02") || upgrade
        ? { "files.simpleDialog.enable": true }
        : {}),
      ...(frontier || includes("VENV-06")
        ? { "window.dialogStyle": "custom" }
        : {}),
      ...(frontier?.id === "S048" ? { "workbench.hover.delay": 500 } : {}),
      ...(frontier?.key === "S017-edge" ? { "workbench.colorTheme": "Default High Contrast" } : {}),
      ...(frontier?.minimum ? { "terminal.integrated.copyOnSelection": true } : {}),
      "chat.disableAIFeatures": true,
    };
    fs.mkdirSync(workspace);
    const compiler =
      process.platform === "darwin" && includes("VENV-02")
        ? "gnu-ruyisdk"
        : "gnu-plct-rv64ilp32-elf";
    let setupError: string | undefined;
    if (frontier && ["S007", "S008", "S023", "S025"].includes(frontier.id)) {
      try {
        run(ctx.binary, ["install", compiler], workspace, true, 680000);
        run(
          ctx.binary,
          [
            "venv",
            "--without-sysroot",
            "-t",
            compiler,
            "generic",
            frontier.id.startsWith("S02") ? "构建 环境" : "seed",
          ],
          workspace,
        );
      } catch (e) {
        setupError = String(e);
      }
    }
    if (minimum) {
      fs.mkdirSync(join(workspace, ".vscode"));
      fs.writeFileSync(
        join(workspace, ".vscode", "settings.json"),
        JSON.stringify({
          "ruyi.ruyiPath": ruyi,
          "editor.tabSize": 3,
          "ruyi.quietRuyiPath": true,
        }),
      );
    }
    const durationSetup = frontier?.id === "S039"
      ? (await import("./frontier/duration-data.js")).prepareDuration(dir, ctx.binary, out)
      : undefined;
    const newsSetup =
      frontier && ["S016", "S019", "S020"].includes(frontier.id)
        ? await require("./frontier/news-setup").newsSetup(frontier.id, {
            profile: join(dir, "settings"),
            workspace,
            out,
            binary: ctx.binary,
            dir,
          })
        : undefined;
    if (includes("VENV-309")) {
      try {
        for (const name of ["gnu-upstream", "gnu-milkv-milkv-duo-bin"])
          run(
            ctx.binary,
            ["install", "toolchain/" + name],
            workspace,
            true,
            720000,
          );
      } catch (error) {
        setupError = String(error);
      }
    }
    if (
      o.backend === "real" &&
      selected.some((c) =>
        [
          "VENV-02",
          "VENV-SYSROOT",
          "VENV-01",
          "VENV-03",
          "BUILD-307",
          "VENV-04",
          "VENV-06",
          "VENV-07",
        ].includes(c.id),
      )
    ) {
      try {
        run(ctx.binary, ["install", compiler], workspace);
        for (const name of ["seed", "sub/nested-env", "sub/deeper/too-deep"]) {
          fs.mkdirSync(join(workspace, name, ".."), { recursive: true });
          run(
            ctx.binary,
            ["venv", "--without-sysroot", "-t", compiler, "generic", name],
            workspace,
          );
        }
      } catch (e) {
        setupError = String(e);
      }
    }
    fs.mkdirSync(join(profile, "User"), { recursive: true });
    fs.writeFileSync(
      join(profile, "User/settings.json"),
      JSON.stringify(settings),
    );
    const flags = [
      "--user-data-dir=" + profile,
      "--extensions-dir=" + extensions,
      "--locale=" + locale,
    ];
    report.vscode = run(cli, [...flags, "--version"])
      .stdout.trim()
      .split(/\s/)[0];
    assert.equal(report.vscode, vscode);
    if (market) {
      assert.ok(
        !run(cli, [...flags, "--list-extensions"])
          .stdout.toLowerCase()
          .includes(id),
      );
      report.fixture = "Marketplace 外部查询，目标未安装，无 CLI 调用";
      report.installed = false;
    } else {
      run(cli, [
        ...flags,
        "--install-extension",
        prior?.vsix ?? vsix,
        "--force",
      ]);
      assert.ok(
        run(cli, [...flags, "--list-extensions", "--show-versions"])
          .stdout.toLowerCase()
          .split(/\r?\n/)
          .includes(id + "@" + (prior?.info.version ?? version)),
      );
      report.installed = id + "@" + (prior?.info.version ?? version);
    }
    if (chinese) {
      const langpack = "MS-CEINTL.vscode-language-pack-zh-hans";
      run(cli, [...flags, "--install-extension", langpack, "--force"]);
      report.langpack = run(cli, [
        ...flags,
        "--list-extensions",
        "--show-versions",
      ])
        .stdout.split(/\r?\n/)
        .find((line) =>
          line.toLowerCase().startsWith(langpack.toLowerCase() + "@"),
        );
      if (!report.langpack) throw new Blocked("缺少简体中文语言包");
    }
    const ui = mode !== "host";
    if (missing) {
      if (process.platform !== "linux")
        throw new Blocked("安装向导仅测试 Linux");
      if (
        process.env.PATH?.split(":").some((d) => fs.existsSync(join(d, "ruyi")))
      )
        throw new Blocked("PATH 已存在 Ruyi");
      const bin = join(dir, "failure-bin");
      fs.mkdirSync(bin);
      for (const cmd of ["python3", "pip", "pip3", "pipx"]) {
        fs.writeFileSync(
          join(bin, cmd),
          `#!/bin/sh
echo "$0 $*" >> "$TEST_RESOURCES/attempts"
echo INSTALLER_BLOCKED >&2
exit 1
`,
          { mode: 0o755 },
        );
      }
      const opener = join(bin, "xdg-open");
      fs.writeFileSync(
        opener,
        `#!/bin/sh
echo "$1" >> "$TEST_RESOURCES/opened"
[ "$1" = https://ruyisdk.org/en/docs/Package-Manager/installation ] || exit 1
# Selenium opens the captured URL after the UI assertion.
`,
        { mode: 0o755 },
      );
      process.env.BROWSER = opener;
      report.fixture = "无 Ruyi，隔离 PATH 模拟 pip/pipx 拒绝安装";
      process.env.PIP_NO_INDEX = "1";
      process.env.PATH = bin + ":" + process.env.PATH;
    }
    if (ui) {
      const armLinux = process.platform === "linux" && process.arch === "arm64";
      const platform = win
        ? "win64"
        : process.platform === "darwin"
          ? "mac-arm64"
          : armLinux
            ? "linux-arm64"
            : "linux64";
      const zip = join(cache, "driver-" + platform + "-" + driver + ".zip");
      fetch(
        legacyHost || minimum
          ? "https://github.com/electron/electron/releases/download/v" +
              driver +
              "/chromedriver-v" +
              driver +
              "-linux-x64.zip"
          : armLinux
            ? "https://github.com/electron/electron/releases/download/v43.0.0/chromedriver-v43.0.0-linux-arm64.zip"
            : "https://storage.googleapis.com/chrome-for-testing-public/" +
              driver +
              "/" +
              platform +
              "/chromedriver-" +
              platform +
              ".zip",
        zip,
        minimum
          ? "7558ee413f96f88b9b9ad5787dd433adcfaf56411fdf052826d39d204ebaba9d"
          : legacyHost
            ? "f8839cedadeae394dda47306a35ac156d15f6d0612af01c9d04ddfd51a5537c5"
            : armLinux
              ? "d27138c4de54fa77845596a7f887fad074a96968aad76c94bbf26c6e16713d26"
              : undefined,
      );
      const dest =
        armLinux || legacyHost || minimum
          ? join(dir, "chromedriver-" + platform)
          : dir;
      if (armLinux || legacyHost || minimum) fs.mkdirSync(dest);
      run(
        win ? "tar" : "unzip",
        win ? ["-xf", zip, "-C", dir] : ["-q", zip, "-d", dest],
      );
      report.driver = run(
        join(
          dir,
          "chromedriver-" + platform,
          win ? "chromedriver.exe" : "chromedriver",
        ),
        ["--version"],
      ).stdout.trim();
      if (minimum) assert.match(report.driver, /^ChromeDriver 120\./);
      else if (legacyHost) assert.match(report.driver, /^ChromeDriver 148\./);
      else if (armLinux) assert.match(report.driver, /^ChromeDriver 150\./);
      else assert.equal(report.driver.split(" ")[1], driver);
      report.extester = json(
        "node_modules/vscode-extension-tester/package.json",
      ).version;
      process.env.TEST_RESOURCES = dir;
      process.env.EXTENSIONS_FOLDER = extensions;
      delete process.env.EXTENSION_DEV_PATH;
    }
    process.env.P0 = JSON.stringify({
      out,
      locale,
      mode,
      id,
      version,
      code,
      profile: ui ? join(dir, "settings") : profile,
      extensions,
      workspace,
      vscode,
      ruyi,
      settings,
      expected,
      backend: o.backend,
      alt,
      cli,
      next: minimum ? { vsix, info } : next,
      frontier,
      frontierShell: frontier?.shell,
      durationSetup,
      newsSetup,
      welcomeStartup,
      ruyiVersion: report.ruyi?.version,
      original,
      binary: ctx.binary,
      compiler,
      setupError,
      calls: ctx.calls,
      selected,
    });

    const testArgs = ui
      ? [
          "node_modules/mocha/bin/mocha.js",
          "--fail-zero",
          "--timeout",
          frontier?.key === "S017-edge" ? "240000" : includes("NEWS-02") || includes("SDK-05") || frontier?.id === "X001" || realUpdate || frontier?.key === "S078-swap" ? "210000" : "120000",
          "dist/ui.test.js",
        ]
      : ["node_modules/@vscode/test-cli/out/bin.mjs", "--fail-zero"];
    let launcher =
      reach?.key === "S035"
        ? (await import("./reach/environment.js")).auditedLaunch(ctx, out)
        : [process.execPath];
    const restrictBash = includes("BUILD-307") || (frontier?.id === "S023" && frontier.shell === "sh");
    const offlineNews = frontier?.id === "S019" || frontier?.id === "S020" || frontier?.id === "X001" || frontier?.key === "S043-index" || frontier?.id === "S039";
    if (offlineNews && process.platform === "darwin") {
      launcher = [
        "/usr/bin/sandbox-exec",
        "-p",
        '(version 1) (allow default) (deny network-outbound (remote ip "*:*")) (allow network-outbound (remote ip "localhost:*"))',
        process.execPath,
      ];
    } else if (mode === "offline" || restrictBash || offlineNews) {
      if (process.env.GITHUB_ACTIONS !== "true" || !process.getuid?.())
        throw new Blocked(
          "此用例需要标准 Ubuntu Actions runner 的 systemd 隔离",
        );
      // Only create the ephemeral unit with elevated rights. Mocha, Code,
      // the VSIX and CLI run as the original unprivileged runner account.
      const keys = [
        "PATH",
        "HOME",
        "TMPDIR",
        "XDG_CACHE_HOME",
        "XDG_STATE_HOME",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XAUTHORITY",
        "DISPLAY",
        "TEST_RESOURCES",
        "EXTENSIONS_FOLDER",
        "P0",
        "LANG",
      ];
      launcher = [
        "sudo",
        "-n",
        "/usr/bin/systemd-run",
        "--wait",
        "--pipe",
        "--collect",
        ...(restrictBash
          ? [
              "--property=InaccessiblePaths=/usr/bin/bash",
              "--setenv=SHELL=/bin/sh",
            ]
          : ["--property=PrivateNetwork=yes"]),
        frontier?.id === "S039" ? "--property=RuntimeMaxSec=620" : "--property=RuntimeMaxSec=350",
        "--uid=" + process.getuid(),
        "--working-directory=" + process.cwd(),
        ...keys
          .filter((k) => process.env[k])
          .map((k) => "--setenv=" + k + "=" + process.env[k]),
        process.execPath,
      ];
    }
    report.launchStarted = new Date().toISOString();
    const test = run(
      launcher[0],
      [...launcher.slice(1), ...testArgs],
      process.cwd(),
      false,
      frontier
        ? 1_080_000
        : includes("SDK-DOWNLOAD") && selected.length > 1
          ? 1_300_000
          : undefined,
    );
    if (ui && fs.existsSync(join(dir, "chromedriver.log")))
      fs.copyFileSync(
        join(dir, "chromedriver.log"),
        join(out, "chromedriver.log"),
      );
    if (ui) {
      const logs = join(dir, "settings", "logs");
      if (fs.existsSync(logs)) {
        for (const rel of fs
          .readdirSync(logs, { recursive: true })
          .map(String)) {
          if (/ruyi.*\.log$/i.test(rel))
            fs.copyFileSync(
              join(logs, rel),
              join(out, rel.replace(/[\\/]/g, "-")),
            );
        }
      }
    }
    try {
      collect(test.status!);
      if (
        minimum &&
        report.cases[0].actual?.after?.installed === id + "@" + version
      )
        report.installed = id + "@" + version;
    } finally {
      if (missing || market) {
        assert.equal(read(ctx.calls), "");
        report.noRuyiCalls = true;
      } else verifyCalls(ctx, out, o.backend === "real");
    }
    if (upgrade)
      report.matched =
        report.exitCode === 0 &&
        ["passed", "known-limit"].includes(report.cases[0].status);
    if (mode === "curl") {
      report.matched =
        report.exitCode === 0 && report.cases[0].actual.reproduced === "#270";
      assert.ok(report.matched, "未复现 #270 的历史特征");
    }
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
    if (
      mode === "host" &&
      process.platform === "darwin" &&
      report.exitCode !== 0
    ) {
      const logs = join(dir, "profile", "logs");
      if (fs.existsSync(logs)) {
        for (const file of fs
          .readdirSync(logs, { recursive: true })
          .map(String)) {
          if (/(?:exthost|renderer|main|RuyiSDK)\.log$/i.test(file)) {
            fs.copyFileSync(
              join(logs, file),
              join(out, file.replaceAll("/", "-")),
            );
          }
        }
      }
    }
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
      report.matched && !report.cleanupError
        ? 0
        : Math.max(progressExit, report.exitCode);
    // An aborted Electron download can keep Node alive even after a retry
    // succeeded. Only guard the idle tail after cleanup and report writes.
    if (process.env.ImageOS && process.env.GITHUB_ACTIONS === "true") {
      setTimeout(() => {
        console.error(
          "Post-report resources:",
          process.getActiveResourcesInfo(),
        );
        process.exit(process.exitCode ?? 2);
      }, 15000).unref();
    }
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 2;
});
