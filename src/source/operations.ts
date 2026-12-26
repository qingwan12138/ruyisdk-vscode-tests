import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import path from "node:path";
import type { Trial } from "./records";
import { source } from "./reference";
type Document = { content: string; language: string; preview: boolean };
type Loader = typeof import("./fixtures").load;
type Translate = (value: string, ...args: string[]) => string;
type Check = (
  id: string,
  variant: string,
  body: (e: Trial["evidence"]) => Promise<void>,
) => Promise<void>;

export function singleTerminal(actual: string[], wanted: string) {
  assert.deepEqual(
    actual,
    [wanted],
    "一次操作只应出现一个与最终状态相符的终态提示",
  );
}
export function exclusiveInstall(o: {
  starts: number;
  ended: boolean;
  cleared: boolean;
}) {
  assert.equal(o.starts, 1);
  assert.ok(o.ended && o.cleared);
}
export function onlySelected(documents: Document[], details: string) {
  assert.deepStrictEqual(documents, [
    { content: details, language: "text", preview: false },
  ]);
}
const tick = () => new Promise<void>((ok) => setImmediate(ok));
async function settle() {
  // Drain promise continuations and VS Code's asynchronous already-cancelled token listener.
  await tick();
  await new Promise<void>((ok) => setTimeout(ok, 15));
  await tick();
}
class Token {
  private emitter = new EventEmitter();
  isCancellationRequested = false;
  token = this;
  cancel() {
    this.isCancellationRequested = true;
    this.emitter.emit("cancel");
  }
  onCancellationRequested(fn: () => void) {
    if (this.isCancellationRequested) setImmediate(fn);
    else this.emitter.on("cancel", fn);
    return { dispose: () => this.emitter.off("cancel", fn) };
  }
  dispose() {
    this.emitter.removeAllListeners();
  }
}
class Child extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kills = 0;
  constructor(
    readonly args: string[],
    readonly trace: string[],
  ) {
    super();
  }
  kill() {
    this.trace.push("kill " + this.args.join(" "));
    this.kills++;
    return true;
  }
  exit(code: number, output = "", error = "") {
    if (output) this.stdout.emit("data", output);
    if (error) this.stderr.emit("data", error);
    this.trace.push("exit " + code + " " + this.args.join(" "));
    this.emit("close", code);
  }
}
const sample = "toolchain/example",
  version = "1.2.3";
