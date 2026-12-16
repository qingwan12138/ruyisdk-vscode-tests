import { InputBox, Workbench } from "vscode-extension-tester";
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
  const files = () =>
    fs
      .readdirSync(root, { recursive: true })
      .map(String)
      .filter((f) => f.startsWith("ruyisdk-demo-") && f.endsWith("/test.c"));
  assert.deepEqual(files(), []);
  for (const option of ["current folder", "new subfolder"]) {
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
    a[option] = files();
    assert.equal(a[option].length, 1);
    const dest = a[option][0].split("/")[0];
    const dir = join(root, dest);
    assert.ok(fs.statSync(join(root, a[option][0])).size > 0);
    if (option === "current folder")
      fs.renameSync(dir, join(root, "first-extraction"));
    else assert.ok(a.notices.at(-1).endsWith(dir));
  }
}
