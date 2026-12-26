import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import fs from "node:fs";
import { join, resolve } from "node:path";
import { runTests } from "@vscode/test-electron";
import { resolveHost } from "../hostDownload";
import { host } from "../explore/protocol";
import { isolate } from "../ruyi";
import {
  revision,
  virtual,
  phases,
  verifyUpdateHost,
} from "./update-host-proof";

function freePort() {
  return new Promise<number>((ok, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      server.close(() => {
        if (!addr || typeof addr === "string")
          fail(Error("独立测试端口不可用"));
        else ok(addr.port);
      });
    });
  });
}

async function main() {
  const out = resolve("reports/update-host");
  fs.mkdirSync(out, { recursive: true });
  if (fs.realpathSync(out) !== out || fs.readdirSync(out).length)
    throw Error("要求空白独立输出目录");
  const r: any = {
    id: "S053",
    session: randomBytes(6).toString("hex"),
    run: process.env.GITHUB_RUN_ID,
    commit: process.env.GITHUB_SHA,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    mode: "host-ui",
    backend: "fixture",
    scope: "lab",
    source: revision,
    boundary:
      "真实微软 VS Code 测试宿主与原生通知、状态栏、选择器，固定 beta.1 管理与更新模块。模拟文件发现、版本、发行响应、进程和刷新，未安装 VSIX，未操作真实 Ruyi 或安装程序。",
    host,
    hostAttempts: [],
    platform: process.platform,
    arch: process.arch,
    cleaned: false,
    status: "blocked",
    reason: "",
  };
  const save = () =>
    fs.writeFileSync(
      join(out, "results.json"),
      JSON.stringify(r, null, 2) + "\n",
    );
  let root = "",
    identity: fs.Stats | undefined;
  save();
  try {
    if (
      process.platform !== "linux" ||
      process.arch !== "x64" ||
      !process.getuid?.() ||
      process.getuid() !== process.geteuid?.() ||
      process.env.GITHUB_ACTIONS !== "true" ||
      !/^[\:]\d+(\.\d+)?$/.test(process.env.DISPLAY ?? "") ||
      process.argv.length !== 2
    )
      throw Error("仅允许隔离的普通用户 Linux x64 Actions Xvfb 宿主");
    if (fs.existsSync(virtual)) throw Error("模拟路径与实际文件重叠");
    root = fs.mkdtempSync("/tmp/p3-s053-");
    const checkRoot = () => {
      const s = fs.lstatSync(root);
      if (
        !/^\/tmp\/p3-s053-[A-Za-z0-9]{6}$/.test(root) ||
        fs.realpathSync(root) !== root ||
        !s.isDirectory() ||
        (s.mode & 0o777) !== 0o700 ||
        s.uid !== process.getuid?.() ||
        (identity && (identity.dev !== s.dev || identity.ino !== s.ino))
      )
        throw Error("测试临时目录不安全");
      return s;
    };
    identity = checkRoot();
    for (const k of Object.keys(process.env))
      if (!["DISPLAY", "XAUTHORITY"].includes(k)) delete process.env[k];
    Object.assign(process.env, {
      PATH: "/usr/bin:/bin",
      LANG: "C.UTF-8",
      LC_ALL: "C.UTF-8",
      CI: "true",
    });
    isolate(root);
    const code = await resolveHost(host, (attempt) => {
      r.hostAttempts.push(attempt);
      save();
    });
    const extension = join(root, "s053-test"),
      profile = join(root, "profile");
    fs.mkdirSync(extension);
    fs.writeFileSync(
      join(extension, "package.json"),
      JSON.stringify({
        name: "s053-host",
        publisher: "p3-tests",
        version: "1.0.0",
        displayName: "S053 Controlled Update",
        engines: { vscode: "^1.88.0" },
        contributes: {
          configuration: {
            title: "S053 fixture settings",
            properties: {
              "ruyi.ruyiPath": { type: "string", default: "" },
              "ruyi.checkForUpdates": { type: "boolean", default: false },
            },
          },
        },
      }),
      { flag: "wx" },
    );
    fs.mkdirSync(join(profile, "User"), { recursive: true });
    fs.writeFileSync(
      join(profile, "User/settings.json"),
      JSON.stringify({
        "workbench.startupEditor": "none",
        "workbench.tips.enabled": false,
        "window.restoreWindows": "none",
        "window.zoomLevel": 0,
        "update.mode": "none",
        "extensions.autoUpdate": false,
        "extensions.autoCheckUpdates": false,
        "extensions.ignoreRecommendations": true,
        "telemetry.telemetryLevel": "off",
        "workbench.colorTheme": "Default Light Modern",
        "ruyi.ruyiPath": virtual,
        "ruyi.checkForUpdates": true,
      }),
      { flag: "wx" },
    );
    const port = String(await freePort());
    r.exit = await runTests({
      vscodeExecutablePath: code,
      extensionDevelopmentPath: extension,
      extensionTestsPath: join(__dirname, "update-host-entry.js"),
      extensionTestsEnv: {
        S053_SESSION: r.session,
        S053_OUT: out,
        S053_PROFILE: profile,
        S053_PORT: port,
      },
      launchArgs: [
        "--user-data-dir=" + profile,
        "--extensions-dir=" + join(root, "extensions"),
        "--locale=en",
        "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=" + port,
      ],
    });
    if (r.exit !== 0) throw Error("扩展测试宿主异常退出");
    r.actual = JSON.parse(fs.readFileSync(join(out, "host.json"), "utf8"));
    assert.equal(r.actual.session, r.session);
    if (!["blocked", "failed", "script", "passed"].includes(r.actual.status))
      throw Error("无法识别实验回执");
    for (const frame of r.actual.frames) {
      if (!phases.some((key) => frame.file === key + ".png"))
        throw Error("拒绝未知截图文件");
      const path = join(out, frame.file);
      if (!fs.lstatSync(path).isFile() || fs.realpathSync(path) !== path)
        throw Error("截图缺失或被替换");
      const bytes = fs.readFileSync(path);
      if (
        bytes.length < 1500 ||
        bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
        createHash("sha256").update(bytes).digest("hex") !== frame.sha256
      )
        throw Error("截图摘要不一致");
    }
    r.status = r.actual.status;
    r.reason = r.actual.reason;
  } catch (e) {
    r.status = "blocked";
    r.reason = String(e).slice(0, 450);
  } finally {
    try {
      if (root && identity) {
        const now = fs.lstatSync(root);
        if (
          !/^\/tmp\/p3-s053-[a-zA-Z0-9]{6}$/.test(root) ||
          fs.realpathSync(root) !== root ||
          !now.isDirectory() ||
          now.uid !== process.getuid?.() ||
          now.ino !== identity.ino ||
          now.dev !== identity.dev
        )
          throw Error("临时目录归属已变化，拒绝清理");
        fs.rmSync(root, { recursive: true, force: false, maxRetries: 3 });
        r.cleaned = !fs.existsSync(root);
        if (!r.cleaned) throw Error("清理失败");
      }
      if (r.status === "passed") verifyUpdateHost(r);
    } catch (e) {
      if (r.status !== "failed") r.status = "script";
      r.reason += " " + String(e).slice(0, 450);
    }
    save();
    console.log(r.id, r.status, r.reason);
    process.exitCode =
      r.status === "passed" ? 0 : r.status === "failed" ? 1 : 2;
  }
}
if (require.main === module) void main();
