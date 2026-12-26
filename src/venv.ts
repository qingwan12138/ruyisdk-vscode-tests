import { rcompare } from "semver";
import { query } from "./news";
import { Key } from "vscode-extension-tester";
import assert from "node:assert/strict";
import { bashUnavailable } from "./sdk-evidence";
import fs from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  ActivityBar,
  CustomTreeSection,
  InputBox,
  Workbench,
  By,
} from "vscode-extension-tester";
import { cfg, browser, visible, notice } from "./pages";
import { Blocked } from "./results";

export async function input(prompt: string) {
  await visible(
    ".quick-input-widget input[placeholder*='" + prompt + "']",
    22000,
  );
  return InputBox.create(5000);
}
export async function pick(prompt: string, value: string) {
  const box = await input(prompt);
  await box.setText(value);
  await box.confirm();
}
async function wizard(a: any, emulators = false, kind = "Disabled") {
  // Success notifications carry no destination. Discard earlier completions and
  // require the matching child exit before using this notification as evidence.
  // Hovering over a toast pauses auto-dismiss. Move off it and observe the
  // actual disappearance instead of racing ExTester's hover-only close button.
  await browser.driver.actions().move({ x: 12, y: 12 }).perform();
  a.previousNotificationsCleared = await browser.driver.wait(
    async () => {
      try {
        for (const n of await new Workbench().getNotifications()) {
          if (
            /Venv created successfully|Failed to create venv/.test(
              await n.getMessage(),
            )
          )
            return false;
        }
        return true;
      } catch (error) {
        if (
          error instanceof Error &&
          error.name === "StaleElementReferenceError"
        )
          return false;
        throw error;
      }
    },
    25000,
    "上一轮虚拟环境创建通知仍可见",
  );
  if (kind !== "Invalid")
    await new Workbench().executeCommand("RuyiSDK: Create a New Venv");
  await pick("Select a profile", "generic");
  const tools = await input("one or more toolchains");
  await tools.setText(cfg.compiler);
  const row = await browser.driver.wait(async () => {
    const r = await visible(".quick-input-widget .monaco-list-row");
    return (await r.getText()).includes(cfg.compiler) ? r : false;
  }, 8000);
  if (!row) throw Error("未找到预装工具链");
  a.choice = await row.getText();
  assert.ok(a.choice.includes(cfg.compiler) && a.choice.includes("Installed"));
  await (await row.findElement(By.css(".monaco-checkbox"))).click();
  await tools.confirm();
  if (emulators) {
    await pick("Include an emulator", "Yes");
    const box = await input("Select an emulator");
    try {
      const expected = query(
        "list",
        "--category-is",
        "emulator",
        "--name-contains",
        "",
      ).flatMap((pkg) => pkg.vers.map((v: any) => [pkg.name, v.semver]));
      if (new Set(expected.map((x) => x[0])).size < 2)
        throw new Blocked("模拟器不足两种");
      a.expected = expected.sort(
        ([x, v], [y, u]) => x.localeCompare(y) || rcompare(v, u),
      );
      const seen = new Map<number, string[]>();
      for (let i = 0; i <= expected.length; i++) {
        const page = await browser.driver.executeScript<
          [number, string, string][]
        >(() =>
          Array.from(
            document.querySelectorAll<HTMLElement>(
              ".quick-input-widget .monaco-list-row",
            ),
            (el) => [
              Number(el.dataset.index),
              el.querySelector<HTMLElement>(".label-name")!.innerText.trim(),
              el
                .querySelector<HTMLElement>(".label-description")
                ?.innerText.trim() ?? "",
            ],
          ),
        );
        (a.pages ??= []).push(page.map(([i]) => i));
        for (const [index, name, version] of page)
          seen.set(index, [name, version.replace(/^v/, "")]);
        if (i === expected.length) break;
        await browser.driver.actions().sendKeys(Key.ARROW_DOWN).perform();
        await browser.driver.sleep(180);
      }
      a.items = [...seen.entries()].sort(([i], [j]) => i - j).map(([, x]) => x);
      assert.deepEqual(a.items, a.expected);
    } finally {
      await box.cancel();
    }
    return;
  }
  await pick("Include an emulator", "No");
  const dest = kind === "Disabled" ? "created" : "env-" + kind;
  await pick("Path to create", "./" + dest);
  await pick("Include a sysroot", kind === "Invalid" ? "Copy" : kind);
  if (kind === "Invalid") {
    const dialog = await InputBox.create(12000);
    // Linux accepts * and ?. Also exceed NAME_MAX so this path cannot be created.
    const bad = join(cfg.workspace, "invalid*?" + "x".repeat(255), "headers");
    await dialog.setText(bad);
    await browser.driver.sleep(950);
    a.path = await dialog.getText();
    assert.equal(a.path, bad);
    await (await visible(".quick-input-widget .monaco-button")).click();
    await browser.driver.sleep(1400);
    a.validation = await (await visible(".quick-input-widget")).getText();
    fs.writeFileSync(
      join(cfg.out, "invalid.png"),
      await browser.driver.takeScreenshot(),
      "base64",
    );
    await dialog.cancel();
    assert.match(
      a.validation,
      /valid path|path that exists|path does not exist|Could not create folder|name too long/i,
    );
    assert.ok(!fs.existsSync(join(cfg.workspace, dest)));
    assert.ok(!fs.readFileSync(cfg.calls, "utf8").includes("./" + dest));
    return;
  }
  if (kind !== "Disabled") {
    const dialog = await InputBox.create(12000);
    await dialog.setText(join(cfg.workspace, "headers") + "/");
    await browser.driver.sleep(900);
    a.path = await dialog.getText();
    assert.equal(a.path, join(cfg.workspace, "headers") + "/");
    // The first accept may only navigate into a directory. Accept again only while the same folder picker is active.
    a.dialog = [];
    for (let i = 0; i < 3; i++) {
      const state = await browser.driver.executeScript<{
        path?: string;
        button?: string;
      }>(() => ({
        path: document.querySelector<HTMLInputElement>(
          ".quick-input-widget input",
        )?.value,
        button: document.querySelector<HTMLElement>(
          ".quick-input-widget .monaco-button",
        )?.innerText,
      }));
      a.dialog.push(state);
      if (state.button !== "OK" || state.path !== a.path) break;
      await (await visible(".quick-input-widget .monaco-button")).click();
      await browser.driver.sleep(1100);
    }
  }
  const extra = await input("Specifier of extra");
  await extra.cancel();
  a.exit = await browser.driver.wait(
    () => {
      const line = fs
        .readFileSync(cfg.calls, "utf8")
        .split("\n")
        .slice(0, -1)
        .map((s) => JSON.parse(s))
        .find((c) => c.args.includes("venv") && c.args.includes("./" + dest));
      return line || false;
    },
    30000,
    "等待目标虚拟环境的 CLI 进程结束",
  );
  assert.equal(a.exit.exit, 0);
  await notice(/Venv created successfully|Failed to create venv/, a);
  assert.match(a.notices.at(-1), /created successfully/);
  a.files = fs.readdirSync(join(cfg.workspace, dest, "bin"));
  assert.ok(a.files.includes("ruyi-activate"));
  assert.ok(a.files.some((f: string) => f.endsWith("-gcc")));
}