const command = "install";
const root = "/isolated/workspace";
const versionData = "0.56.0\n";
const packageData = JSON.stringify({
  ty: "pkglistoutput-v1",
  category: "source",
  name: "demo",
  vers: [{ semver: "1.2.3" }],
});
function make(
  load: Loader,
  t: Translate,
  e: Trial["evidence"],
  native: boolean,
  extra = false,
) {
  const hostEnv: Record<string, string> = extra
    ? { P3_SENTINEL: "control", RUYI_OVERRIDE_FETCHER: "custom" }
    : {};
  const spawns: { args: string[]; env: Record<string, string> }[] = [];
  const confirmed: string[] = [],
    marked: string[] = [];
  if (extra) Object.assign(e, { spawns, confirmed, marked });
  const tasks: Child[] = [],
    timers = new Map<number, { at: number; fn: () => void }>(),
    commands = new Map<string, (...args: any[]) => Promise<boolean>>();
  let clock = 0,
    counter = 0,
    paused = false,
    waiting = false;
  const trace: string[] = [],
    documents: Document[] = [],
    terminal: string[] = [],
    infos: string[] = [],
    cleared: string[] = [];
  const notices: {
    message: string;
    view: string;
    choose: (s?: string) => void;
  }[] = [];
  const reports: { title: string; open: boolean; updates: object[] }[] = [];
  const tokens: (Token | import("vscode").CancellationTokenSource)[] = [];
  Object.assign(e, {
    trace,
    documents,
    terminal,
    infos,
    cleared,
    notices,
    reports,
  });
  const processFake = {
    spawn: (filepath: string, args: string[], options: any) => {
      assert.equal(filepath, "/isolated/ruyi");
      assert.equal(options.shell, false);
      if (extra) spawns.push({ args: [...args], env: { ...options.env } });
      const child = new Child([...args], trace);
      tasks.push(child);
      trace.push("start " + args.join(" "));
      if (args.includes("--version") && !paused)
        queueMicrotask(() => child.exit(0, versionData));
      if (args.includes("list"))
        queueMicrotask(() => child.exit(0, packageData));
      return child;
    },
  };
  const clockBindings = {
    process: { env: hostEnv },
    setTimeout: (fn: () => void, ms: number) => {
      const id = ++counter;
      timers.set(id, { at: clock + ms, fn });
      return id;
    },
    clearTimeout: (id: number) => timers.delete(id),
  };
  const provider = {
    markPackageInstalling: (name: string, v: string) =>
      marked.push(name + "@" + v),
    unmarkPackageInstalling: (name: string, v: string) =>
      cleared.push(name + "@" + v),
    shallowRefresh: async () => {
      trace.push("tree refresh");
    },
  };
  const vscode = {
    ProgressLocation: { Notification: 15 },
    EventEmitter: native
      ? require("vscode").EventEmitter
      : class {
          event = () => {};
          dispose() {}
        },
    FileType: { Directory: 2 },
    l10n: { t },
    Uri: { file: (fsPath: string) => ({ fsPath, scheme: "file" }) },
    workspace: {
      ...(extra
        ? { workspaceFolders: [{ uri: { fsPath: root, scheme: "file" } }] }
        : {}),
      fs: { stat: async () => ({ type: 2 }) },
      openTextDocument: async (doc: Document) => doc,
    },
    commands: {
      registerCommand: (
        key: string,
        action: (...args: any[]) => Promise<boolean>,
      ) => {
        commands.set(key, action);
        return { dispose() {} };
      },
    },
    window: {
      showQuickPick: async (items: string[]) => items[0],
      onDidCloseTerminal: () => ({ dispose() {} }),
      showInformationMessage: async (
        message: string,
        _?: unknown,
        yes?: string,
      ) => {
        if (extra && yes === "Install") {
          confirmed.push(message);
          return yes;
        }
        infos.push(message);
        terminal.push("success");
      },
      showTextDocument: async (doc: Document, opts: { preview: boolean }) => {
        documents.push({ ...doc, preview: opts.preview });
      },
      showErrorMessage: (message: string, view: string) => {
        terminal.push("error");
        const choice = new Promise<string | undefined>((choose) =>
          notices.push({ message, view, choose }),
        );
        if (!waiting) notices.at(-1)!.choose();
        return choice;
      },
      withProgress: async (
        opts: { title: string; cancellable: boolean },
        fn: (p: object, token: object) => Promise<unknown>,
      ) => {
        const report = {
          title: opts.title,
          open: true,
          updates: [] as object[],
        };
        reports.push(report);
        const token = native
          ? new (require("vscode").CancellationTokenSource)()
          : new Token();
        tokens.push(token);
        try {
          return await fn(
            { report: (x: object) => report.updates.push(x) },
            token.token,
          );
        } finally {
          report.open = false;
          trace.push("ended " + opts.title);
        }
      },
    },
  };
  const sdk = load(
    "ruyi/index",
    {
      vscode,
      path: path.posix,
      child_process: processFake,
      "fs/promises": { constants: { X_OK: 1 }, access: async () => {} },
      "../common/configuration": {
        configuration: { ruyiPath: "/isolated/ruyi" },
      },
      "../common/logger": {
        logger: { warn: (text: string) => trace.push(text) },
      },
    },
    clockBindings,
  );
  const helpers = load("common/helpers", {
    vscode,
    "../ruyi": sdk,
    "./curl.helper": load("common/curl.helper", {}),
    "./format.helper": load("common/format.helper", {}),
  });
  const deps = {
    vscode,
    path: path.posix,
    "../ruyi": sdk,
    "../common/helpers": helpers,
    "../common/notification.helper": load("common/notification.helper", {
      vscode,
    }),
    "./package-tree.provider": { VersionItem: class {} },
  };
  const install = load("packages/install.command", deps);
  const extract = load("packages/extract.command", deps);
  const refresh = load("packages/refresh.command", deps);
  refresh.default({ subscriptions: [] }, provider);
  if (extra) install.default({ subscriptions: [] }, provider);
  function all(cmd: string) {
    return tasks.filter((child) => child.args.includes(cmd));
  }
  function task(cmd: string) {
    const current = all(cmd).at(-1);
    if (!current)
      throw Error("脚本未观测到 " + cmd + " 子进程，轨迹 " + trace.join(", "));
    return current;
  }
  function advance(delta: number) {
    clock += delta;
    trace.push("ms " + clock);
    for (const [id, timer] of timers)
      if (timer.at <= clock) {
        timers.delete(id);
        timer.fn();
      }
  }
  function choice(i: number, details: boolean) {
    if (!notices[i]) throw Error("缺少第 " + (i + 1) + " 条通知");
    notices[i].choose(details ? notices[i].view : undefined);
  }
  return {
    reports,
    terminal,
    infos,
    trace,
    documents,
    notices,
    cleared,
    all,
    task,
    advance,
    choice,
    hostEnv,
    spawns,
    confirmed,
    marked,
    list: () => sdk.default.list(),
    fromCommand: () =>
      commands.get("ruyi.packages.install")!([sample, version]),
    refresh: provider.shallowRefresh,
    create: async () => {
      const service = serviceFor(vscode, helpers, sdk, {}, trace);
      const updates: object[] = [];
      (e.venvProgress ??= []).push(updates);
      try {
        return await service.createVenv(
          { profile: "generic", path: "./venv", toolchains: ["gnu"] },
          { report: (v: object) => updates.push(v) },
        );
      } finally {
        service.dispose();
      }
    },
    hold: (hold: boolean) => {
      waiting = hold;
    },
    pause: (hold: boolean) => {
      paused = hold;
    },
    cancel: (index = 0) => {
      trace.push("cancel " + index);
      tokens[index].cancel();
    },
    install: () =>
      install.installPackage(
        provider,
        sample,
        version,
        true,
      ) as Promise<boolean>,
    extract: () =>
      extract.extractPackage(provider, vscode.Uri.file(root)) as Promise<void>,
    update: () => commands.get("ruyi.packages.refresh")!(),
    close: () => {
      for (const token of tokens) token.dispose();
      timers.clear();
    },
  };
}
async function bounded<T>(p: Promise<T>) {
  let id: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, bad) => {
        id = setTimeout(
          () => bad(Error("命令替身未结束，保留轨迹待核查")),
          3000,
        );
      }),
    ]);
  } finally {
    if (id) clearTimeout(id);
  }
}
export async function operations(
  run: Check,
  load: Loader,
  en: Translate,
  native: boolean,
) {
  const zh: Record<string, string> = JSON.parse(
    source("l10n/bundle.l10n.zh-cn.json"),
  );
  const langs = {
    en,
    zh: (s: string, ...args: string[]) => en(zh[s] ?? s, ...args),
  };
  const check = (
    id: string,
    variant: string,
    fn: (h: ReturnType<typeof make>, e: Trial["evidence"]) => Promise<void>,
    t = en,
  ) =>
    run(id, variant, async (e) => {
      const h = make(load, t, e, native);
      try {
        await fn(h, e);
      } finally {
        h.close();
      }
    });
  await check("S035", "版本响应前取消并重试", async (h, e) => {
    h.pause(true);
    const p = h.install();
    await tick();
    assert.equal(h.reports[0].open, true);
    assert.equal(h.reports[0].updates.length, 1);
    assert.equal(h.all(command).length, 0);
    h.cancel();
    h.task("--version").exit(0, versionData);
    await settle();
    e.lateStarts = h.all(command).length;
    e.first = await bounded(p);
    e.ended = !h.reports[0].open;
    h.pause(false);
    const q = h.install();
    await tick();
    h.task(command).exit(0);
    e.retry = await bounded(q);
    assert.equal(e.lateStarts, 0, "取消后释放版本响应仍启动了 install");
    assert.equal(e.first, false);
    assert.ok(e.ended && e.retry);
  });
  for (const [name, mode] of [
    ["先取消后正常退出", "before"],
    ["先退出后取消", "after"],
    ["异常结束", "failure"],
    ["取消后延迟退出", "delay"],
    ["忽略首次终止并产生迟到输出", "late"],
  ] as const) {
    await check("S036", name, async (h, e) => {
      const p = h.install();
      await tick();
      const child = h.task(command);
      if (mode === "after") {
        child.exit(0);
        h.cancel();
      } else if (mode === "failure") {
        child.exit(1, "", "fixture failed");
        h.cancel();
      } else {
        h.cancel();
        if (mode === "delay" || mode === "late") await settle();
        if (mode === "late")
          child.stdout.emit(
            "data",
            JSON.stringify({
              ty: "downloadprogress-v1",
              total_bytes: 512,
              progress_bytes: 256,
            }) + "\n",
          );
        child.exit(mode === "before" ? 0 : 1);
      }
      e.returned = await bounded(p);
      const updates = h.reports[0].updates.length;
      child.stderr.emit("data", "late output\n");
      child.emit("close", e.returned ? 1 : 0);
      await tick();
      e.kills = child.kills;
      exclusiveInstall({
        starts: h.all(command).length,
        ended: !h.reports[0].open,
        cleared: h.cleared.length === 1,
      });
      assert.equal(h.reports[0].updates.length, updates);
      assert.equal(e.returned, mode === "after");
      if (mode === "after" || mode === "failure")
        singleTerminal(h.terminal, mode === "after" ? "success" : "error");
      else {
        assert.equal(child.kills, 1);
        assert.ok(
          !h.terminal.includes("error") && !h.terminal.includes("success"),
          "取消不应提示普通安装错误或成功",
        );
      }
    });
  }
  await check("S040", "300 秒解压超时与安装独立", async (h, e) => {
    const install = h.install(),
      extract = h.extract();
    await tick();
    const a = h.task(command),
      b = h.task("extract");
    h.advance(299999);
    e.before = [a.kills, b.kills];
    h.advance(2);
    e.after = [a.kills, b.kills];
    b.exit(1);
    await bounded(extract);
    e.installActive = h.reports[0].open;
    h.cancel();
    a.exit(1);
    e.installed = await bounded(install);
    assert.deepEqual(e.before, [0, 0]);
    assert.deepEqual(e.after, [0, 1]);
    assert.ok(e.installActive);
    assert.equal(a.kills, 1);
    assert.equal(e.installed, false);
    assert.ok(h.reports.every((r) => !r.open));
  });
  for (const [lang, t] of Object.entries(langs))
    for (const details of ["sample line 1\nsample line 2", ""]) {
      await check(
        "S041",
        lang + (details ? " 多行诊断" : " 无输出"),
        async (h, e) => {
          h.hold(true);
          const p = h.install();
          await tick();
          h.task(command).exit(1, "", details);
          await settle();
          e.endedBeforeChoice = !h.reports[0].open;
          const q = h.install();
          await tick();
          e.retryStarted = h.all(command).length === 2;
          h.task(command).exit(0);
          e.retry = await bounded(q);
          h.choice(0, true);
          e.failedReturn = await bounded(p);
          assert.equal(e.failedReturn, false);
          assert.equal(
            h.notices[0].message,
            t('Failed to install package "{0}".', "example"),
          );
          onlySelected(h.documents, details || t("Unknown error"));
          assert.ok(e.retryStarted && e.retry);
          assert.ok(
            e.endedBeforeChoice,
            "安装活动已经结束，进度仍等待用户选择通知",
          );
        },
        t,
      );
    }
  for (const pick of [0, 1])
    await check("S047", "只查看第 " + (pick + 1) + " 份诊断", async (h, e) => {
      h.hold(true);
      const diagnostics = ["first reason\nnetwork", "second reason\nindex"];
      for (const diagnostic of diagnostics) {
        const p = h.update();
        await tick();
        h.task("update").exit(1, "", diagnostic);
        assert.equal(await bounded(p), false);
      }
      h.choice(1, pick === 1);
      h.choice(0, pick === 0);
      await tick();
      const retry = h.update();
      await tick();
      h.task("update").exit(0);
      e.retry = await bounded(retry);
      onlySelected(h.documents, diagnostics[pick]);
      assert.equal(h.notices.length, 2);
      assert.ok(e.retry);
      assert.equal(h.trace.filter((s) => s === "tree refresh").length, 1);
      assert.ok(h.reports.every((r) => !r.open));
    });
}

