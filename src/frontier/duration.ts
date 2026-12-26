import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { Workbench } from "vscode-extension-tester";
import {
  browser,
  cfg,
  expand,
  notice,
  pane,
  stable,
  openPackages,
} from "../pages";
import { hash } from "../target";
import { need } from "../reach/judge";
import { notificationButton } from "../reach/original-ui";
import { live } from "../explore/recover";
import { calls } from "./parallel-observe";
import {
  matchesRunning,
  matchExec,
  transfer,
  type Mark,
} from "./parallel-judge";
import { pinned, type Target } from "./storage-judge";
import { withDuration } from "./duration-data";
import { boundary, summary, type Outcome } from "./duration-judge";
import { messages } from "./venv-wizard";

function list(t: Target, phase: string) {
  const raw = execFileSync(
    cfg.binary,
    ["--porcelain", "list", "--name-contains", t.name],
    { encoding: "utf8", timeout: 30000, maxBuffer: 16000000 },
  );
  fs.writeFileSync(join(cfg.out, "S039-" + phase + ".jsonl"), raw, {
    flag: "wx",
  });
  const rows = raw
    .trim()
    .split(/\r?\n/)
    .map((s) => JSON.parse(s));
  assert.deepEqual(pinned(rows, "wlink"), t, "读取到不同的目标版本或校验信息");
  const pkg = rows.find(
    (r) =>
      r.ty === "pkglistoutput-v1" &&
      r.name === t.name &&
      r.category === t.category,
  );
  const vers = pkg.vers.filter((v: any) => v.semver === t.version);
  need(
    vers.length === 1 && typeof vers[0].is_installed === "boolean",
    "清单无法提供安装状态",
  );
  return {
    versions: pkg.vers
      .filter((v: any) => v.is_installed)
      .map((v: any) => v.semver),
    installed: vers[0].is_installed,
    downloaded: vers[0].is_downloaded,
  };
}
async function reveal(t: Target) {
  let tree = await stable((s) => s.rows.length > 0);
  for (const [parent, child] of [
    [t.category, t.name],
    [t.name, t.version],
  ]) {
    need(tree.rows.includes(parent), "侧栏缺少 " + parent);
    if (!tree.rows.includes(child)) {
      await expand(parent);
      tree = await stable((s) => s.rows.includes(parent));
    }
    need(tree.rows.includes(child), "未能定位 " + child);
  }
  const row = await pane.findItem(t.version);
  need(row && (await row.isDisplayed()), "目标版本未显示");
  await browser.driver.actions().move({ origin: row }).perform();
  const button = await row.getActionButton("Install Package"),
    remove = await row.getActionButton("Uninstall Package");
  const active = async (b: typeof button) =>
    !!b &&
    (await b.isDisplayed()) &&
    (await b.isEnabled()) &&
    (await b.getAttribute("aria-disabled")) !== "true";
  const html = (await row.getAttribute("outerHTML")) ?? "";
  need(
    html.includes(t.category + "/" + t.name + "@" + t.version),
    "选择的版本行身份不匹配",
  );
  return {
    button,
    view: {
      tree,
      install: await active(button),
      uninstall: await active(remove),
      busy: /codicon-loading|codicon-modifier-spin|aria-busy="true"|installing/i.test(
        html,
      ),
      check: /\bcodicon-check\b/.test(html),
    },
  };
}

