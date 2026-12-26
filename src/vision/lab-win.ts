import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { Driver, Options, ServiceBuilder } from "selenium-webdriver/chrome";
import type { Lab } from "./lab-session";

// ChromeDriver on Windows lowercases --extensionTestsPath, invalidating
// --hidden-window. Launch the cached host directly with the test lifetime
// defined by this private extension, then attach only to its fresh profile.
export async function hidden(
  root: string,
  code: string,
  workspace: string,
  settings: object,
  work: (lab: Lab) => Promise<void>,
) {
  assert.equal(process.platform, "win32");
  const profile = join(root, "settings"),
    user = join(profile, "User");
  const dev = join(root, "fixture"),
    test = join(dev, "lifetime.js");
  fs.mkdirSync(user, { recursive: true });
  fs.writeFileSync(join(user, "settings.json"), JSON.stringify(settings), {
    flag: "wx",
  });
  fs.writeFileSync(
    test,
    'exports.run=async()=>{const vscode=require("vscode");await vscode.extensions.getExtension("p3-tests.local-vision-lab").activate();const fs=require("fs"),exit=require("path").resolve(__dirname,"../stop");for(let i=0;i<1200&&!fs.existsSync(exit);i++)await new Promise(r=>setTimeout(r,200))}',
    { flag: "wx" },
  );
  const child = spawn(
    code,
    [
      "--user-data-dir=" + profile,
      "--extensions-dir=" + join(root, "extensions"),
      "--extensionDevelopmentPath=" + dev,
      "--extensionTestsPath=" + test,
      "--hidden-window",
      "--new-window",
      "--disable-updates",
      "--disable-workspace-trust",
      "--disable-telemetry",
      "--disable-experiments",
      "--disable-background-networking",
      "--proxy-server=http://127.0.0.1:1",
      "--skip-welcome",
      "--skip-release-notes",
      "--skip-sessions-welcome",
      "--locale=en",
      "--remote-debugging-port=0",
      "--remote-debugging-address=127.0.0.1",
      workspace,
    ],
    { windowsHide: true, cwd: root, stdio: ["ignore", "ignore", "pipe"] },
  );
  let port = 0,
    driver: Driver | undefined;
  child.stderr.on("data", (chunk) => {
    const m =
      /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\/devtools\//.exec(
        chunk.toString(),
      );
    if (m) port = Number(m[1]);
  });
  try {
    const marker = join(profile, "DevToolsActivePort");
    for (let i = 0; i < 250 && !port && child.exitCode === null; i++) {
      if (fs.existsSync(marker))
        port = Number(fs.readFileSync(marker, "utf8").split("\n")[0]);
      if (!port) await pause(100);
    }
    assert.ok(
      port > 1024 && port < 65536 && child.exitCode === null,
      "no hidden test host",
    );
    const service = new ServiceBuilder(
      join(root, "chromedriver-win64", "chromedriver.exe"),
    ).build();
    driver = Driver.createSession(
      new Options().debuggerAddress("127.0.0.1:" + port),
      service,
    );
    await driver.manage().setTimeouts({ implicit: 0, script: 10000 });
    await work({ root, driver, handle: await driver.getWindowHandle() });
  } finally {
    try {
      if (driver) await driver.quit();
    } finally {
      fs.writeFileSync(join(root, "stop"), "stop");
      for (let i = 0; i < 85 && child.exitCode === null; i++) await pause(100);
      if (child.exitCode === null) child.kill();
    }
  }
}
