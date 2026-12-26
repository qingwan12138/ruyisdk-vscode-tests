import assert from "node:assert/strict";
import path from "node:path";
import semver from "semver";
import type { Trial } from "./records";
import { source } from "./reference";
import { load } from "./fixtures";
import { onlySelected } from "./operations";

type Translate = (key: string, ...args: string[]) => string;
type Evidence = Trial["evidence"];
export type ExtraTest = (
  id: string,
  variant: string,
  fn: (e: Evidence) => Promise<void>,
) => Promise<void>;
const tick = () => new Promise<void>((ok) => setImmediate(ok));
const file = "/path/a/ruyi",
  other = "/path/b/ruyi",
  bad = "/path/c/ruyi";
const stable = (version: string) => [
  { tag_name: "v" + version, prerelease: false },
];
type Release = ReturnType<typeof stable>;
type Item = { label: string; targetPath?: string; method?: string };
function pending<T>() {
  let give!: (value: T) => void;
  const wait = new Promise<T>((resolve) => (give = resolve));
  return { wait, give };
}
export function checkSuggestions(
  labels: string[],
  expected: string | undefined,
) {
  assert.equal(
    labels.length,
    expected ? 1 : 0,
    "更新建议数量不符 " + labels.join(" "),
  );
  if (expected)
    assert.ok(labels[0].includes(expected), "更新建议不是当前目标版本");
}
export function verifyUpdateErrors(
  text: string,
  method: string,
  op: string,
  n: number,
) {
  assert.ok(text.includes(method) && text.includes(op), "未指明操作或安装方式");
  const lines = text.split("\n");
  for (let i = 1; i <= n; i++) {
    const index = lines.findIndex((x) => x.includes("reason-" + i));
    assert.ok(index > 0, "缺少第 " + i + " 次候选诊断或未按行展示");
    assert.equal(lines[index].match(/reason-\d+/g)?.length, 1);
  }
}
// No network, package manager or real path is used. The exact target modules execute
// against a controlled release feed, file discovery, process responses and UI ports.
export function setup(t: Translate, e: Evidence) {
  const cmds = new Map<string, () => Promise<unknown>>();
  const versions = new Map<string, string>([[file, "Ruyi 0.54.0"]]);
  const log: string[] = [],
    info: string[] = [],
    warnings: string[] = [],
    errors: { message: string; actions: string[] }[] = [],
    documents: any[] = [],
    picks: Item[][] = [],
    commands: string[] = [],
    updates: (string | null)[] = [],
    execs: string[] = [],
    prompts: string[][] = [];
  const config: { ruyiPath: string | undefined } = { ruyiPath: file };
  const state = {
    current: file as string | null,
    throwOnResolve: false,
    fetch: async (): Promise<Release> => stable("0.55.0"),
    choose: async (items: Item[]): Promise<Item | undefined> =>
      items.find((o) => o.method === "pipx"),
    process: async (_label: string): Promise<void> => {},
    chooseError: async (buttons: string[]): Promise<string | undefined> =>
      buttons.find((x) => x === t("View Details")),
    chooseInfo: (_options: string[]): string | undefined => undefined,
    manual: undefined as string | undefined,
    open: 0,
    activeProgress: 0,
  };
  Object.assign(e, {
    log,
    info,
    warnings,
    errors,
    documents,
    picks,
    commands,
    updates,
    execs,
    prompts,
  });
  const environment = {
    platform: "linux",
    env: { PATH: "/path/a:/path/b:/path/c" },
  };
  const logger = Object.fromEntries(
    ["error", "warn", "debug", "info", "log"].map((k) => [
      k,
      (...xs: unknown[]) => log.push(k + " " + xs.join(" ")),
    ]),
  );
  const vscode = {
    Uri: { file: (p: string) => ({ fsPath: p }) },
    ProgressLocation: { Notification: 15 },
    ConfigurationTarget: { Global: 1 },
    l10n: { t },
    workspace: {
      getConfiguration: () => ({
        update: async (_key: string, value?: string) => {
          config.ruyiPath = value;
          state.current = value ?? file;
          updates.push(value ?? null);
        },
      }),
      openTextDocument: async (x: object) => x,
    },
    window: {
      showInformationMessage: async (message: string, ...buttons: string[]) => {
        info.push(message);
        prompts.push(buttons);
        return state.chooseInfo(buttons);
      },
      showWarningMessage: async (x: string) => {
        warnings.push(x);
      },
      showErrorMessage: async (message: string, ...actions: string[]) => {
        errors.push({ message, actions });
        return state.chooseError(actions);
      },
      showTextDocument: async (doc: object, settings: { preview: boolean }) => {
        documents.push({ ...doc, preview: settings.preview });
      },
      showQuickPick: async (items: Item[]) => {
        picks.push(items.map((x) => ({ ...x })));
        return state.choose(items);
      },
      showOpenDialog: async () => {
        state.open++;
        return state.manual ? [{ fsPath: state.manual }] : undefined;
      },
      withProgress: async (_: object, fn: () => Promise<unknown>) => {
        state.activeProgress++;
        try {
          return await fn();
        } finally {
          state.activeProgress--;
        }
      },
    },
    commands: {
      registerCommand: (id: string, fn: () => Promise<unknown>) => {
        cmds.set(id, fn);
        return { dispose() {} };
      },
      executeCommand: async (id: string) => {
        commands.push(id);
        return cmds.get(id)?.();
      },
    },
  };
  const deps = {
    vscode,
    "../common/logger": { logger },
    "node:util": { promisify: (asyncFn: any) => asyncFn },
    "../common/configuration": { configuration: config },
    path: path.posix,
    semver,
  };
  const service = load(
    "setup/manage.service",
    {
      ...deps,
      "../common/constants": { CONFIG_KEYS: { RUYI_PATH: "ruyiPath" } },
      "../common/helpers": { fullKey: (key: string) => "ruyi." + key },
      "../ruyi": {
        resolveActiveRuyi: async () => {
          if (state.throwOnResolve) throw Error("probe-rejected");
          return state.current;
        },
      },
      "node:fs/promises": {
        access: async (p: string) => {
          if (!versions.has(p)) throw Error("ENOENT");
        },
        constants: { X_OK: 1 },
        realpath: async (p: string) => p,
      },
      "node:child_process": {
        execFile: async (p: string, args: string[]) => {
          if (args.join() !== "--version") throw Error("非版本查询");
          return { stdout: versions.get(p) ?? "", stderr: "" };
        },
      },
    },
    {
      process: environment,
      fetch: async (url: string) => {
        if (url !== "https://api.github.com/repos/ruyisdk/ruyi/releases")
          throw Error("未知发行地址");
        const data = await state.fetch();
        log.push("versions " + JSON.stringify(data));
        return { ok: true, json: async () => data };
      },
    },
  );
  const helpers = load("setup/setup.helper", {
    ...deps,
    "node:child_process": {
      execFile: async (bin: string, args: string[]) => {
        const cmd = [bin, ...args].join(" ");
        execs.push(cmd);
        await state.process(cmd);
        return { stdout: "", stderr: "" };
      },
    },
  });
  const entry = load(
    "setup/setup.command",
    {
      ...deps,
      "./setup.helper": helpers,
      "./manage.service": service,
      "../common/notification.helper": load("common/notification.helper", {
        vscode,
      }),
    },
    { process: environment },
  );
  const manage = load("setup/manage.command", {
    ...deps,
    "./manage.service": service,
    "./setup.command": entry,
    "./telemetry.service": { telemetryService: {} },
  });
  const context = { subscriptions: [] };
  entry.registerInstallCommand(context);
  entry.registerUpdateCommand(context);
  manage.registerManageCommand(context);
  const execute = (id: string) =>
    vscode.commands.executeCommand("ruyi.setup." + id);
  const cached = () =>
    service.manageService.getAvailableRuyiUpdate() as string | undefined;
  const seed = (label = "0.55.0") =>
    service.manageService.setAvailableRuyiUpdate(label);
  const suggest = () =>
    picks
      .at(-1)
      ?.filter((x) => x.targetPath === "__update__")
      .map((x) => x.label) ?? [];
  return {
    versions,
    environment,
    state,
    config,
    errors,
    info,
    warnings,
    documents,
    commands,
    picks,
    execs,
    prompts,
    updates,
    service,
    manage: () => execute("manage"),
    install: () => execute("install"),
    update: () => execute("update"),
    notify: (version: string) =>
      entry.checkRuyiUpdate(version) as Promise<void>,
    check: (version: string) =>
      entry.checkRuyiUpdate(version, { notifyUser: false }) as Promise<void>,
    cached,
    seed,
    suggest,
  };
}
type Setup = ReturnType<typeof setup>;
export const setupPlan = {
  S052: 6,
  S054: 5,
  S055: 3,
  S056: 2,
  S057: 4,
  S058: 2,
  S059: 2,
  S060: 5,
  S061: 2,
  S062: 4,
  S063: 2,
};
export async function setupChecks(run: ExtraTest, en: Translate) {
  const zh: Record<string, string> = JSON.parse(
    source("l10n/bundle.l10n.zh-cn.json"),
  );
  const locales = {
    en,
    zh: (key: string, ...args: string[]) => en(zh[key] ?? key, ...args),
  };
  function check(
    id: string,
    name: string,
    fn: (h: Setup, e: Evidence) => Promise<void>,
    t = en,
  ) {
    return run(id, name, async (e) => {
      const h = setup(t, e);
      await fn(h, e);
      assert.equal(h.state.activeProgress, 0);
    });
  }
  const versions = [
    ["混合大小写", "rUyI 0.54.0", "0.54.0"],
    ["连续空格", "Ruyi    0.54.0", "0.54.0"],
    ["纯版本号", "0.54.0", "0.54.0"],
    ["多行", "Ruyi 0.54.0\r\nbuild info", "0.54.0"],
    ["空输出", "", undefined],
    ["无法解析", "Ruyi invalid", "invalid"],
  ] as const;
  for (const [name, text, version] of versions)
    await check("S052", name, async (h, e) => {
      h.versions.set(file, text);
      const detected = await h.service.detectRuyiInstallation();
      const items = await h.service.listAllInstallations({
        includeTags: false,
      });
      await h.manage();
      e.local = detected.version ?? null;
      e.items = items;
      e.cached = h.cached() ?? null;
      assert.equal(detected.version, version);
      assert.equal(items[0].version, version);
      assert.ok(
        h.picks.length === 1 && h.picks[0].some((i) => i.targetPath === file),
      );
      if (version === "0.54.0")
        assert.ok(h.picks[0].some((i) => i.label.includes("(0.54.0)")));
      checkSuggestions(
        h.suggest(),
        version === "0.54.0" ? "0.55.0" : undefined,
      );
    });
  for (const [name, local, response] of [
    ["空发行列表", "0.54.0", []],
    ["仅测试版", "0.54.0", [{ tag_name: "v0.56.0-beta.1", prerelease: true }]],
    ["无效标签", "0.54.0", stable("invalid")],
    ["当前已达目标", "0.55.0", stable("0.55.0")],
    ["当前高于目标", "0.56.0", stable("0.55.0")],
  ] as const)
    await check("S054", name, async (h, e) => {
      h.seed();
      h.versions.set(file, local);
      h.state.fetch = async () => [...response];
      await h.manage();
      e.after = h.cached() ?? null;
      assert.ok(h.picks.length);
      checkSuggestions(h.suggest(), undefined);
      assert.equal(h.cached(), undefined);
      h.state.fetch = async () => stable("0.57.0");
      await h.manage();
      checkSuggestions(h.suggest(), "0.57.0");
      assert.equal(h.cached(), "0.57.0");
    });
  for (const name of ["请求失败", "当前版本异常", "更换到无有效版本的路径"])
    await check("S055", name, async (h, e) => {
      h.seed();
      h.versions.set(other, "invalid");
      if (name === "请求失败")
        h.state.fetch = async () => {
          throw Error("release-unavailable");
        };
      if (name === "当前版本异常") h.versions.set(file, "invalid");
      const pick = (value: string) => {
        h.state.choose = async (options) =>
          options.find((x) => x.targetPath === value);
      };
      pick(other);
      await h.manage();
      const first = h.suggest();
      h.state.manual = file;
      pick("__manual__");
      await h.manage();
      const after = h.suggest();
      pick("");
      await h.manage();
      e.first = first;
      e.after = after;
      assert.deepEqual(h.updates, [other, file, null]);
      assert.equal(h.state.open, 1);
      assert.equal(h.errors.length, 0);
      checkSuggestions(
        first,
        name === "更换到无有效版本的路径" ? "0.55.0" : undefined,
      );
      checkSuggestions(after, undefined);
    });
  for (const action of ["Install Ruyi", "Enter Path Manually"])
    await check("S056", action + " · 仅命令层", async (h) => {
      h.versions.clear();
      h.state.current = null;
      h.config.ruyiPath = undefined;
      h.seed();
      h.state.chooseInfo = (buttons) => buttons.find((x) => x === action);
      if (action === "Install Ruyi")
        h.state.process = async () => {
          throw Error("installation disabled in test");
        };
      await h.manage();
      h.state.chooseInfo = () => undefined;
      await h.manage();
      const menus = h.prompts.filter((x) => x.includes("Install Ruyi"));
      assert.equal(menus.length, 2);
      for (const options of menus)
        assert.deepEqual(options, ["Install Ruyi", "Enter Path Manually"]);
      assert.equal(h.state.open, action === "Install Ruyi" ? 0 : 1);
      assert.ok(!h.updates.length && !h.commands.includes("ruyi.setup.update"));
      if (action === "Install Ruyi")
        assert.ok(h.commands.includes("ruyi.setup.install"));
    });
  for (const higher of ["0.55.0", "0.57.0"])
    for (const reverse of [true, false])
      await check("S057", higher + (reverse ? " 逆序" : " 正序"), async (h) => {
        h.versions.set(other, "Ruyi " + higher);
        h.versions.set(bad, "Ruyi invalid");
        if (reverse) h.environment.env.PATH = "/path/c:/path/b:/path/a";
        h.state.choose = async (opts) =>
          opts.find((x) => x.targetPath === other);
        await h.manage();
        checkSuggestions(h.suggest(), undefined);
        assert.equal(h.state.current, other);
        await h.manage();
        checkSuggestions(h.suggest(), undefined);
        assert.equal(
          h.picks.at(-1)!.filter((x) => x.targetPath?.startsWith("/path"))
            .length,
          3,
        );
      });
  for (const [lang, t] of Object.entries(locales)) {
    await check(
      "S058",
      lang + " 选择与执行期间重复更新",
      async (h) => {
        const choice = pending<Item | undefined>(),
          start = pending<void>();
        h.state.choose = () => choice.wait;
        h.state.process = () => start.wait;
        const p = h.update();
        await tick();
        const q1 = h.update();
        await tick();
        const before = h.picks.length;
        choice.give({ label: "pipx", method: "pipx" });
        await tick();
        const q2 = h.update();
        await tick();
        const during = h.execs.length;
        start.give();
        await Promise.all([p, q1, q2]);
        h.state.choose = async () => undefined;
        await h.update();
        assert.equal(before, 1);
        assert.equal(during, 1);
        assert.equal(h.execs.length, 1);
        assert.equal(h.picks.length, 2);
        assert.equal(
          h.info.filter(
            (i) => i === t("An Ruyi update is already in progress."),
          ).length,
          2,
        );
      },
      t,
    );
    await check(
      "S059",
      lang + " 取消后失败并保持通知",
      async (h) => {
        h.state.choose = async () => undefined;
        await h.update();
        assert.equal(h.execs.length, 0);
        h.state.choose = async (items) =>
          items.find((x) => x.method === "pipx");
        h.state.process = async () => {
          throw Error("failed");
        };
        const notice = pending<string | undefined>();
        h.state.chooseError = () => notice.wait;
        const p = h.update();
        await tick();
        const afterFailure = h.state.activeProgress;
        h.state.process = async () => {};
        const q = h.update();
        await tick();
        const count = h.execs.length;
        notice.give(undefined);
        await Promise.all([p, q]);
        assert.equal(afterFailure, 0);
        assert.equal(h.errors.length, 1);
        assert.equal(count, 3);
        assert.ok(h.commands.includes("ruyi.packages.refresh"));
      },
      t,
    );
    for (const method of ["pip", "pipx"])
      await check(
        "S062",
        lang + " " + method + " 更新诊断",
        async (h) => {
          h.state.choose = async (options) =>
            options.find((i) => i.method === method);
          h.state.process = async () => {
            throw Error("reason-" + h.execs.length);
          };
          await h.update();
          const n = method === "pip" ? 3 : 2;
          assert.equal(h.execs.length, n);
          assert.equal(h.errors.length, 1);
          assert.equal(
            h.errors[0].message,
            t("{0} failed via {1}.", t("Update"), method),
          );
          assert.deepEqual(h.errors[0].actions, [t("View Details")]);
          assert.equal(h.documents.length, 1);
          const text = h.documents[0].content;
          onlySelected(h.documents, text);
          verifyUpdateErrors(text, method, "update", n);
          for (const cmd of h.execs) assert.ok(text.includes(cmd));
        },
        t,
      );
    await check(
      "S063",
      lang + " 自动首次安装",
      async (h, e) => {
        h.versions.clear();
        h.state.current = null;
        h.state.process = async () => {
          throw Error("reason-" + h.execs.length);
        };
        await h.install();
        assert.equal(h.execs.length, 5);
        assert.equal(h.documents.length, 1);
        assert.equal(h.errors.length, 1);
        const text = h.documents[0].content;
        e.missing = h.execs.filter(
          (cmd, i) =>
            !text.includes(cmd) || !text.includes("reason-" + (i + 1)),
        );
        onlySelected(h.documents, text);
        assert.equal(
          h.errors[0].message,
          t("Automatic installation failed. Please install Ruyi manually."),
        );
        assert.ok(
          !h.info.length && !h.commands.includes("ruyi.packages.refresh"),
        );
        assert.deepEqual(e.missing, [], "多种安装方式都失败时，诊断遗漏候选");
        verifyUpdateErrors(text, "pipx", "install", 5);
      },
      t,
    );
  }
  for (const target of ["0.55.0", "0.56.0", "0.54.1", "missing", "throws"])
    await check("S060", target, async (h, e) => {
      h.seed();
      h.state.process = async () => {
        if (target === "throws") h.state.throwOnResolve = true;
        else if (target === "missing") h.state.current = null;
        else h.versions.set(file, "Ruyi " + target);
      };
      await h.update();
      e.immediate = h.cached() ?? null;
      h.state.throwOnResolve = false;
      await h.manage();
      e.next = h.cached() ?? null;
      if (target === "missing" || target === "throws") {
        assert.equal(e.immediate, null);
        assert.ok(h.warnings.length || h.errors.length);
        assert.ok(!h.info.some((x) => x.includes("updated via")));
        if (target === "missing") checkSuggestions(h.suggest(), undefined);
      } else {
        const suggested = target === "0.54.1" ? "0.55.0" : undefined;
        assert.equal(e.immediate, suggested ?? null);
        checkSuggestions(h.suggest(), suggested);
        assert.ok(
          h.info.some((x) => x.includes("updated via") && x.includes(target)),
        );
        assert.equal(
          h.commands.filter((x) => x === "ruyi.packages.refresh").length,
          1,
        );
      }
    });
  for (const update of [true, false])
    await check(
      "S061",
      update ? "更新后释放旧响应" : "普通检查乱序",
      async (h, e) => {
        h.seed();
        const slow = pending<Release>();
        h.state.fetch = () => slow.wait;
        const p = h.check("0.54.0");
        await tick();
        h.state.fetch = async () => stable("0.56.0");
        if (update) {
          h.state.process = async () => {
            h.versions.set(file, "0.56.0");
          };
          await h.update();
        } else await h.check("0.54.0");
        e.afterNew = h.cached() ?? null;
        slow.give(stable(update ? "0.57.0" : "0.55.0"));
        await p;
        e.afterOld = h.cached() ?? null;
        assert.equal(e.afterNew, update ? null : "0.56.0");
        assert.equal(e.afterOld, e.afterNew, "旧响应覆盖了较新的检查结果");
      },
    );
}
