import { createHash } from "node:crypto";
import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import semver from "semver";
import { source } from "../source/reference";
import { load } from "../source/fixtures";
import {
  endpoint,
  processInput,
  releases,
  reviewed,
  virtual,
  type Emit,
} from "./update-host-proof";

// Only the version and update process ports are virtual. Never import a real
// process API here, forward a command to a shell or fall back to global fetch.
export function fixtures(emit: Emit) {
  let version = "Ruyi 0.55.0",
    pending: (() => void) | undefined,
    authorised = false,
    used = false;
  const deny = (kind: string): never => {
    emit("denied", kind);
    throw Error("拒绝非白名单请求 " + kind);
  };
  const check = (path: string) => path === virtual || deny("path");
  return {
    deny,
    check,
    environment: {
      process: { platform: "linux", env: { PATH: posix.dirname(virtual) } },
    },
    async feed(url: string) {
      if (url !== endpoint) deny("fetch");
      emit("fetch", endpoint);
      return {
        ok: true,
        json: async () => releases.map((row) => ({ ...row })),
      };
    },
    async probe(path: string, args: string[]) {
      check(path);
      if (!isDeepStrictEqual([...args], ["--version"])) deny("version");
      emit("version", version);
      return { stdout: version + "\n", stderr: "" };
    },
    allowSelected(method: string) {
      if (method !== "pipx" || used || authorised) deny("method");
      authorised = true;
    },
    async update(file: string, args: string[], opts: { timeout?: number }) {
      const requested = [file, ...args];
      if (
        !authorised ||
        used ||
        opts?.timeout !== 60000 ||
        !isDeepStrictEqual(requested, processInput)
      )
        deny("update");
      used = true;
      emit("updateFixture", requested);
      await new Promise<void>((ok, fail) => {
        const limit = setTimeout(() => {
          pending = undefined;
          fail(Error("替身超时，未执行任何更新"));
        }, 20000);
        pending = () => {
          clearTimeout(limit);
          ok();
        };
      });
      version = "Ruyi 0.56.0";
      emit("released", "0.56.0");
      return { stdout: "", stderr: "" };
    },
    release() {
      const resume = pending;
      if (!resume) throw Error("未收到等待中的进程替身调用");
      pending = undefined;
      resume();
    },
    waiting: () => !!pending,
  };
}

