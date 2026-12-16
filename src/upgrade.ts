import { upgradeStatus } from "./upgradeHistory";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Key, By, InputBox } from "vscode-extension-tester";
import { cfg, browser, visible, restartProfile } from "./pages";

function code(...args: string[]) {
  const argv = [
    cfg.cli,
    "--user-data-dir=" + cfg.profile,
    "--extensions-dir=" + cfg.extensions,
    ...args,
  ];
  if (argv.some((x) => /["%\r\n]/.test(x))) throw Error("非法路径");
  const options = {
    encoding: "utf8",
    timeout: 55000,
    windowsHide: true,
  } as const;
  return process.platform === "win32"
    ? execFileSync(argv.map((x) => '"' + x + '"').join(" "), [], {
        ...options,
        shell: true,
      })
    : execFileSync(cfg.cli, argv.slice(1), options);
}

async function capture(key: string) {
  const driver = browser.driver;
  let sidebar = "";
  await driver.wait(
    async () => {
      sidebar = await (await visible(".part.sidebar")).getText();
      return sidebar.includes("emulator") && sidebar.includes("toolchain");
    },
    20000,
    "等待软件包树激活",
  );
  // Home Webview can take focus during activation. Focus a workbench tree before the shortcut.
  let field;
  for (let attempt = 0; attempt < 3; attempt++) {
    await driver.sleep(1400);
    await (await visible(".part.sidebar .monaco-list-row")).click();
    await driver
      .actions()
      .keyDown(Key.CONTROL)
      .keyDown(Key.SHIFT)
      .sendKeys("p")
      .keyUp(Key.SHIFT)
      .keyUp(Key.CONTROL)
      .perform();
    try {
      field = await visible(".quick-input-widget input", 3200);
      break;
    } catch (e) {
      if (!(e instanceof Error && e.name === "TimeoutError")) throw e;
    }
  }
  if (!field) throw new Error("未打开命令面板");
  await field.sendKeys("管理仓库");
  await driver.sleep(800);
  const command = await (await visible(".quick-input-widget")).getText();
  writeFileSync(
    join(cfg.out, key + ".png"),
    await driver.takeScreenshot(),
    "base64",
  );
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  return { sidebar, command };
}
export async function upgrade(a: any) {
  a.before = await capture("before");
  const route = process.env.P1_UPGRADE_ROUTE;
  if (route) {
    assert.ok(["toast", "banner"].includes(route));
    a.route = route;
    const d = browser.driver;
    const shortcut = (key: string) =>
      d
        .actions()
        .keyDown(Key.CONTROL)
        .keyDown(Key.SHIFT)
        .sendKeys(key)
        .keyUp(Key.SHIFT)
        .keyUp(Key.CONTROL)
        .perform();
    await shortcut("x");
    await d.sleep(950);
    await shortcut("p");
    await (await visible(".quick-input-widget input")).sendKeys("VSIX");
    await d.sleep(600);
    a.vsixMenu = await (await visible(".quick-input-widget")).getText();
    await (
      await d.findElement(
        By.xpath(
          "//div[contains(@class,'quick-input-widget')]//*[@role='option' and contains(.,'VSIX') and contains(.,'安装')]",
        ),
      )
    ).click();
    await visible(".quick-input-widget .monaco-button");
    const picker = await InputBox.create(8000);
    await picker.setText(cfg.next.vsix);
    await d.sleep(1000);
    a.path = await picker.getText();
    assert.equal(a.path, cfg.next.vsix);
    await picker.confirm();
    const selector =
      route === "toast"
        ? ".notifications-toasts .monaco-button"
        : ".part.sidebar .monaco-button, .part.sidebar a, .part.sidebar button";
    // Extension installation replaces the sidebar rows while Selenium inspects them.
    // Re-query only detached elements. Never retry after a successful click.
    await d.wait(
      async () => {
        try {
          for (const el of await d.findElements(By.css(selector))) {
            if (!(await el.isDisplayed())) continue;
            const label = await el.getText();
            if (!/重启扩展|重新启动扩展/.test(label)) continue;
            writeFileSync(
              join(cfg.out, route + ".png"),
              await d.takeScreenshot(),
              "base64",
            );
            await el.click();
            a.button = label;
            return true;
          }
        } catch (e) {
          if (!(e instanceof Error && e.name === "StaleElementReferenceError"))
            throw e;
          a.detachedRows = (a.detachedRows ?? 0) + 1;
        }
        return false;
      },
      18000,
      "未能点击重启扩展按钮",
    );
    await d.sleep(3400);
    await (await visible(".activitybar [aria-label*='Ruyi' i]")).click();
  } else a.install = code("--install-extension", cfg.next.vsix, "--force");
  a.installed = code("--list-extensions", "--show-versions");
  assert.ok(
    a.installed.toLowerCase().includes(cfg.id + "@" + cfg.next.info.version),
  );
  await browser.driver.sleep(2400);
  a.live = await capture("live");
  await restartProfile();
  if (
    !(await browser.driver.executeScript(() =>
      document
        .querySelector<HTMLElement>(".part.sidebar")
        ?.innerText.includes("RUYISDK"),
    ))
  )
    await (await visible(".activitybar [aria-label*='Ruyi' i]")).click();
  a.restarted = await capture("restarted");
  a.historyStatus = upgradeStatus(
    a,
    process.platform,
    cfg.version,
    cfg.next.info.version,
  );
}