export async function durationUI(a: any) {
  const root = process.env.TEST_RESOURCES,
    setup = cfg.durationSetup;
  const cancel = cfg.frontier?.key === "S039-cancel";
  need(
    root &&
      /^\/tmp\/p0-[A-Za-z0-9]{6}$/.test(root) &&
      cfg.workspace === root + "/workspace" &&
      cfg.binary === root + "/bin/ruyi" &&
      cfg.calls === root + "/trace/calls.jsonl" &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.backend === "real" &&
      (cancel || cfg.frontier?.key === "S039-finish") &&
      setup?.target?.name === "wlink",
    "长下载仅在受控回环中安装本轮核验过的真实 wlink",
  );
  const d = browser.driver,
    t: Target = setup.target;
  a.source = setup;
  a.scope =
    "官方原包与 SHA-256、0.55.0 真实 CLI、原版 VSIX 的可见安装按钮。唯一改动为临时清单中本机限速地址。未修改插件、CLI、进度流或系统时钟。";
  const dist = join(root, "home/.cache/ruyi/distfiles", t.file);
  const exe = join(
    root,
    "home/.local/share/ruyi/binaries/x86_64/wlink-" + t.version,
    "bin/wlink",
  );
  const shot = async (phase: string) => {
    const image = "S039-" + phase + ".png";
    fs.writeFileSync(join(cfg.out, image), await d.takeScreenshot(), {
      encoding: "base64",
      flag: "wx",
    });
    (a.screens ??= []).push({ image, at: Date.now() });
  };
  await openPackages();
  await stable((s) => s.rows.length > 0);
  a.initial = list(t, "initial");
  need(
    !a.initial.versions.length &&
      !a.initial.downloaded &&
      !fs.existsSync(exe) &&
      !fs.existsSync(dist),
    "正式试验必须从无下载、无安装开始",
  );
  a.timeline = [];
  a.terminal = [];
  const pattern = matchesRunning(t);
  const note = async () => {
    const notes = (await messages()).filter((s) => s.includes(t.name)),
      at = Date.now();
    const shown = notes.filter((n) => pattern.test(n)).length === 1;
    const prev = a.timeline.at(-1)?.notes ?? [];
    for (const text of notes)
      if (!prev.includes(text)) {
        const kind =
          text.replace(/^✓\s*/, "") ===
          "Successfully installed " + t.name + " " + t.version
            ? "success"
            : /cancell?ed/i.test(text)
              ? "cancelled"
              : /Failed to install/.test(text)
                ? "failed"
                : "";
        if (kind) a.terminal.push({ at, kind, text });
      }
    const sample = { at, shown, notes };
    a.timeline.push(sample);
    return sample;
  };
  await withDuration(root, setup, cfg.out, a, async (url) => {
    const { button, view } = await reveal(t);
    a.initialTree = view;
    need(
      button && view.install && !view.busy && !view.uninstall,
      "未看到正确安装入口",
    );
    await shot("ready");
    a.opened = Date.now();
    await button.click();
    const title = "Install " + t.name + " " + t.version + "?";
    await notice(
      new RegExp("^" + title.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&") + "$"),
      a,
      "Install",
      12000,
    );
    a.confirmed = Date.now();
    await d.wait(
      async () => {
        await note();
        return !!a.mirror.started || !!a.terminal.length;
      },
      35000,
      "点击安装后无真实本地下载",
      180,
    );
    need(
      a.mirror.started &&
        a.mirror.started >= a.opened &&
        a.mirror.requests === 1,
      "安装未进入本轮限速服务或在传输前已终止",
    );
    const start = a.mirror.started;
    let mark: Mark | undefined;
    if (cancel) {
      [mark] = matchExec(calls(), [t], cfg.binary);
      a.mark = mark;
    }
    const logPath = join(
      cfg.out,
      mark ? "install-" + mark.pid + ".stderr" : "install.stderr",
    );
    const log = () =>
      fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
    const size = () => fs.lstatSync(dist, { throwIfNoEntry: false })?.size ?? 0;
    await shot("started");
    // Preserve the trace even when the plugin ends the task too early.
    const moments = [45000, 293000, 297500, 301000, 309000];
    while (
      Date.now() - start < 312000 &&
      !a.terminal.length &&
      !a.mirror.aborted &&
      !a.mirror.finished
    ) {
      const now = await note(),
        elapsed = now.at - start;
      const next = moments[0];
      if (next && elapsed >= next) {
        await shot("t" + Math.round(next / 1000));
        moments.shift();
      }
      if (elapsed >= 286000)
        (a.edge ??= []).push({
          at: now.at,
          size: size(),
          sent: a.mirror.sent,
          shown: now.shown,
        });
      await d.sleep(elapsed > 285000 ? 400 : 1300);
    }
    a.boundaryAt = Date.now();
    const lines = log()
      .split("\n")
      .slice(0, -1)
      .filter((s) => s.startsWith("{"))
      .map((s) => JSON.parse(s));
    const req = lines.filter((e) => e.ty === "downloadrequest-v1");
    need(
      req.length === 1 &&
        req[0].url === url &&
        req[0].dest_path === dist &&
        req[0].req_id,
      "未观测到真实 CLI 对本次限定 URL 的唯一请求",
    );
    const client = lines.filter((e) => e.ty === "downloadprogress-v1");
    need(
      client.every(
        (p) => p.req_id === req[0].req_id && p.total_bytes === t.bytes,
      ),
      "进度混入其他请求",
    );
    a.request = req[0];
    a.client = client.map((e) => ({
      at: Math.floor(e.t / 1000),
      bytes: e.progress_bytes,
    }));
    if (
      a.boundaryAt - start < 309000 &&
      a.terminal.length &&
      a.client.length > 3
    ) {
      await shot("early-end");
      assert.fail(
        "实测下载在五分钟边界验证完成前已出现终态，需核对超时与其他错误",
      );
    }
    boundary({
      start,
      at: a.boundaryAt,
      total: t.bytes,
      samples: a.mirror.samples,
      client: a.client,
      observations: a.timeline,
    });
    const cancelButton = await notificationButton(
      pattern,
      "Cancel",
      (a.buttonSamples = []),
    );
    a.cancelNotice = await d.executeScript<string>(
      (el: HTMLElement) =>
        el
          .closest(".notification-list-item,.monaco-list-row")
          ?.querySelector<HTMLElement>(".notification-list-item-message")
          ?.innerText.trim() ?? "",
      cancelButton,
    );
    a.cancelReady = pattern.test(a.cancelNotice);
    need(
      a.cancelReady && !a.mirror.finished && !a.terminal.length,
      "取消入口与当前正在下载的任务不一致",
    );
    await shot("cancel-ready");
    if (mark) {
      a.liveAtAction = live(mark);
      need(
        a.liveAtAction.some((p: any) => p.id === String(mark!.pid)),
        "点击前未发现本次安装进程",
      );
      await d.executeScript((el: HTMLElement) => {
        (window as any).__s039click = false;
        el.addEventListener(
          "click",
          (e) => {
            (window as any).__s039click = e.isTrusted;
          },
          { once: true, capture: true },
        );
      }, cancelButton);
      a.actionAt = Date.now();
      await cancelButton.click();
      a.clicked = await d.executeScript("return window.__s039click");
      await shot("after-click");
    }
    const installs = () =>
      calls().filter(
        (e) =>
          e.args?.includes("install") &&
          e.binary === cfg.binary &&
          e.parent?.endsWith("/code"),
      );
    const until = Date.now() + (cancel ? 22000 : 105000);
    do {
      await note();
      if (
        a.terminal.length &&
        (mark
          ? !live(mark).length && a.mirror.aborted
          : installs().length && a.mirror.finished)
      )
        break;
      await d.sleep(300);
    } while (Date.now() < until);
    await shot("terminal");
    a.ended = Date.now();
    a.installCalls = installs();
    need(a.installCalls.length === 1, "未能独立验证唯一的用户安装调用");
    const call = a.installCalls[0];
    assert.deepEqual(call.args, ["--porcelain", "install", t.spec]);
    need(
      call.started * 1000 >= a.opened && call.started * 1000 <= start,
      "用户安装与传输顺序不符",
    );
    if (mark) a.processAfter = live(mark);
    else
      need(
        call.fetcher === "requests" &&
          Number.isInteger(call.exit) &&
          call.elapsed > 300,
        "未取得超过五分钟的真实安装进程退出码",
      );
    need(
      mark ? !a.processAfter.length : Number.isInteger(call.exit),
      "安装仍在执行，拒绝刷新",
    );
    const sizes = [size()];
    for (let i = 0; i < 4; i++) {
      await d.sleep(550);
      sizes.push(size());
      await note();
    }
    a.afterSizes = sizes;
    const stream = (a.stream = transfer(log(), t));
    need(
      stream.request === req[0].req_id && stream.match && stream.file === dist,
      "最终传输与跨五分钟的样本不同",
    );
    a.after = list(t, "after");
    const refresh = Date.now() / 1000;
    await new Workbench().executeCommand("RuyiSDK: Reload Package Tree UI");
    a.refreshCall = await d.wait(
      () =>
        calls().find(
          (c) =>
            c.started >= refresh &&
            c.binary === cfg.binary &&
            c.args.includes("list") &&
            c.parent?.endsWith("/code") &&
            c.exit === 0,
        ),
      26000,
      "未证实新列包请求",
    );
    a.reloaded = (await reveal(t)).view;
    a.final = list(t, "final");
    a.dist = fs.existsSync(dist) ? { size: size(), sha: hash(dist) } : null;
    a.exe =
      fs.existsSync(exe) &&
      fs.realpathSync(exe) === exe &&
      fs.statSync(exe).isFile() &&
      !!(fs.statSync(exe).mode & 0o111);
    await shot("reloaded");
    const v = a.reloaded,
      ok = a.final.installed;
    a.outcome = {
      mode: cancel ? "cancel" : "finish",
      terminal: a.terminal[0]?.kind ?? "none",
      cancelReady: a.cancelReady,
      exit: call.exit ?? null,
      complete: stream.done,
      installed: ok,
      executable: a.exe,
      mirrorComplete: !!a.mirror.finished && a.mirror.sent === t.bytes,
      processGone: mark ? !a.processAfter.length : call.exit !== undefined,
      cliBytes: stream.bytes ?? 0,
      total: t.bytes,
      distMatch: a.dist?.size === t.bytes && a.dist.sha === t.sha,
      refreshed:
        a.after.installed === ok &&
        a.final.versions.length === (ok ? 1 : 0) &&
        v.install === !ok &&
        v.uninstall === ok &&
        v.check === ok,
      busy: v.busy || (await note()).shown,
      successCount: a.terminal.filter((s: any) => s.kind === "success").length,
      nonzeroProof:
        !!a.liveAtAction?.length &&
        !!a.actionAt &&
        a.mirror.aborted >= a.actionAt,
      clicked: a.clicked,
      interrupted: !!a.mirror.aborted && !a.mirror.finished,
      stopped: new Set(sizes).size === 1,
    } satisfies Outcome;
    a.faults = summary(a.outcome);
    assert.deepEqual(a.faults, [], a.faults.join("；"));
  });
}
