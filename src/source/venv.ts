import assert from "node:assert/strict";
import path from "node:path";
import semver from "semver";
import type { Trial } from "./records";
import type { ExtraTest } from "./setup";
import { load } from "./fixtures";
import { source } from "./reference";
import { onlySelected } from "./operations";

type Translate = (s: string, ...values: string[]) => string;
type Evidence = Trial["evidence"];
type Item = { label: string; rawName?: string; version?: string; id?: string };
type Request = {
  toolchains: string[];
  profile: string;
  path: string;
  emulator?: string;
  withSysroot: boolean;
};
type Fault =
  | "profiles"
  | "profiles-threw"
  | "toolchains"
  | "toolchains-threw"
  | "emulator"
  | "sysroot"
  | "create"
  | "none";
const valid = ["gnu@2.0.0", "gnu@1.0.0", "llvm@7.0.0"];
const tick = () => new Promise<void>((ok) => setImmediate(ok));
export function judgeCandidates(actual: string[], expected: string[]) {
  assert.deepEqual(
    [...actual].sort(),
    [...expected].sort(),
    "候选项的名称、版本或数量不符",
  );
}
export function checkPostCreate(
  inside: boolean,
  commands: string[],
  warnings: string[],
) {
  assert.deepEqual(commands, inside ? ["ruyi.venv.refresh"] : []);
  assert.equal(warnings.length, inside ? 0 : 1);
  if (!inside)
    assert.match(
      warnings[0],
      /^The newly created venv will not be detected automatically\./,
    );
}
function sample(name: string, versions: [number, boolean, boolean][]) {
  return JSON.stringify({
    name,
    vers: versions.map(([v, hasBinary, compatible]) => ({
      semver: v + ".0.0",
      remarks: hasBinary ? ["installed"] : ["no-binary-for-current-host"],
      pm: {
        toolchain: {
          included_sysroot: true,
          quirks: compatible ? ["A", "B"] : ["A"],
        },
      },
    })),
  });
}
// The UI event source, CLI and create operation are controlled. The upstream
// parsers, selection callbacks, command and details handler all run unchanged.
function environment(e: Evidence, t: Translate, windows: boolean) {
  const p = windows ? path.win32 : path.posix;
  const root = windows ? "C:\\project" : "/project";
  const requests: Request[] = [],
    commands: string[] = [],
    errors: { message: string; buttons: string[] }[] = [],
    warnings: string[] = [],
    info: string[] = [],
    progress: string[] = [];
  const docs: { language: string; content: string; preview: boolean }[] = [],
    queries: string[] = [],
    log: string[] = [];
  const pickers: {
    offered: string[];
    selections: string[][];
    disposed: boolean;
    events: string[];
  }[] = [];
  const state = {
    fault: "none" as Fault,
    packages: "normal" as "normal" | "empty" | "foreign",
    target: "./env",
    required: ["A", "B"],
    choices: [[0]],
    cancel: false,
    includeEmulator: false,
    includeSysroot: false,
    hold: false,
    active: 0,
    release: () => {},
  };
  Object.assign(e, {
    root,
    requests,
    commands,
    errors,
    warnings,
    info,
    docs,
    progress,
    pickers,
    queries,
    log,
  });
  const available = () =>
    state.packages === "empty"
      ? ""
      : state.packages === "foreign"
        ? sample("gnu", [[3, false, true]])
        : [
            sample("gnu", [
              [3, false, true],
              [2, true, true],
              [1, true, true],
            ]),
            sample("llvm", [[7, true, true]]),
            sample("partial", [[8, true, false]]),
          ].join("\n");
  const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
  const denied = (kind: string) => ({
    code: 1,
    stdout: "",
    stderr: kind + " denied [case 43]",
  });
  let encountered = 0,
    inputs = 0;
  const ruyi = {
    version: async () => "0.55.0",
    listProfiles: async () => {
      queries.push("profile");
      if (state.fault === "profiles") return denied("profile");
      if (state.fault === "profiles-threw") throw Error("profile IO [case 43]");
      return ok(
        JSON.stringify({
          data: {
            "profile-v1": {
              display_name: "RISC-V test",
              needed_toolchain_quirks: state.required,
            },
          },
        }),
      );
    },
    list: async ({ categoryIs }: { categoryIs: string }) => {
      queries.push(categoryIs);
      if (categoryIs === "emulator")
        return state.fault === "emulator"
          ? denied("emulator")
          : ok(sample("qemu", [[1, true, true]]));
      if (categoryIs !== "toolchain") throw Error("意外分类 " + categoryIs);
      if (state.fault === "toolchains") return denied("toolchain");
      if (state.fault === "toolchains-threw") throw Error("index IO [case 43]");
      if (++encountered === 2 && state.fault === "sysroot")
        return denied("sysroot");
      return ok(available());
    },
  };
  const vscode = {
    l10n: { t },
    ProgressLocation: { Notification: 15 },
    commands: {
      executeCommand: async (id: string) => {
        commands.push(id);
        return true;
      },
    },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: root } }],
      openTextDocument: async (d: object) => d,
    },
    window: {
      showTextDocument: async (
        d: { language: string; content: string },
        { preview }: { preview: boolean },
      ) => {
        docs.push({ ...d, preview });
      },
      showWarningMessage: async (text: string) => {
        warnings.push(text);
      },
      showInformationMessage: async (text: string) => {
        info.push(text);
      },
      showErrorMessage: async (message: string, ...buttons: string[]) => {
        errors.push({ message, buttons });
        if (state.hold)
          await new Promise<void>((go) => {
            state.release = go;
          });
        return buttons[0];
      },
      showQuickPick: async (items: Item[]) => {
        if (items[0]?.id === "disabled")
          return items.find(
            (o) => o.id === (state.includeSysroot ? "pkg" : "disabled"),
          );
        if (items[0]?.label === t("Yes"))
          return items[state.includeEmulator ? 0 : 1];
        return items[0];
      },
      createQuickPick: () => {
        let changed!: (items: Item[]) => void,
          accept!: () => void,
          hide!: () => void;
        const trace = {
          offered: [] as string[],
          selections: [] as string[][],
          disposed: false,
          events: [] as string[],
        };
        const names = (items: Item[]) =>
          Array.from(items, (o) => o.rawName + "@" + o.version);
        pickers.push(trace);
        const picker = {
          items: [] as Item[],
          selectedItems: [] as Item[],
          canSelectMany: false,
          onDidChangeSelection: (f: typeof changed) => {
            trace.events.push("listen-change");
            changed = f;
          },
          onDidAccept: (f: typeof accept) => {
            trace.events.push("listen-accept");
            accept = f;
          },
          onDidHide: (f: typeof hide) => {
            trace.events.push("listen-hide");
            hide = f;
          },
          show: () => {
            trace.events.push("show");
            trace.offered = names(picker.items);
            assert.ok(picker.canSelectMany);
            for (const indices of state.choices) {
              picker.selectedItems = indices.map((i) => picker.items[i]);
              if (picker.selectedItems.some((x) => !x))
                throw Error("样本选择超出实际候选范围");
              trace.events.push("change");
              changed(picker.selectedItems);
              trace.selections.push(names(picker.selectedItems));
            }
            trace.events.push(state.cancel ? "hide" : "accept");
            if (state.cancel) hide();
            else accept();
          },
          dispose: () => {
            trace.events.push("dispose");
            trace.disposed = true;
          },
        };
        return picker;
      },
      showInputBox: async () => (inputs++ === 0 ? state.target : undefined),
      withProgress: async (
        _: object,
        fn: (channel: object) => Promise<void>,
      ) => {
        state.active++;
        try {
          await fn({
            report: ({ message }: { message: string }) =>
              progress.push(message),
          });
        } finally {
          state.active--;
        }
      },
    },
  };
  const logger = {
    error: (x: string) => log.push(x),
    warn: (x: string) => log.push(x),
  };
  const deps = {
    vscode,
    path: p,
    semver,
    "../common/logger": { logger },
    "../ruyi": ruyi,
    "../common/helpers": {
      getWorkspaceFolderPath: () => root,
      isVirtualWorkspace: () => false,
      ruyiVersionIsAbove: (version: string, gate: string) =>
        semver.gt(version, gate),
      parseNDJSON: (s: string) =>
        s
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
    },
    "../common/notification.helper": load("common/notification.helper", {
      vscode,
    }),
  };
  const venv = load("venv/venv.helper", deps, { Error });
  const more = { ...deps, "./venv.helper": venv };
  const service = {
    getProfiles: load("venv/profile.helper", deps, { Error })
      .getProfilesFromRuyi,
    getToolchains: venv.getToolchainsFromRuyi,
    getEmulators: load("venv/emulator.helper", more, { Error })
      .getEmulatorsFromRuyi,
    getSysrootPkgs: load("venv/sysroot.helper", more, { Error })
      .getSysrootPkgsFromRuyi,
    createVenv: async (
      req: Request,
      channel: { report: (x: object) => void },
    ) => {
      requests.push(JSON.parse(JSON.stringify(req)));
      channel.report({ message: "28%" });
      if (state.fault === "create")
        throw Error("create IO " + req.path + " [case 43]");
    },
  };
  const command = load("venv/create.command", deps, { Error });
  const execute = async () => {
    encountered = 0;
    inputs = 0;
    return command.createVenvCommand(service) as Promise<void>;
  };
  return {
    state,
    execute,
    commands,
    errors,
    warnings,
    info,
    docs,
    progress,
    pickers,
    requests,
  };
}
type Harness = ReturnType<typeof environment>;
export const venvPlan = {
  S064: 1,
  S065: 4,
  S066: 2,
  S067: 1,
  S068: 1,
  S069: 4,
  S070: 4,
  S071: 2,
  S072: 2,
  S073: 2,
  S076: 17,
};
export async function venvChecks(run: ExtraTest, en: Translate) {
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
    fn: (h: Harness, e: Evidence) => Promise<void>,
    t = en,
    windows = false,
  ) {
    return run(id, name, async (e) => {
      const h = environment(e, t, windows);
      await fn(h, e);
      assert.equal(h.state.active, 0);
      assert.ok(
        h.pickers.every((x) => x.disposed),
        "选择器未释放",
      );
    });
  }
  await check("S064", "同名多版本与全部特性", async (h) => {
    h.state.cancel = true;
    await h.execute();
    judgeCandidates(h.pickers[0].offered, valid);
    assert.deepEqual(h.requests, []);
  });
  await check("S067", "旧版 → 新版 → 旧版", async (h) => {
    h.state.choices = [
      [1, 2],
      [0, 1, 2],
      [0, 1, 2],
    ];
    await h.execute();
    const { selections } = h.pickers[0];
    for (const [i, version] of [1, 0, 1].entries())
      judgeCandidates(selections[i], [valid[version], valid[2]]);
    assert.equal(h.requests.length, 1);
    judgeCandidates(h.requests[0].toolchains, [
      "gnu(==1.0.0)",
      "llvm(==7.0.0)",
    ]);
  });
  await check("S068", "批量选择、取消、再次清空", async (h) => {
    h.state.cancel = true;
    h.state.choices = [[0, 1, 2]];
    await h.execute();
    h.state.cancel = false;
    h.state.choices = [[0, 1, 2], []];
    await h.execute();
    assert.equal(h.pickers.length, 2);
    for (const x of h.pickers) {
      const s = x.selections[0];
      assert.equal(s.length, 2);
      assert.ok(s.includes(valid[2]) && s.some((v) => v.startsWith("gnu@")));
    }
    assert.deepEqual(h.pickers[1].selections.at(-1), []);
    const subscribed = [
      "listen-change",
      "listen-accept",
      "listen-hide",
      "show",
    ];
    assert.deepEqual(
      h.pickers.map((p) => p.events),
      [
        [...subscribed, "change", "hide", "dispose"],
        [...subscribed, "change", "change", "accept", "dispose"],
      ],
    );
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.commands, []);
  });
  for (const [lang, t] of Object.entries(locales)) {
    for (const kind of ["empty", "foreign", "quirks"] as const)
      await check(
        kind === "quirks" ? "S066" : "S065",
        lang + " " + kind,
        async (h) => {
          if (kind === "quirks") h.state.required.push("unavailable");
          else h.state.packages = kind;
          await h.execute();
          assert.equal(h.errors.length, 1);
          const summary = h.errors[0].message;
          if (kind === "quirks") {
            assert.ok(summary.includes("RISC-V test"));
            assert.match(summary, /quirks/);
          } else
            assert.equal(
              summary,
              t("No toolchains are available on the current host."),
            );
          assert.deepEqual(
            [h.pickers.length, h.requests.length, h.commands.length],
            [0, 0, 0],
          );
          h.state.required = ["A", "B"];
          h.state.packages = "normal";
          await h.execute();
          judgeCandidates(h.pickers[0].offered, valid);
          assert.equal(h.requests.length, 1);
          assert.equal(h.errors.length, 1);
        },
        t,
      );
    for (const [id, fault] of [
      ["S069", "profiles"],
      ["S069", "profiles-threw"],
      ["S070", "toolchains"],
      ["S070", "toolchains-threw"],
      ["S071", "emulator"],
      ["S072", "sysroot"],
      ["S073", "create"],
    ] as const) {
      await check(
        id,
        lang + " " + fault,
        async (h, e) => {
          h.state.fault = fault;
          h.state.hold = id === "S071" || id === "S073";
          h.state.includeEmulator = fault === "emulator";
          h.state.includeSysroot = fault === "sysroot";
          let settled = false;
          const pending = h
            .execute()
            .catch((err: unknown) => {
              const msg = String(err);
              if (id !== "S070" || !msg.includes("[case 43]")) throw err;
              e.unhandled = msg;
            })
            .finally(() => {
              settled = true;
            });
          await tick();
          e.first = {
            settled,
            progress: h.state.active,
            pickers: h.pickers.length,
            commands: h.commands.length,
            errors: h.errors.length,
            requests: h.requests.length,
            info: h.info.length,
          };
          if (!settled) h.state.release();
          await pending;
          h.state.hold = false;
          h.state.fault = "none";
          h.state.target = "./new";
          h.state.includeSysroot = false;
          await h.execute();
          h.state.release();
          await tick();
          assert.equal(e.first.settled, true, "创建任务等待通知关闭");
          assert.equal(e.first.progress, 0);
          assert.equal(e.first.info, 0);
          assert.equal(e.first.commands, 0);
          assert.equal(e.first.requests, id === "S073" ? 1 : 0);
          assert.equal(e.first.pickers, ["S069", "S070"].includes(id) ? 0 : 1);
          assert.equal(h.info.length, 1);
          assert.equal(h.requests.at(-1)?.path, "./new");
          assert.equal(h.requests.at(-1)?.withSysroot, false);
          if (id === "S071")
            assert.equal(h.requests.at(-1)?.emulator, "qemu(==1.0.0)");
          if (id === "S073") assert.ok(h.progress.includes("28%"));
          assert.deepEqual(h.commands, ["ruyi.venv.refresh"]);
          assert.equal(
            e.first.errors,
            1,
            "缺少创建错误通知，未处理的异常为 " + String(e.unhandled),
          );
          assert.deepEqual(h.errors, [
            {
              message: t("Failed to create venv"),
              buttons: [t("View Details")],
            },
          ]);
          assert.equal(h.docs.length, 1);
          const text = h.docs[0].content;
          onlySelected(h.docs, text);
          assert.ok(text.includes("[case 43]"));
          if (fault === "profiles")
            assert.ok(
              text.includes(
                t(
                  "Ruyi failed to list virtual environment profiles: {0}",
                  "profile denied [case 43]",
                ),
              ),
            );
          if (fault === "profiles-threw")
            assert.ok(
              text.includes(
                t(
                  "Unable to load virtual environment profiles: {0}",
                  "profile IO [case 43]",
                ),
              ),
            );
          if (fault === "create")
            assert.ok(text.includes("./env") && !text.includes("./new"));
        },
        t,
      );
    }
  }
  for (const windows of [false, true]) {
    const paths: [string, boolean][] = [
      [".", false],
      ["../project-copy/env", false],
      ["./a/../../env", false],
      ["dir/../env", true],
      ["..env", true],
      ["dir/..ok", true],
      ["a/b/c", false],
      ["a/b", true],
    ];
    if (windows) paths.push(["D:\\project\\elsewhere", false]);
    for (const [target, inside] of paths)
      await check(
        "S076",
        (windows ? "win32 " : "posix ") + target,
        async (h) => {
          h.state.target = target;
          await h.execute();
          assert.equal(h.requests.length, 1);
          assert.equal(h.requests[0].path, target);
          checkPostCreate(inside, h.commands, h.warnings);
        },
        en,
        windows,
      );
  }
}
