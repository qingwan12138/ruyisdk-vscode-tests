import { Key, By, InputBox, Workbench } from "vscode-extension-tester";
import assert from "node:assert/strict";
import fs from "node:fs";
import { dirname, join } from "node:path";
import {
  action,
  browser,
  cfg,
  expand,
  frame,
  notice,
  pane,
  search,
  stable,
  visible,
} from "./pages";
import { Blocked } from "./results";
import { venv } from "./venv";
import { news, query } from "./news";

async function details(a: any, pattern: RegExp, token: string) {
  await notice(
    pattern,
    a,
    token === "Build system detection rules" ? "View Example" : "View Details",
  );
  await browser.driver.wait(async () => {
    a.text = (
      await (
        await visible(".editor-instance .monaco-editor .view-lines")
      ).getText()
    ).replaceAll("\u00a0", " ");
    return !!a.text;
  }, 8000);
  assert.ok(a.text.includes(token));
}

async function install(id: string, a: any) {
  const real = cfg.backend === "real",
    name = real ? "wlink" : "gcc-upstream",
    group = real ? "board-util" : "toolchain";
  const version = real ? cfg.expected.versions.at(-1) : "13.2.0";
  if (!version) throw new Blocked("未找到 wlink");
  a.search = await search(name);
  assert.ok(a.search.rows.includes(group));
  await expand(group);
  await stable((s) => s.rows.includes(group));
  await expand(name);
  a.tree = await stable((s) => s.rows.includes(name));
  assert.ok(a.tree.rows.includes(version));
  const item = await pane.findItem(version);
  if (!item) throw Error("缺少版本行");
  if (id === "BUILD-01") {
    await browser.driver
      .actions()
      .move({
        origin: await item.findElement(By.css(".label-name")),
        duration: 450,
      })
      .perform();
    await item.click();
    await browser.driver
      .actions()
      .keyDown(Key.CONTROL)
      .sendKeys("k")
      .sendKeys("i")
      .keyUp(Key.CONTROL)
      .perform();
    a.tip = await browser.driver.wait(
      async () => {
        const text = await browser.driver.executeScript<string>(() =>
          Array.from(
            document.querySelectorAll<HTMLElement>(
              ".monaco-hover,.monaco-hover-content,.workbench-hover",
            ),
          )
            .map((el) => el.innerText)
            .join(" ")
            .trim(),
        );
        return text || false;
      },
      5000,
      "未检测到悬浮层",
    );
    assert.ok(a.tip.includes("Description: Fixture GNU compiler"));
    assert.ok(a.tip.includes("Download size: 1.99 MiB"));
    return;
  }
  const button = await item.getActionButton("Install Package");
  if (!button) throw Error("未定位到安装按钮");
  await button.click();
  await notice(/Install .*\?/, a, "Install");
  if (!real)
    return details(a, /Failed to install package/, "FIXTURE_INSTALL_FAILURE");
  await notice(
    /Successfully installed|Failed to install package/,
    a,
    undefined,
    70000,
  );
  if (!a.notices.at(-1).includes("Successfully installed"))
    throw new Blocked("真实安装未成功，检查网络和 stderr");
  assert.ok(a.notices.at(-1).includes(version));
  a.installed = query("list", "--name-contains", "wlink")
    .find((x) => x.name === "wlink")
    .vers.filter((v: any) => v.is_installed)
    .map((v: any) => v.semver);
  assert.deepEqual(a.installed, [version]);
  await stable((s) => s.rows.includes(name));
  a.label = await (await pane.findItem(name))!.getText();
  assert.match(a.label, /1\/\d+ installed/);
}

export async function exercise(id: string, a: any) {
  const target = cfg.selected.find((c: any) => c.id === id);
  if (target.backend && target.backend !== cfg.backend)
    throw new Blocked("需要后端 " + target.backend);
  const wb = new Workbench();
  if (id.startsWith("NEWS-")) return news(id, a);
  switch (id) {
    case "SDK-10":
    case "PKG-CLEAR": {
      const clear = id === "PKG-CLEAR";
      const q = clear ? "zz-no-such-package-449231" : "ABC";
      a.search = await search(q);
      if (clear) {
        assert.deepEqual(a.search.rows, []);
        assert.equal(
          a.search.message,
          "Searching '" + q + "': No results found.",
        );
        await action("Clear Package Search");
        a.cleared = await stable((s) => !s.message);
        assert.deepEqual(a.cleared.rows, a.before.rows);
      }
      await action("Search Packages");
      const box = await InputBox.create(10000);
      try {
        a.prefill = await box.getText();
      } finally {
        await box.cancel();
      }
      assert.equal(a.prefill, clear ? "" : q);
      assert.ok(a.search.message.includes("'" + q + "'"));
      return;
    }
    case "SDK-04":
      await wb.executeCommand("RuyiSDK: Show Home Page");
      a.body = await frame(async () => (await visible("body")).getText());
      assert.match(a.body, /Welcome to RuyiSDK/);
      assert.match(a.body, /Browse Package/);
      return;
    case "BUILD-04":
      await wb.executeCommand("RuyiSDK: Build Project");
      return details(
        a,
        /No supported build system/,
        "Build system detection rules",
      );
    case "SDK-09": {
      const marker = join(dirname(cfg.ruyi), "fail-update");
      fs.writeFileSync(marker, "");
      try {
        await action("Update Package Manager Index");
        await details(
          a,
          /Failed to update package index/,
          "FIXTURE_UPDATE_FAILURE",
        );
      } finally {
        fs.rmSync(marker);
      }
      return;
    }
    case "BUILD-01":
    case "BUILD-02":
    case "PKG-04":
      return install(id, a);
    case "VENV-03":
    case "VENV-04":
    case "VENV-06":
    case "VENV-07":
      return venv(id, a);
    case "VENV-05": {
      const versions = query("list", "--name-contains", "gnu-plct").find(
        (x) => x.name === "gnu-plct",
      )?.vers;
      a.latest = versions?.find((v: any) =>
        v.remarks.includes("latest"),
      )?.semver;
      if (!a.latest || versions.length < 2)
        throw new Blocked("需要多个版本并标记 latest");
      await wb.executeCommand("RuyiSDK: Create a New Venv");
      const box = await InputBox.create(18000);
      await box.setText("generic");
      await box.confirm();
      await visible(
        ".quick-input-widget input[placeholder*='toolchains']",
        25000,
      );
      const tools = await InputBox.create(5000);
      try {
        await tools.setText("gnu-plct");
        await browser.driver.wait(async () => {
          a.rows = await Promise.all(
            (
              await browser.driver.findElements(
                By.css(".quick-input-widget .monaco-list-row"),
              )
            ).map((el) => el.getText()),
          );
          return (
            a.rows.filter((r: string) => /^gnu-plct\s*v/.test(r)).length >= 2
          );
        }, 6000);
        assert.ok(
          a.rows
            .find((r: string) => /^gnu-plct\s*v/.test(r))
            .includes("v" + a.latest),
        );
      } finally {
        await tools.cancel();
      }
      return;
    }
    default:
      throw Error("未实现 " + id);
  }
}
