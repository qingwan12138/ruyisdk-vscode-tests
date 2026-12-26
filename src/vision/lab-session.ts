import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import {
  VSBrowser,
  ReleaseQuality,
  WebView,
  By,
  Key,
} from "vscode-extension-tester";
import { resolveHost } from "../hostDownload";
import { host } from "../explore/protocol";
import { installSite } from "./site";
import { hidden } from "./lab-win";

export const win = process.platform === "win32";
export const output = resolve(
  win ? ".cache/lab-local/reports/p3-vision" : "reports/p3-vision",
);
const driverVersion = "150.0.7871.124";
export type Lab = { driver: VSBrowser["driver"]; handle: string; root: string };
type Event = {
  event: string;
  at: number;
  theme?: number;
  zoom?: number;
  version?: string;
  sample?: string;
  key?: string;
  opened?: string;
  visible?: boolean;
  active?: boolean;
};
export function events(root: string): Event[] {
  const file = join(root, "observations.jsonl");
  return fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
}
function isolate(root: string) {
  // This is an independent test process. Neither the host nor the extension
  // inherits CI credentials, user profiles, debug ports or a global VS Code.
  for (const key of Object.keys(process.env)) {
    if (
      !/^(?:PATH|PATHEXT|ComSpec|windir|SystemRoot|SystemDrive|PROGRAMFILES(?:\(x86\))?|ProgramW6432|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|DISPLAY|XAUTHORITY|LANG|LC_ALL|TZ|USER|USERNAME)$/i.test(
        key,
      )
    )
      delete process.env[key];
  }
  const dir = (name: string) => {
    const d = join(root, name);
    fs.mkdirSync(d, { mode: 0o700 });
    return d;
  };
  const home = dir("home"),
    tmp = dir("tmp");
  Object.assign(process.env, {
    HOME: home,
    USERPROFILE: home,
    TMP: tmp,
    TEMP: tmp,
    TMPDIR: tmp,
    APPDATA: dir("appdata"),
    LOCALAPPDATA: dir("local"),
    XDG_CONFIG_HOME: dir("config"),
    XDG_CACHE_HOME: dir("cache"),
    XDG_DATA_HOME: dir("data"),
    XDG_RUNTIME_DIR: dir("run"),
    TEST_RESOURCES: root,
    EXTENSIONS_FOLDER: dir("extensions"),
    EXTESTER_HIDDEN_WINDOW: String(win),
    SE_OFFLINE: "true",
    SE_AVOID_STATS: "true",
    NO_PROXY: "localhost,127.0.0.1,::1",
  });
  installSite(root);
  return dir("workspace");
}
async function download(root: string) {
  const driverZip = win
    ? resolve(".cache/driver.zip")
    : join(root, "driver.zip");
  const platform = win ? "win64" : "linux64";
  const program = join(
    root,
    "chromedriver-" + platform,
    win ? "chromedriver.exe" : "chromedriver",
  );
  // Windows smoke runs use the previously cached tools only. Linux is the
  // authoritative UI test, with a real window and an isolated X display.
  const code = win
    ? resolve(".vscode-test/vscode-win32-x64-archive-" + host + "/Code.exe")
    : await resolveHost(host, (x) => console.log("VS Code", x));
  assert.ok(fs.statSync(code).isFile(), "VS Code host");
  const run = (cmd: string, args: string[]) =>
    execFileSync(cmd, args, {
      windowsHide: true,
      timeout: 260000,
      encoding: "utf8",
    });
  if (win)
    run("tar", [
      "-xf",
      driverZip,
      "-C",
      root,
      "chromedriver-win64/chromedriver.exe",
    ]);
  else {
    run("curl", [
      "-fsSL",
      "--retry",
      "2",
      "--max-time",
      "100",
      "-o",
      driverZip,
      "https://storage.googleapis.com/chrome-for-testing-public/" +
        driverVersion +
        "/linux64/chromedriver-linux64.zip",
    ]);
    run("unzip", [
      "-q",
      driverZip,
      "chromedriver-linux64/chromedriver",
      "-d",
      root,
    ]);
    fs.chmodSync(program, 0o700);
  }
  assert.equal(run(program, ["--version"]).trim().split(" ")[1], driverVersion);
  return code;
}
export async function enter(lab: Lab) {
  const d = lab.driver;
  await d.switchTo().defaultContent();
  assert.equal(await d.getWindowHandle(), lab.handle, "wrong window");
  if (win) {
    for (const selector of ["iframe.webview", "iframe#active-frame"]) {
      const frame = await d.wait(
        async () => (await d.findElements(By.css(selector)))[0] || false,
        14000,
        "no hidden " + selector,
      );
      await d.switchTo().frame(frame);
    }
  } else await new WebView().switchToFrame(14000);
  await d.wait(
    async () =>
      Boolean(
        (
          await d.findElements(
            By.css('main#stage[aria-label="P3 offline preview"]'),
          )
        ).length,
      ),
    8000,
    "missing isolated preview",
  );
}
export async function session(work: (lab: Lab) => Promise<void>) {
  assert.ok(
    process.arch === "x64" &&
      (win || (process.platform === "linux" && !!process.env.DISPLAY)),
    "only isolated Windows or Linux/Xvfb on x64",
  );
  const base = fs.realpathSync.native(tmpdir()),
    root = fs.mkdtempSync(join(base, "p3-vis-"));
  let browser: VSBrowser | undefined;
  try {
    const workspace = isolate(root),
      code = await download(root);
    const settings = {
      "workbench.colorTheme": "Default Light Modern",
      "window.zoomLevel": 0,
      "workbench.startupEditor": "none",
      "window.restoreWindows": "none",
      "telemetry.telemetryLevel": "off",
      "chat.disableAIFeatures": true,
      "extensions.autoCheckUpdates": false,
      "extensions.autoUpdate": "off",
      "workbench.tips.enabled": false,
      "workbench.reduceMotion": "on",
      "extensions.ignoreRecommendations": true,
      "update.mode": "none",
      "http.proxy": "http://127.0.0.1:1",
      "http.proxySupport": "override",
    };
    const ready = async (lab: Lab) => {
      await lab.driver.wait(
        () =>
          events(root).some(
            (e) => e.event === "host" && e.version === host && e.theme === 1,
          ),
        30000,
        "lab extension did not activate in light theme",
      );
      await enter(lab);
      // A hidden Windows test has no X11 window manager. Close Explorer
      // through its actual shortcut when the zoomed Webview would clip.
      if (
        win &&
        (await lab.driver.executeScript<boolean>("return innerWidth < 880"))
      ) {
        const d = lab.driver;
        await d.switchTo().defaultContent();
        const sidebar = (await d.findElements(By.css(".part.sidebar")))[0];
        if (sidebar && (await sidebar.isDisplayed())) {
          await d
            .actions()
            .keyDown(Key.CONTROL)
            .sendKeys("b")
            .keyUp(Key.CONTROL)
            .perform();
          await d.wait(
            async () =>
              !(await d.findElements(By.css(".part.sidebar")))[0] ||
              !(await d.findElement(By.css(".part.sidebar")).isDisplayed()),
            5000,
            "Explorer toggle",
          );
        }
        await enter(lab);
      }
      await work(lab);
    };
    if (win) return await hidden(root, code, workspace, settings, ready);
    browser = new VSBrowser(
      host,
      ReleaseQuality.Stable,
      settings,
      undefined,
      undefined,
      "en",
    );
    assert.equal(browser.isHiddenWindow, win, "Windows must be hidden");
    await browser.start(code, [workspace]);
    await browser.waitForWorkbench(45000);
    const d = browser.driver;
    await d.manage().setTimeouts({ implicit: 0, script: 10000 });
    await browser.setSize(1280, 900);
    await ready({ driver: d, handle: await d.getWindowHandle(), root });
  } catch (error) {
    console.error("observed", events(root));
    throw error;
  } finally {
    try {
      if (browser?.driver) await browser.quit();
    } finally {
      assert.ok(
        dirname(root) === base &&
          /^p3-vis-[A-Za-z0-9]{6}$/.test(basename(root)),
      );
      fs.rmSync(root, {
        force: true,
        recursive: true,
        maxRetries: 10,
        retryDelay: 250,
      });
    }
  }
}