type Native = typeof import("vscode");
export function connect(v: Native, emit: Emit, blobs: Record<string, string>) {
  // source() fixes the Git object and permitted paths. load() uses exactly
  // these blobs with a closed list of dependencies; verify all before running.
  for (const [module, expected] of Object.entries(reviewed)) {
    const value = createHash("sha256")
      .update(source("src/" + module + ".ts"))
      .digest("hex");
    if (value !== expected) throw Error("未审核的源码摘要 " + module);
    blobs[module] = value;
  }
  const f = fixtures(emit),
    disposables: import("vscode").Disposable[] = [];
  const subscriptions = { subscriptions: disposables };
  let finished = false;
  const logger = {
    info: () => {},
    log: () => {},
    debug: () => {},
    error: (message: string) => emit("error", message),
    warn: (message: string) => emit("warning", message),
  };
  const settings = () => v.workspace.getConfiguration("ruyi");
  const configuration = {
    get ruyiPath() {
      return settings().get<string>("ruyiPath");
    },
    get checkForUpdates() {
      return settings().get<boolean>("checkForUpdates");
    },
    quietRuyiPath: true,
    registerConfigChangeHandler: (
      fn: (e: import("vscode").ConfigurationChangeEvent) => any,
    ) => v.workspace.onDidChangeConfiguration(fn),
  };
  const register = (id: string, fn: (...args: any[]) => Promise<unknown>) => {
    if (
      ![
        "ruyi.setup.manage",
        "ruyi.setup.update",
        "ruyi.setup.detect",
        "ruyi.packages.refresh",
      ].includes(id)
    )
      f.deny("register");
    return v.commands.registerCommand(id, async (...args: any[]) => {
      emit("command", id);
      await fn(...args);
      if (id === "ruyi.setup.update" || id === "ruyi.setup.manage")
        emit("complete", id);
      if (id === "ruyi.setup.manage") finished = true;
    });
  };
  // The callbacks forward the original text, options, commands and results.
  // No picker selection is decided in this adapter.
  const api = {
    StatusBarAlignment: v.StatusBarAlignment,
    ProgressLocation: v.ProgressLocation,
    ConfigurationTarget: v.ConfigurationTarget,
    l10n: v.l10n,
    commands: {
      registerCommand: register,
      executeCommand: (id: string, ...args: any[]) => {
        if (
          id === "setContext" &&
          isDeepStrictEqual(args, ["ruyi.tutorial.installationComplete", true])
        )
          return v.commands.executeCommand(id, ...args);
        if (
          !["ruyi.setup.update", "ruyi.packages.refresh"].includes(id) ||
          args.length
        )
          f.deny("command");
        return v.commands.executeCommand(id);
      },
    },
    workspace: {
      getConfiguration: () => ({ update: () => f.deny("config.update") }),
    },
    window: {
      createStatusBarItem: v.window.createStatusBarItem,
      showInformationMessage: async (message: string, ...choices: string[]) => {
        emit("information", [message, ...choices]);
        const answer = await v.window.showInformationMessage(
          message,
          ...choices,
        );
        emit("answer", answer ?? null);
        return answer;
      },
      showWarningMessage: (message: string) => {
        emit("warning", message);
        return v.window.showWarningMessage(message);
      },
      showErrorMessage: (message: string) => {
        emit("error", message);
        return v.window.showErrorMessage(message);
      },
      showQuickPick: async (
        items: any[],
        options: import("vscode").QuickPickOptions,
      ) => {
        emit("quickPick", { placeholder: options.placeHolder, items });
        const result = await v.window.showQuickPick(items, options);
        emit("choice", result?.targetPath ?? result?.method ?? null);
        if (result?.method) f.allowSelected(result.method);
        return result;
      },
      withProgress: async (
        options: import("vscode").ProgressOptions,
        fn: () => Promise<any>,
      ) => {
        emit("progress", options.title);
        try {
          return await v.window.withProgress(options, fn);
        } finally {
          emit("progressEnd", options.title);
        }
      },
    },
  };
  const deps = {
    vscode: api,
    "../common/logger": { logger },
    "node:util": { promisify: (x: any) => x },
    "../common/configuration": { configuration },
    path: posix,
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
          const p = configuration.ruyiPath;
          f.check(p ?? "");
          return p;
        },
      },
      "node:fs/promises": {
        access: async (path: string) => {
          f.check(path);
        },
        constants: { X_OK: 1 },
        realpath: async (path: string) => {
          f.check(path);
          return path;
        },
      },
      "node:child_process": { execFile: f.probe },
    },
    { ...f.environment, fetch: f.feed },
  );
  const helpers = load("setup/setup.helper", {
    ...deps,
    "node:child_process": { execFile: f.update },
  });
  const entry = load(
    "setup/setup.command",
    {
      ...deps,
      "./manage.service": service,
      "./setup.helper": helpers,
      "../common/notification.helper": load("common/notification.helper", {
        vscode: api,
      }),
    },
    f.environment,
  );
  const manage = load("setup/manage.command", {
    ...deps,
    "./manage.service": service,
    "./setup.command": entry,
    "./telemetry.service": {
      telemetryService: {
        syncFromConfiguration: async () => emit("telemetryFixture", true),
      },
    },
  });
  disposables.push(
    v.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("ruyi.ruyiPath"))
        emit("configurationChange", true);
    }),
  );
  disposables.push(
    register("ruyi.packages.refresh", async () => emit("refreshFixture", true)),
  );
  entry.registerUpdateCommand(subscriptions);
  manage.registerManageCommand(subscriptions);
  manage.registerDetectCommand(subscriptions);
  service.manageService.initialize();
  return {
    start: () => v.commands.executeCommand("ruyi.setup.detect", true),
    cached: () => service.manageService.getAvailableRuyiUpdate() ?? null,
    waiting: f.waiting,
    release: f.release,
    finished: () => finished,
    dispose: () => {
      service.manageService.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
