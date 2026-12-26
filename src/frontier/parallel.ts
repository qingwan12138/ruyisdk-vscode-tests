import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { Workbench } from "vscode-extension-tester";
import {
  browser,
  cfg,
  expand,
  notice,
  openPackages,
  pane,
  stable,
} from "../pages";
import { need } from "../reach/judge";
import { exerciseProgram } from "./author";
import {
  pair,
  finalFaults,
  matchesRunning,
  type Target,
} from "./parallel-judge";
import { calls, cancel, now, sample, settle } from "./parallel-observe";
import { localDirectory } from "./venv-files";
import type { Shot } from "./venv-wizard";

function list(stage: string) {
  const raw = execFileSync(
    cfg.binary,
    [
      "--porcelain",
      "list",
      "--category-is",
      "emulator",
      "--name-contains",
      "qemu-system-riscv-",
    ],
    {
      encoding: "utf8",
      timeout: 25000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  fs.writeFileSync(join(cfg.out, "S037-" + stage + ".jsonl"), raw, {
    flag: "wx",
  });
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((s) => JSON.parse(s));
}
function inventory(targets: Target[], stage: string) {
  const rows = list(stage);
  return targets.map((t) => {
    const found = rows.filter(
      (p) =>
        p.ty === "pkglistoutput-v1" &&
        p.category === "emulator" &&
        p.name === t.name,
    );
    need(found.length === 1, "重新查询缺少独立包 " + t.name);
    const row = found[0].vers.filter((v: any) => v.semver === t.version);
    need(
      row.length === 1 && typeof row[0].is_installed === "boolean",
      "CLI 未给出目标版本安装状态 " + t.spec,
    );
    return {
      spec: t.spec,
      installed: row[0].is_installed,
      versions: found[0].vers
        .filter((v: any) => v.is_installed)
        .map((v: any) => v.semver),
    };
  });
}

async function reveal(targets: Target[]) {
  let tree = await stable((s) => s.rows.length > 0);
  need(tree.rows.includes("emulator"), "模拟器分类不可见");
  if (!tree.rows.includes(targets[0].name)) {
    await expand("emulator");
    tree = await stable((s) => s.rows.includes("emulator"));
  }
  for (const t of targets) {
    need(tree.rows.includes(t.name), "CLI 对照包不在当前视口 " + t.name);
    if (!tree.rows.includes(t.version)) {
      await expand(t.name);
      tree = await stable((s) => s.rows.includes(t.name));
    }
  }
  need(
    targets.every(
      (t) => tree.rows.includes(t.name) && tree.rows.includes(t.version),
    ),
    "两个版本未能同时在真实树中展示",
  );
  return tree;
}
async function row(t: Target, final = false) {
  const node = await pane.findItem(t.version);
  need(node && (await node.isDisplayed()), "找不到目标版本 " + t.version);
  await browser.driver.actions().move({ origin: node }).perform();
  const button = await node.getActionButton("Install Package");
  const remove = final
    ? await node.getActionButton("Uninstall Package")
    : undefined;
  const enabled = async (b: typeof button) =>
    !!b &&
    (await b.isDisplayed()) &&
    (await b.isEnabled()) &&
    (await b.getAttribute("aria-disabled")) !== "true";
  const html = (await node.getAttribute("outerHTML")) ?? "";
  need(
    html.includes("emulator/" + t.name + "@" + t.version),
    "悬停节点与所选软件包不一致",
  );
  return {
    button,
    meta: {
      html,
      install: await enabled(button),
      uninstall: await enabled(remove),
      busy: /codicon-loading|codicon-modifier-spin|aria-busy="true"|installing/i.test(
        html,
      ),
      check: /\bcodicon-check\b/.test(html),
      available: /\bcodicon-cloud-download\b/.test(html),
    },
  };
}

export async function parallelUI(a: any) {
  const root = process.env.TEST_RESOURCES;
  need(
    root &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      process.env.HOME === root + "/home" &&
      cfg.workspace === root + "/workspace" &&
      cfg.binary === root + "/bin/ruyi" &&
      cfg.calls === root + "/trace/calls.jsonl" &&
      cfg.selected?.length === 1 &&
      cfg.selected[0].id === "P3-FRONT-S037" &&
      cfg.mode === "ui" &&
      cfg.backend === "real" &&
      process.platform === "linux" &&
      process.arch === "x64" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0",
    "并发安装只允许在指定独立真实环境",
  );
  localDirectory(root);
  localDirectory(cfg.workspace);
  const shot: Shot = async (stage) => {
    const file = "S037-" + stage + ".png";
    fs.writeFileSync(
      join(cfg.out, file),
      await browser.driver.takeScreenshot(),
      { encoding: "base64", flag: "wx" },
    );
    (a.screens ??= []).push({ stage, file, at: now() });
  };
  const targets = pair(list("before"));
  a.targets = targets;
  a.timeline = [];
  a.terminal = {};
  a.requests = [];
  await openPackages();
  a.before = await reveal(targets);
  await shot("before");
  const start = async (t: Target) => {
    const { button, meta } = await row(t);
    need(button && meta.install && !meta.busy, "安装入口不可用 " + t.spec);
    const req: any = { spec: t.spec, opened: now(), meta };
    a.requests.push(req);
    await button.click();
    const title = "Install " + t.name + " " + t.version + "?";
    const exact = new RegExp(
      "^" + title.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&") + "$",
    );
    await notice(exact, a, "Install", 10000);
    req.confirmed = now();
    req.title = a.notices.at(-1);
    await sample(a, targets);
  };
  await exerciseProgram(
    "S037",
    a,
    {
      first: () => start(targets[0]),
      second: () => start(targets[1]),
      cancelFirst: () => cancel(a, targets),
      observe: async () => {
        await settle(a, targets, shot);
        a.after = inventory(targets, "after");
        a.automatic = await stable((s) => s.rows.includes("emulator"));
        await shot("before-refresh");
      },
      refresh: async () => {
        const at = now();
        await new Workbench().executeCommand("RuyiSDK: Reload Package Tree UI");
        a.refreshCall = await browser.driver.wait(
          () =>
            calls().find(
              (e) =>
                e.started >= at &&
                e.exit === 0 &&
                e.parent?.endsWith("/code") &&
                e.binary === cfg.binary &&
                e.args.includes("list"),
            ),
          20000,
          "没有刷新产生的真实 CLI 列表",
        );
        a.tree = await reveal(targets);
        a.refreshed = inventory(targets, "refreshed");
        a.rows = [];
        for (const [i, t] of targets.entries()) {
          const { meta } = await row(t, true);
          a.rows.push({ ...meta, ...a.refreshed[i] });
          await shot("row-" + (i + 1));
        }
        const notes = await sample(a, targets);
        a.remaining = notes.filter((n) =>
          targets.some((t) => matchesRunning(t).test(n)),
        );
      },
      verify: async () => {
        const [one, two] = a.transfers;
        a.faults = finalFaults({
          confirmedCancel: a.confirmedCancel,
          confirmedSuccess: a.confirmedSuccess,
          first: a.rows[0],
          second: a.rows[1],
          remaining: a.remaining,
        });
        if (a.after[0].versions.length || a.refreshed[0].versions.length)
          a.faults.push("取消的包仍有版本安装");
        if (
          a.after[1].versions.length !== 1 ||
          !a.after[1].installed ||
          a.refreshed[1].versions.length !== 1
        )
          a.faults.push("未取消的包没有稳定安装唯一所选版本");
        need(
          !two.environment || a.after[1].installed,
          "第二项 CLI 原始记录提示网络或磁盘异常，无法据此认定跨任务取消",
        );
        need(
          a.requests.length === 2 &&
            a.requests.every(
              (r: any, i: number) =>
                a.process[i].started >= r.opened && r.confirmed <= a.clickStart,
            ) &&
            a.beforeClick.point.at <= a.clickStart &&
            a.clickStart <= a.clickEnd &&
            a.ended >= a.clickStart,
          "确认、真实安装与定向取消时间线不完整",
        );
        need(
          one.match &&
            one.request === a.beforeClick.point.req_id &&
            one.request !== two.request,
          "进度请求与选中目标不一致",
        );
        if (a.confirmedSuccess)
          need(two.done, "第二项缺少相同归档的完整请求记录");
        assert.deepEqual(a.faults, [], a.faults.join("；"));
      },
    },
    (stage, n) => shot("program-" + n + "-" + stage),
  );
}