import { serviceFor } from "./cleanup";
export const operationPlan = { S027: 1, S033: 12, S038: 1 };
type Env = Record<string, string>;
export function validateChildEnvironment(host: Env, children: Env[]) {
  const expected = { RUYI_OVERRIDE_FETCHER: "custom", P3_SENTINEL: "control" };
  assert.deepEqual(host, expected);
  assert.equal(children.length, 2);
  for (const child of children)
    assert.deepEqual(child, {
      ...expected,
      RUYI_OVERRIDE_FETCHER: "requests",
      RUYI_EXPERIMENTAL: "1",
    });
}
export function verifyVersionProbe(
  probes: number,
  starts: number,
  complete: boolean,
  busy: number,
) {
  assert.equal(probes, 2);
  assert.equal(starts, 2);
  assert.ok(complete);
  assert.equal(busy, 0);
}
export async function operationEdges(
  run: Check,
  load: Loader,
  en: Translate,
  native: boolean,
) {
  const check = (
    id: string,
    variant: string,
    fn: (h: ReturnType<typeof make>, e: Trial["evidence"]) => Promise<void>,
  ) =>
    run(id, variant, async (e) => {
      const h = make(load, en, e, native, true);
      try {
        await fn(h, e);
      } finally {
        h.close();
      }
    });
  await check("S027", "列表 · 安装 · 父环境", async (h, e) => {
    e.before = { ...h.hostEnv };
    const list = await h.list();
    const op = h.install();
    await settle();
    h.task(command).exit(0);
    const ok = await bounded(op);
    e.after = { ...h.hostEnv };
    const selected = h.spawns.filter((x) =>
      x.args.some((s) => s === "list" || s === command),
    );
    assert.equal(list.code, 0);
    assert.equal(ok, true);
    assert.deepEqual(e.after, e.before);
    validateChildEnvironment(
      e.after,
      selected.map((s) => s.env),
    );
  });
  for (const kind of ["install", "extract", "venv"] as const)
    for (const mode of ["empty", "delay", "nonzero", "error"]) {
      await check("S033", kind + " · " + mode, async (h, e) => {
        h.pause(true);
        const act =
          kind === "install"
            ? h.install
            : kind === "extract"
              ? h.extract
              : h.create;
        const first = act();
        await settle();
        const probe = h.task("--version");
        h.advance(mode === "delay" ? 7800 : 20);
        e.beforeFirst = h.all(kind).length;
        if (mode === "error")
          probe.emit("error", Error("P3_EARLY_PROBE_ERROR"));
        else if (mode === "nonzero") probe.exit(1, "", "P3_VERSION_MISSING");
        else probe.exit(0, mode === "delay" ? versionData : "");
        await settle();
        h.task(kind).exit(0);
        const one = await bounded(first);
        await settle();
        e.firstClosed = h.reports.every((r) => !r.open);
        h.pause(false);
        const retry = act();
        await settle();
        h.task(kind).exit(0);
        const two = await bounded(retry);
        e.results = [one, two];
        assert.equal(e.beforeFirst, 0);
        assert.ok(e.firstClosed);
        if (kind === "extract") {
          assert.equal(h.terminal.filter((s) => s === "success").length, 2);
          assert.equal(h.terminal.includes("error"), false);
        }
        verifyVersionProbe(
          h.all("--version").length,
          h.all(kind).length,
          kind === "extract" || (one === true && two === true),
          h.reports.filter((r) => r.open).length,
        );
      });
    }
  await check("S038", "同一命令确认后重复发起安装", async (h, e) => {
    const first = h.fromCommand();
    await settle();
    h.task(command);
    const second = h.fromCommand();
    await settle();
    await h.refresh();
    e.active = h.reports.filter((r) => r.open).length;
    e.marksDuring = h.marked.slice();
    const starts = h.all(command).length;
    for (const c of h.all(command)) c.exit(0);
    e.results = await bounded(Promise.all([first, second]));
    e.writeCount = h.all(command).length;
    assert.ok(h.confirmed.length >= 1);
    assert.ok(e.results[0]);
    assert.equal(e.writeCount, starts);
    exclusiveInstall({
      starts,
      ended: h.reports.every((r) => !r.open),
      cleared: h.cleared.includes(sample + "@" + version),
    });
    assert.deepEqual(e.marksDuring, [sample + "@" + version]);
  });
}
