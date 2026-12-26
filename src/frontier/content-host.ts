import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  resolveCliPathFromVSCodeExecutablePath,
  runTests,
} from "@vscode/test-electron";
import { host } from "../explore/protocol";
import { resolveHost, type HostAttempt } from "../hostDownload";
import { isolate } from "../ruyi";
import { revisions } from "../source/reference";
import {
  inspectBatch,
  languages,
  type MarkerTrial,
} from "./content-host-judge";

async function freePort() {
  const server = createServer();
  await new Promise<void>((ok, fail) =>
    server.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  const a = server.address();
  await new Promise<void>((done) => server.close(() => done()));
  if (!a || typeof a === "string") throw Error("无法分配宿主端口");
  return a.port;
}

async function main() {
  const out = resolve("reports/content-host");
  fs.mkdirSync(out, { recursive: true });
  const session = randomBytes(6).toString("hex");
  const info = {
    schema: 1,
    id: "S018",
    session,
    scope:
      "受控上游源码、事件和剪贴板拒绝，真实 VS Code 扩展宿主直接转呈错误。未安装被测 VSIX，不代表系统剪贴板权限故障。",
    source: revisions.target,
    host,
    platform: process.platform,
    arch: process.arch,
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    commit: process.env.GITHUB_SHA,
    hostAttempts: [] as HostAttempt[],
    starts: [] as {
      locale: string;
      language: string;
      version: string;
      file: string;
      restartForLanguage: boolean;
      observations: number;
    }[],
    langpack: "",
  };
  const rows: MarkerTrial[] = [],
    failures: string[] = [];
  function save() {
    const summary = inspectBatch(rows, failures);
    fs.writeFileSync(
      join(out, "results.json"),
      JSON.stringify({ ...info, ...summary }, null, 2),
    );
    return summary;
  }
  save();
  let root = "";
  try {
    if (
      process.platform !== "linux" ||
      process.env.GITHUB_ACTIONS !== "true" ||
      !/^:\d+(?:\.\d+)?$/.test(process.env.DISPLAY ?? "")
    )
      throw Error("仅允许 Actions 隔离 Linux Xvfb 宿主截图");
    // test-electron inherits process.env. This standalone CLI never forwards
    // checkout credentials, API keys or hosted runner service variables.
    const keep = [
      "PATH",
      "DISPLAY",
      "XAUTHORITY",
      "LANG",
      "LC_ALL",
      "HOME",
      "USER",
      "LOGNAME",
      "SHELL",
      "CI",
    ];
    for (const key of Object.keys(process.env))
      if (!keep.includes(key)) delete process.env[key];
    root = fs.mkdtempSync(join(tmpdir(), "p3-s018-"));
    isolate(root);
    const binary = await resolveHost(host, (attempt) => {
      info.hostAttempts.push(attempt);
      save();
    });
    const cli = resolveCliPathFromVSCodeExecutablePath(binary);
    const extension = join(root, "relay");
    fs.mkdirSync(extension);
    fs.writeFileSync(
      join(extension, "package.json"),
      JSON.stringify({
        name: "clipboard-relay",
        displayName: "S018 Controlled Relay",
        publisher: "p3-tests",
        version: "1.0.0",
        engines: { vscode: "^1.88.0" },
      }),
    );
    for (const locale of languages) {
      let stage = "准备";
      try {
        const profile = join(root, locale, "profile");
        const settings = join(profile, "User/settings.json");
        fs.mkdirSync(dirname(settings), { recursive: true });
        fs.writeFileSync(
          settings,
          JSON.stringify({
            "workbench.startupEditor": "none",
            "workbench.tips.enabled": false,
            "window.restoreWindows": "none",
            "window.zoomLevel": 0,
            "update.mode": "none",
            "extensions.autoUpdate": false,
            "telemetry.telemetryLevel": "off",
            "workbench.colorTheme": "Default Light Modern",
          }),
        );
        const flags = [
          "--user-data-dir=" + profile,
          "--extensions-dir=" + join(root, locale, "extensions"),
          "--locale=" + locale,
        ];
        if (locale === "zh-cn") {
          stage = "安装和核对中文语言包";
          const id = "MS-CEINTL.vscode-language-pack-zh-hans";
          const call = (...args: string[]) =>
            execFileSync(cli, [...flags, ...args], {
              timeout: 120000,
              encoding: "utf8",
              stdio: "pipe",
            });
          call("--install-extension", id, "--force");
          info.langpack =
            call("--list-extensions", "--show-versions")
              .split(/\r?\n/)
              .find((s) =>
                s.toLowerCase().startsWith(id.toLowerCase() + "@"),
              ) ?? "";
          if (!info.langpack) throw Error("未安装简体中文语言包");
        }
        stage = "启动 test-electron";
        for (const start of ["1", "2"]) {
          const port = await freePort();
          const code = await runTests({
            vscodeExecutablePath: binary,
            extensionDevelopmentPath: extension,
            extensionTestsPath: join(__dirname, "content-host-entry.js"),
            extensionTestsEnv: {
              S018_LOCALE: locale,
              S018_OUT: out,
              S018_SESSION: session,
              S018_PORT: String(port),
              S018_PROFILE: profile,
              S018_START: start,
            },
            launchArgs: [
              ...flags,
              "--disable-telemetry",
              "--disable-gpu",
              "--remote-debugging-address=127.0.0.1",
              "--remote-debugging-port=" + port,
            ],
          });
          if (code !== 0) throw Error(locale + " 宿主退出 " + code);
          const file = locale + "-start-" + start + ".json";
          const current = JSON.parse(fs.readFileSync(join(out, file), "utf8"));
          if (
            current.session !== session ||
            current.start !== start ||
            current.locale !== locale ||
            current.version !== host
          )
            throw Error("语言启动记录不匹配");
          info.starts.push({
            file,
            locale,
            language: current.language,
            version: current.version,
            restartForLanguage: current.restartForLanguage,
            observations: current.rows.length,
          });
          save();
          if (
            start === "1" &&
            locale === "zh-cn" &&
            current.language === "en" &&
            current.restartForLanguage === true &&
            !current.rows.length &&
            !current.failures.length
          ) {
            stage = "中文语言包已注册后首次重启";
            continue;
          }
          fs.copyFileSync(join(out, file), join(out, locale + ".json"));
          break;
        }
      } catch (err) {
        failures.push(
          locale +
            " " +
            stage +
            "失败 " +
            ((err as NodeJS.ErrnoException).code ?? (err as Error).name) +
            "，请查阅本次日志和分语言记录",
        );
      }
      try {
        const recorded = JSON.parse(
          fs.readFileSync(join(out, locale + ".json"), "utf8"),
        );
        if (
          recorded.session !== session ||
          recorded.locale !== locale ||
          recorded.language !== locale ||
          recorded.version !== host
        )
          throw Error("实际宿主、语言或批次不匹配");
        failures.push(...recorded.failures);
        for (const row of recorded.rows as MarkerTrial[]) {
          if (
            row.locale !== locale ||
            row.marker !== "S018 " + locale + " " + row.entry + " " + session
          )
            throw Error("本轮窗口标记与分语言记录不符");
          for (const [stage, image] of [
            ["before", row.before],
            ["error", row.after],
          ] as const) {
            if (
              image.file !== locale + "-" + row.entry + "-" + stage + ".png" ||
              !/^(?:en|zh-cn)-(?:board|home|news)-(?:before|error)\.png$/.test(
                image.file,
              ) ||
              createHash("sha256")
                .update(fs.readFileSync(join(out, image.file)))
                .digest("hex") !== image.sha256
            )
              throw Error("截图缺失或摘要不符");
          }
          rows.push(row);
        }
      } catch (err) {
        failures.push(locale + " 无法验证本轮结果 " + (err as Error).message);
      }
      save();
    }
  } catch (err) {
    failures.push((err as Error).message);
  } finally {
    const { status, counts } = save();
    console.log("S018 controlled relay", status, counts, failures);
    if (status !== "passed") process.exitCode = 1;
    if (root) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (require.main === module) void main();
