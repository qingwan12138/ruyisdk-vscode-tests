import assert from "node:assert/strict";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { By, InputBox, Workbench } from "vscode-extension-tester";
import {
  browser,
  cfg,
  action,
  expand,
  notice,
  pane,
  search,
  stable,
  visible,
} from "../pages";
import { query } from "../news";
import { sha } from "../planner/input";
import {
  installRecords,
  installsExited,
  requireInstallEvidence,
} from "./install";
import { program } from "./plan";
import {
  executions,
  judge,
  need,
  selectVersion,
  selectedPackage,
  readChoices,
} from "./judge";
import { hash } from "../target";
import { stableDigest } from "./environment";
const now = () => Date.now() / 1000;
const root = dirname(cfg.ruyi);
const evidence = (file: string) => join(cfg.out, file);
const get = (file: string) =>
  fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const events = (): any[] =>
  get(evidence("timing.jsonl"))
    .split("\n")
    .slice(0, -1)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const byOp = (event: string) => events().filter((t) => t.event === event);
const messages = async () =>
  Promise.all(
    (await new Workbench().getNotifications()).map((n) => n.getMessage()),
  );
const shared = process.env.VERIFY_SHARED === "1";
const live = process.env.VERIFY_LIVE === "1";
const { name, category } = selectedPackage(shared, live);
const running = new RegExp(
  "Installing " + name + "|Starting installation",
  "i",
);
const cliState = (v: string) => {
  const pkg = query("list", "--name-contains", name).find(
    (x) => x.category === category && x.name === name,
  );
  const row = pkg?.vers.find((x: any) => x.semver === v);
  need(
    typeof row?.is_installed === "boolean" &&
      typeof row?.is_downloaded === "boolean",
    "CLI 无法确认所选版本的安装和缓存状态",
  );
  return { installed: row.is_installed, downloaded: row.is_downloaded };
};
async function reveal(v: string) {
  const current = await stable((s) => s.rows.length > 0 || !!s.message);
  need(current.rows.includes(category), "缺少 " + name + " 所在分类");
  if (!current.rows.includes(name)) await expand(category);
  let tree = await stable((s) => s.rows.includes(name));
  if (!tree.rows.includes(v)) {
    await expand(name);
    tree = await stable((s) => s.rows.includes(name));
  }
  need(tree.rows.includes(v), "未看到用户选择的版本");
  return tree;
}
async function rowState(v: string) {
  const row = await pane.findItem(v);
  if (!row || !(await row.isDisplayed()))
    throw Error("未定位到可见的同一版本行 " + v);
  await browser.driver.actions().move({ origin: row }).perform();
  const html = (await row.getAttribute("outerHTML")) ?? "";
  if (!html.includes(v)) throw Error("取证时版本行已被替换");
  const button = await row.getActionButton("Install Package");
  const enabled =
    !!button &&
    (await button.isDisplayed()) &&
    (await button.isEnabled()) &&
    (await button.getAttribute("aria-disabled")) !== "true";
  const busy =
    /codicon-loading|codicon-modifier-spin|aria-busy="true"|installing/i.test(
      html,
    );
  return { button, meta: { html, busy, enabled } };
}
async function confirm(v: string, a: any) {
  const { button, meta } = await rowState(v);
  need(button && meta.enabled, "安装按钮不可用");
  await button.click();
  await notice(new RegExp("Install " + name + " .*\\?"), a, "Install", 10000);
  if (!a.notices.at(-1).includes(v)) throw Error("安装版本与确认框不一致");
}
async function installedTree(v: string) {
  const tree = await reveal(v);
  const { meta } = await rowState(v);
  const label = await (await pane.findItem(name))!.getText();
  const installed =
    /\b1\/\d+ installed/.test(label) || /codicon-check\b/.test(meta.html);
  return { tree, meta, label, installed };
}
function pluginLog() {
  const folder = join(cfg.profile, "logs");
  if (!fs.existsSync(folder)) return "";
  return fs
    .readdirSync(folder, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith("RuyiSDK.log"))
    .map((f) => get(join(folder, f)))
    .join("\n");
}
function canReadRelease() {
  const log = pluginLog();
  need(
    !/Failed to fetch GitHub releases/.test(log),
    "插件访问 GitHub Releases 失败，不能比较两次建议",
  );
  return log;
}
async function manage() {
  const status = await visibleStatus();
  if (!status) throw Error("找不到状态栏");
  await status.click();
}
async function visibleStatus() {
  return await browser.driver.wait(
    async () => {
      for (const bar of await browser.driver.findElements(
        By.css(".part.statusbar .statusbar-item"),
      ))
        if (
          (await bar.isDisplayed()) &&
          /Ruyi 0\.54\.0/.test(await bar.getText())
        )
          return bar;
      return false;
    },
    19000,
    "找不到当前 0.54.0 状态栏",
  );
}
async function choices() {
  const box =
    ".quick-input-widget input[placeholder*='Select Ruyi installation']";
  const text = await browser.driver.wait(
    async () => {
      canReadRelease();
      for (const el of await browser.driver.findElements(By.css(box)))
        if (await el.isDisplayed()) {
          const list = await visible(".quick-input-widget .monaco-list");
          const s = await list.getText();
          if (s.includes("0.54.0")) return s;
        }
      return false;
    },
    48000,
    "没有得到真实安装管理列表",
  );
  const labels: string[] = [];
  for (const el of await browser.driver.findElements(
    By.css(".quick-input-widget .monaco-list-row .label-name"),
  )) {
    if (await el.isDisplayed()) {
      const label = (await el.getText()).trim();
      if (label) labels.push(label);
    }
  }
  fs.appendFileSync(
    evidence("choices.jsonl"),
    JSON.stringify({ at: now(), text: String(text), labels }) + "\n",
  );
  return readChoices(String(text), labels);
}
async function closeList() {
  const b = await InputBox.create(5000);
  await b.cancel();
  await browser.driver.wait(
    async () =>
      !(
        await Promise.all(
          (
            await browser.driver.findElements(By.css(".quick-input-widget"))
          ).map((x) => x.isDisplayed()),
        )
      ).some(Boolean),
    5000,
    "安装选择器未关闭",
  );
}
export async function verifyUI(key: string, a: any) {
  const candidate = program().find((x) => x.id === key);
  if (!candidate || cfg.backend !== "real") throw Error("未经审核的复验");
  const { id } = candidate;
  const d = browser.driver,
    gate = join(root, "gate"),
    resume = join(root, "resume");
  let v = "";
  const arm = () => fs.writeFileSync(gate, "0", { flag: "wx" });
  const release = () => fs.writeFileSync(resume, "ok", { flag: "wx" });
  const hold = async (ms: number) => {
    a.gate = await d.wait(
      () => {
        if (id === "S061") canReadRelease();
        return byOp(live ? "active" : "held")[0] ?? false;
      },
      ms,
      "未捕捉到真实操作窗口",
      80,
    );
    need(
      a.gate.parent.endsWith("/code") && a.gate.binary === cfg.binary,
      "监测的进程不属于插件",
    );
  };
  async function resumeGate() {
    need(!byOp("expired").length, "延迟窗口已过期");
    release();
    a.released = await d.wait(
      () => byOp("released")[0] ?? false,
      3000,
      "没有收到释放事件",
      50,
    );
    need(a.released.pid === a.gate.pid, "时序控制进程不匹配");
  }
  let stage = "start";
  a.actions = [];
  a.screens = [];
  a.proposal = sha(candidate.typescript);
  const snap = async () => {
    const file = id + "-" + (a.screens.length + 1) + "-" + stage + ".png";
    fs.writeFileSync(evidence(file), await d.takeScreenshot(), "base64");
    a.screens.push({ stage, at: now(), file });
  };
  let settled: any[] = [];
  const readErrors: unknown[] = [];
  // Preserve the first error's original category, but still collect independent
  // observations and both scheduled screenshots after all installs have exited.
  async function recordInstall(step: string, read: () => Promise<void>) {
    try {
      await read();
    } catch (error) {
      readErrors.push(error);
      a.installEvidence.errors.push({ stage: step, message: String(error) });
    }
  }
  const handlers: Record<string, () => Promise<void>> = {
    capture: async () => {
      if (id === "S038" && a.installEvidence)
        await recordInstall("capture-" + stage, snap);
      else await snap();
    },
    selectPackage: async () => {
      if (shared && id !== "S038") throw Error("仅 S038 可以指定共用对照包");
      a.unpaused = live;
      a.package = { name, category, shared };
      const prior: string[] = shared
        ? get(evidence("preflight.jsonl"))
            .split(/\r?\n/)
            .filter(Boolean)
            .map((l) => JSON.parse(l))
            .filter((p) => p.category === category && p.name === name)
            .flatMap((p) =>
              p.vers
                .filter((r: any) => r.remarks?.includes("latest"))
                .map((r: any) => r.semver),
            )
        : cfg.expected.versions;
      v = selectVersion(
        query("list", "--name-contains", name),
        prior,
        shared,
        live,
      );
      a.version = v;
      a.before = cliState(v);
      need(
        !a.before.installed && !a.before.downloaded,
        "所选包必须未安装且无缓存",
      );
      await search(name);
      a.rowBefore = await reveal(v);
      a.original = (await rowState(v)).meta;
      need(a.original.enabled && !a.original.busy, "缺少初始可见安装入口");
    },
    holdVersion: async () => arm(),
    holdInstall: async () => arm(),
    install: async () => confirm(v, a),
    pendingVersion: async () => {
      await hold(6000);
      need(
        a.gate.n === 1 && a.gate.value.includes("0.55.0"),
        "未观测到真实 CLI 的版本结果",
      );
      await notice(running, a, undefined, 5000);
    },
    cancel: async () => {
      await notice(running, a, "Cancel", 4500);
      a.cancelAt = now();
      await d.sleep(330);
    },
    releaseVersion: async () => {
      // The waiting --version process keeps its open script. Subsequent installs run
      // the original, verified executable directly, eliminating interpreter latency.
      const next = join(root, "direct");
      fs.linkSync(cfg.binary, next);
      assert.equal(hash(next), stableDigest);
      fs.renameSync(next, cfg.ruyi);
      a.direct = { path: cfg.ruyi, sha256: hash(cfg.ruyi), at: now() };
      assert.equal(a.direct.sha256, stableDigest);
      await resumeGate();
    },
    observeStop: async () => {
      await notice(
        /Failed to install package|Successfully installed|cancell?ed/i,
        a,
        undefined,
        18000,
      );
      a.cancelNotice = a.notices.at(-1);
      await d.sleep(1350);
      a.stopped = !(await messages()).some((m) => running.test(m));
      a.afterCancel = cliState(v);
      a.auditBeforeRetry = get(evidence("launches.log"))
        .split("\n")
        .filter((s) => s.includes('"install"'));
      a.retryAt = now();
    },
    retry: async () => {
      if (!a.afterCancel.installed) await confirm(v, a);
    },
    observeRetry: async () => {
      if (!a.afterCancel.installed)
        await notice(/Successfully installed wlink/i, a, undefined, 150000);
      await d.sleep(1250);
      a.retryState = cliState(v);
      a.retryTree = await installedTree(v);
      a.retry =
        !a.afterCancel.installed &&
        a.retryTree.installed &&
        a.retryState.installed;
      const log = get(evidence("launches.log"));
      a.launches = executions(log, cfg.ruyi, v);
      assert.equal(hash(cfg.ruyi), stableDigest);
      a.realStarts = executions(log, cfg.ruyi, v).filter(
        (t) => t >= a.direct.at,
      );
      a.lateLaunch = a.launches.filter(
        (time: number) => time >= a.released.at && time < a.retryAt,
      ).length;
      a.retryLaunch = a.launches.filter(
        (time: number) => time >= a.retryAt,
      ).length;
      a.binaryBeforeRetry = a.realStarts.filter(
        (time: number) => time < a.retryAt,
      ).length;
    },
    observeBusy: async () => {
      await hold(15000);
      need(
        a.gate.state === (live ? "running" : "stopped") &&
          a.gate.program === cfg.binary,
        "未观测到首次真实 CLI 处于预期状态",
      );
      await notice(running, a, undefined, 10000);
      await d.sleep(450);
      await reveal(v);
      a.during = (await rowState(v)).meta;
      a.busy = a.during.busy;
    },
    repeatIfEnabled: async () => {
      need(!byOp("expired").length, "第一次安装已失去控制");
      a.repeatAvailable = (await rowState(v)).meta.enabled;
      if (a.repeatAvailable) {
        await confirm(v, a);
        a.secondConfirmAt = now();
        const until = Date.now() + 4200;
        while (!byOp("concurrent-exec").length && Date.now() < until)
          await d.sleep(100);
      }
      // /proc can disappear between polling the state and reading the exe.
      // A missed window must block acceptance, but not erase exit evidence.
      const proc = "/proc/" + a.gate.child;
      const at = now();
      if (live) a.aliveAt = at;
      try {
        const status = fs.readFileSync(proc + "/status", "utf8");
        a.firstProcess = {
          at,
          child: a.gate.child,
          parent: Number(/\nPPid:\s*(\d+)/.exec(status)?.[1]),
          state: /\nState:\s*(\w)/.exec(status)?.[1],
          program: fs.readlinkSync(proc + "/exe"),
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        a.processReadError = String(error);
      }
      const p = a.firstProcess;
      const same = p?.parent === a.gate.pid && p?.program === cfg.binary;
      if (live) a.firstAlive = same && /^[RSD]$/.test(p.state);
      else a.firstStillHeld = same && p.state === "T";
    },
    releaseInstall: async () => {
      if (!live) await resumeGate();
    },
    observeFinish: async () => {
      try {
        await d.wait(() => installsExited(events()), 165000, "安装进程未退出");
        await d.sleep(1850);
      } finally {
        settled = events();
        if (live)
          a.released = settled.find(
            (t) => t.event === "exit" && t.pid === a.gate.pid,
          );
        Object.assign(
          a,
          installRecords(a, settled, cfg.version === "0.1.8", (n) =>
            get(evidence("install-" + n + ".stderr")),
          ),
        );
      }
      need(installsExited(settled), "仍有安装进程未退出，不能刷新索引");
      await recordInstall("terminal", async () => {
        a.terminal = await messages();
      });
      await recordInstall("afterInstall", async () => {
        a.afterInstall = cliState(v);
      });
    },
    refreshAndCheck: async () => {
      need(isDeepStrictEqual(settled, events()), "刷新前安装进程记录又有变化");
      await recordInstall("refresh", async () => {
        await action("Update Package Manager Index");
        await notice(
          /Package index updated successfully/i,
          a,
          undefined,
          45000,
        );
        await d.sleep(1250);
      });
      await recordInstall("afterRefreshCli", async () => {
        a.afterRefreshCli = cliState(v);
      });
      await recordInstall("afterRefresh", async () => {
        a.afterRefresh = await installedTree(v);
        a.finalBusy = a.afterRefresh.meta.busy;
        if (a.afterInstall)
          a.finish = a.afterInstall.installed && a.afterRefresh.installed;
      });
    },
    observeOld: async () => {
      await manage();
      a.initial = await choices();
      need(
        a.initial.old && !a.initial.new && a.initial.offer,
        "初始状态未展示完整旧版与升级建议",
      );
    },
    holdScan: async () => {
      await closeList();
      arm();
    },
    openFirst: async () => {
      await manage();
      await hold(44000);
      need(
        a.gate.n === 3 && a.gate.value.includes("0.54.0"),
        "未暂停旧安装扫描",
      );
    },
    publishInstalled: async () => {
      const bin = join(process.env.HOME!, ".local", "bin");
      fs.mkdirSync(bin, { recursive: true });
      const dest = join(bin, "ruyi");
      fs.copyFileSync(
        join(root, "staged", "ruyi"),
        dest,
        fs.constants.COPYFILE_EXCL,
      );
      fs.chmodSync(dest, 0o755);
      a.newHash = hash(dest);
      assert.equal(a.newHash, stableDigest);
      a.availableAt = now();
    },
    openSecond: manage,
    readNew: async () => {
      a.newer = await choices();
      a.secondAt = now();
    },
    releaseScan: async () => {
      await closeList();
      await resumeGate();
    },
    readLate: async () => {
      a.late = await choices();
      a.lateAt = now();
    },
    confirmLatest: async () => {
      await closeList();
      await manage();
      a.final = await choices();
      a.scans = canReadRelease()
        .split(/\r?\n/)
        .filter((l) =>
          /Scanning for Ruyi|Found \d+ Ruyi installation|Fetched \d+ releases/.test(
            l,
          ),
        );
      need(
        a.scans.filter((l: string) => l.includes("Fetched ")).length >= 8,
        "缺少每一次检查对应的真实发行信息",
      );
    },
    verify: async () => {
      if (id === "S038") {
        if (readErrors.length) throw readErrors[0];
        need(
          isDeepStrictEqual(settled, events()),
          "刷新后安装进程记录又有变化",
        );
        requireInstallEvidence(a);
      }
      a.faults = judge(id, a);
      assert.deepEqual(a.faults, [], a.faults.join("；"));
    },
  };
  try {
    for (const op of candidate.ops) {
      if (op !== "capture") stage = op;
      a.actions.push({ op, at: now() });
      await handlers[op]();
    }
  } finally {
    if (!live && fs.existsSync(gate) && !fs.existsSync(resume)) release();
    a.trace = events();
  }
}
