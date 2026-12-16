import { InputBox, Workbench, ActivityBar, Key } from "vscode-extension-tester";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { cfg, browser, stable, notice, visible } from "./pages";
import { query } from "./news";
import { Blocked } from "./results";
async function fill(text: string) {
  const box = await InputBox.create(16000);
  await box.setText(text);
  await box.confirm();
}
async function manage(operation: string) {
  await new Workbench().executeCommand("RuyiSDK: Manage Repositories");
  await visible(
    ".quick-input-widget input[placeholder*='repository to manage']",
  );
  await fill("ruyisdk");
  await browser.driver.wait(
    async () =>
      (
        await (await visible(".quick-input-widget .monaco-list")).getText()
      ).includes("Set Priority"),
    8000,
  );
  await fill(operation);
}
export async function repository(id: string, a: any) {
  const repo = () => query("repo", "list").find((r) => r.id === "ruyisdk");
  const original = repo();
  if (!original?.active) throw new Blocked("需要已启用的 ruyisdk 仓库");
  if (id === "PKG-02") {
    a.original = original.priority;
    try {
      await manage("Set Priority");
      await visible(".quick-input-widget .quick-input-message");
      await fill("17");
      await notice(/priority set to 17 successfully/, a);
      a.priority = repo().priority;
      assert.equal(a.priority, 17);
    } finally {
      execFileSync(cfg.binary, [
        "repo",
        "set-priority",
        "ruyisdk",
        String(a.original),
      ]);
      a.restored = repo().priority;
      assert.equal(a.restored, a.original);
    }
    return;
  }
  const names = () =>
    query("list", "--name-contains", "wlink").map((r) => r.name);
  if (!names().includes("wlink")) throw new Blocked("需要 wlink");
  try {
    await manage("Disable");
    await notice(/ruyisdk disabled successfully/, a);
    a.disabled = repo();
    assert.equal(a.disabled.active, false);
    a.names = names();
    if (a.names.includes("wlink"))
      throw new Blocked("禁用后仍有其他来源提供 wlink");
    a.hidden = await stable((s) => !s.busy);
    assert.ok(!a.hidden.rows.includes("board-util"));
  } finally {
    if (!repo().active) {
      await manage("Enable");
      await notice(/ruyisdk enabled successfully/, a);
    }
    assert.equal(repo().active, true);
    a.enabled = await stable((s) => s.rows.length > 0);
    assert.ok(a.enabled.rows.includes("board-util"));
  }
}
export async function extract(a: any) {
  const root = cfg.workspace;
  const file = "rvv-autovec/test.c";
  assert.ok(!fs.existsSync(join(root, file)));
  const versions = query("list", "--name-contains", "ruyisdk-demo").find(
    (r) => r.name === "ruyisdk-demo",
  )?.vers;
  if (!versions?.length) throw new Blocked("需要 ruyisdk-demo");
  for (const option of ["current folder", "new subfolder"]) {
    if (option === "current folder") {
      const explorer = await new ActivityBar().getViewControl("Explorer");
      await explorer!.openView();
      const tree = await visible(
        ".part.sidebar .explorer-folders-view .monaco-list",
      );
      const rect = await tree.getRect();
      await browser.driver
        .actions()
        .move({ origin: tree, y: Math.floor(rect.height / 2) - 25 })
        .contextClick()
        .perform();
      const menu = await visible(".context-view .monaco-menu");
      a.menu = await menu.getText();
      assert.match(a.menu, /Extract RuyiSDK Package/);
      assert.equal(a.menu.split("\n")[0], "Extract RuyiSDK Package");
      await browser.driver.sleep(650);
      await browser.driver
        .actions()
        .sendKeys(Key.HOME)
        .sendKeys(Key.ENTER)
        .perform();
    } else
      await new Workbench().executeCommand("RuyiSDK: Extract RuyiSDK Package");
    await visible(
      ".quick-input-widget input[placeholder*='package version to extract']",
    );
    await fill("ruyisdk-demo");
    await visible(
      ".quick-input-widget input[placeholder*='extraction folder']",
    );
    await fill(option);
    await notice(
      option === "current folder"
        ? /Successfully extracted|failed to extract/
        : /Successfully extracted .* to .*\/ruyisdk-demo-|failed to extract/,
      a,
      undefined,
      60000,
    );
    assert.match(a.notices.at(-1), /Successfully extracted ruyisdk-demo/);

    const match = a.notices.at(-1).match(/ruyisdk-demo \(([^)]+)\) to (.+)$/);
    assert.ok(match && versions.some((v: any) => v.semver === match[1]));
    const dest =
      option === "current folder"
        ? root
        : join(root, "ruyisdk-demo-" + match[1]);
    assert.equal(match[2], dest);
    const source = join(dest, file);
    a[option] = {
      source,
      bytes: fs.existsSync(source) ? fs.statSync(source).size : 0,
    };
    assert.ok(a[option].bytes > 0);
    if (option === "new subfolder")
      assert.deepEqual(
        fs.readFileSync(source),
        fs.readFileSync(join(root, file)),
      );
  }
}