export async function venv(id: string, a: any) {
  if (cfg.setupError) throw new Blocked(cfg.setupError);
  const view = await (await new ActivityBar().getViewControl(
    "RuyiSDK",
  ))!.openView();
  const tree = await view
    .getContent()
    .getSection("RuyiSDK Virtual Environment", CustomTreeSection);
  await tree.expand();
  if (id === "VENV-02") {
    const actions = await tree.getActions();
    a.labels = await Promise.all(actions.map((x) => x.getLabel()));
    const button = actions[a.labels.indexOf("Create a New Venv")];
    if (!button) throw Error("缺少创建环境按钮");
    await button.click();
    return wizard(a, false, "Invalid");
  }
  if (id === "VENV-SYSROOT") {
    const src = join(cfg.workspace, "headers"),
      header = "usr/include/probe.h";
    fs.mkdirSync(join(src, "usr/include"), { recursive: true });
    fs.writeFileSync(join(src, header), "original");
    for (const kind of ["Copy", "Symlink"]) {
      a[kind] = {};
      await wizard(a[kind], false, kind);
    }
    fs.writeFileSync(join(src, header), "changed");
    for (const kind of ["Copy", "Symlink"]) {
      const f = join(cfg.workspace, "env-" + kind, "sysroot", header);
      a[kind].value = fs.readFileSync(f, "utf8");
      assert.equal(a[kind].value, kind === "Copy" ? "original" : "changed");
    }
    return;
  }
  if (id === "VENV-01") return wizard(a, true);
  if (id === "VENV-03") {
    await wizard(a);
    a.created = await (await tree.findItem("created"))?.getText();
    assert.ok(a.created);
    return;
  }
  a.list = await tree.getText();
  for (const name of ["seed", "nested-env"]) assert.ok(a.list.includes(name));
  assert.ok(!a.list.includes("too-deep"));
  if (id === "VENV-07") return;
  const action = async (name: string, label: string, active: boolean) => {
    const item = await tree.findItem(name);
    const button = await item?.getActionButton(label);
    if (!button) throw Error("缺少 " + name + " " + label);
    await button.click();
    await browser.driver.wait(async () => {
      const bar = await (await visible(".part.statusbar")).getText();
      a.status = bar;
      return bar.includes(active ? name : "No Active Venv");
    }, 10000);
    (a.transitions ??= []).push(a.status);
  };
  if (id === "BUILD-307") {
    const { spawnSync } = await import("node:child_process");
    a.shell = spawnSync(
      "sh",
      ["-c", "command -v bash || echo missing; command -v sh"],
      { encoding: "utf8" },
    ).stdout;
    const check = spawnSync(
      "/bin/sh",
      ["-c", '. "$1"', "probe", join(cfg.workspace, "seed/bin/ruyi-activate")],
      { encoding: "utf8" },
    );
    const line = Number(
      check.stderr?.match(/(?:probe|ruyi-activate): (\d+):/)?.[1],
    );
    a.activation = {
      exit: check.status,
      stderr: check.stderr,
      sourceLine: fs
        .readFileSync(join(cfg.workspace, "seed/bin/ruyi-activate"), "utf8")
        .split("\n")[line - 1],
    };

    // dash can resolve a masked path with command -v. Use the same spawn as build.service.ts.
    a.bashProbes = ["bash", "/bin/bash", "/usr/bin/bash"].map((path) => {
      const result = spawnSync(path, ["--version"]);
      return {
        path,
        status: result.status,
        error: (result.error as NodeJS.ErrnoException | undefined)?.code,
      };
    });
    if (
      !bashUnavailable(
        a.bashProbes.map((probe: any) => probe.error),
        spawnSync("sh", ["-c", "exit 0"]).status,
      )
    )
      throw new Blocked("未能隔离 Bash");
  }
  await action("seed", "Activate Venv", true);
  let name = "seed";
  try {
    if (id === "VENV-06") {
      await action("nested-env", "Activate Venv", true);
      name = "nested-env";
    } else {
      const gcc = fs
        .readdirSync(join(cfg.workspace, "seed/bin"))
        .find((f) => f.endsWith("-gcc"));
      assert.ok(gcc);
      const rule = {
        id: "probe",
        name: "RISC-V probe",
        priority: 20,
        indicators: ["main.c"],
        steps: [
          {
            name: "Compile",
            command: gcc,
            args: ["-c", "main.c", "-o", "probe.o"],
            workdir: ".",
            useShell: false,
          },
        ],
      };
      fs.writeFileSync(
        join(cfg.workspace, "main.c"),
        "int main(void){return 0;}",
      );
      fs.writeFileSync(
        join(cfg.workspace, ".ruyi-build-rules.json"),
        JSON.stringify({ version: "1", rules: [rule] }),
      );
      await new Workbench().executeCommand("RuyiSDK: Build Project");
      await notice(/Build succeeded|Build failed/, a);
      if (id === "BUILD-307" && !/Build succeeded/.test(a.notices.at(-1))) {
        if (
          /bash.*(required|not found|needed|missing)|require.*bash/i.test(
            a.notices.at(-1),
          )
        )
          return;
        if (!(
          /ruyi-deactivate.*valid identifier/.test(a.activation.stderr) ||
          (/Bad function name/.test(a.activation.stderr) &&
            /ruyi-deactivate/.test(a.activation.sourceLine))
        ))
          assert.fail("构建失败，请检查实际激活日志");
        assert.fail("#307 无 Bash 时带 venv 构建失败且未明确提示 Bash 依赖");
      }
      assert.match(a.notices.at(-1), /Build succeeded/);
      a.header = execFileSync(
        "readelf",
        ["-h", join(cfg.workspace, "probe.o")],
        { encoding: "utf8" },
      );
      assert.match(a.header, /RISC-V/);
    }
  } finally {
    await action(name, "Deactivate Venv", false);
  }
  if (id === "VENV-06") {
    const target = join(cfg.workspace, "sub", "nested-env");
    assert.ok(fs.existsSync(join(target, "bin", "ruyi-activate")));
    const remove = await (
      await tree.findItem("nested-env")
    )?.getActionButton("Remove a Venv");
    if (!remove) throw Error("未找到删除按钮");
    await remove.click();
    const dialog = await visible(".monaco-dialog-box");
    a.dialog = await dialog.getText();
    assert.ok(a.dialog.includes(target));
    await (
      await dialog.findElement(
        By.xpath(".//*[@role='button' and normalize-space(.)='Delete']"),
      )
    ).click();
    await browser.driver.wait(
      async () =>
        !fs.existsSync(target) &&
        !(await tree.getText()).includes("nested-env"),
      8000,
    );
    a.after = await tree.getText();
    assert.ok(a.after.includes("seed"));
  }
}
