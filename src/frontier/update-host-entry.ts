import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import * as vscode from "vscode";
import { host } from "../explore/protocol";
import { connect } from "./update-host-ports";
import { nativeWindow } from "./update-host-view";
import {
  revision,
  releases,
  virtual,
  target,
  installed,
  manage,
  judgeUpdateHost,
  stableMs,
  profileSnapshot,
  verifyStartup,
  type StartupSample,
  type Phase,
  type Emit,
  type NativeState,
} from "./update-host-proof";

export async function run() {
  const {
    S053_SESSION: session,
    S053_OUT: out,
    S053_PROFILE: profile,
    S053_PORT: port,
    HOME,
  } = process.env;
  if (
    !out ||
    !profile ||
    !session ||
    !/^[a-f0-9]{12}$/.test(session) ||
    !/^\/tmp\/p3-s053-[a-zA-Z0-9]{6}\/profile$/.test(profile) ||
    HOME !== join(profile, "../home") ||
    fs.realpathSync(profile) !== profile ||
    !out.endsWith("/reports/update-host") ||
    fs.realpathSync(out) !== out ||
    fs.existsSync(virtual)
  )
    throw Error("拒绝非隔离测试环境");
  const version = vscode.version,
    language = vscode.env.language;
  if (
    version !== host ||
    language !== "en" ||
    vscode.workspace.workspaceFolders?.length ||
    vscode.extensions.getExtension("ruyisdk.ruyisdk-vscode-extension") ||
    (await vscode.commands.getCommands(true)).some((id) =>
      id.startsWith("ruyi."),
    )
  )
    throw Error("实验必须在独立、未装产品 VSIX 的英文空白宿主运行");
  const a: any = {
    session,
    source: revision,
    version,
    language,
    fixture: true,
    vsix: false,
    feed: releases,
    blobs: {},
    frames: [],
    events: [],
    finished: false,
    status: "blocked",
    reason: "",
  };
  const save = () =>
    fs.writeFileSync(join(out, "host.json"), JSON.stringify(a, null, 2) + "\n");
  const emit: Emit = (kind, value) => {
    a.events.push({
      kind,
      at: Date.now(),
      value: JSON.parse(JSON.stringify(value)),
    });
    save();
  };
  const configuration = () => {
    const config = vscode.workspace.getConfiguration("ruyi");
    const bytes = fs.readFileSync(join(profile, "User/settings.json"));
    return {
      path: config.get("ruyiPath"),
      global: config.inspect("ruyiPath")?.globalValue,
      stored: JSON.parse(bytes.toString())["ruyi.ruyiPath"],
      check: config.get("checkForUpdates"),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  };
  save();
  const marker = "S053 " + session;
  const badge = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    10000,
  );
  let ui: Awaited<ReturnType<typeof nativeWindow>> | undefined;
  let loaded: ReturnType<typeof connect> | undefined;
  try {
    // Before loading any upstream module, record the first complete profile,
    // any byte changes and the end of a stable interval. Every key is checked.
    const samples: StartupSample[] = (a.startup = []);
    const started = Date.now();
    for (;;) {
      const snapshot = profileSnapshot(
        fs.readFileSync(join(profile, "User/settings.json")),
      );
      const at = Date.now();
      const previous = samples.at(-1);
      if (!previous || previous.profile.sha256 !== snapshot.sha256) {
        samples.push({ at, profile: snapshot });
        save();
        if (snapshot.changed.length)
          throw Error("隔离宿主启动配置存在意外增删或语义变更");
      } else if (at - previous.at >= stableMs) {
        samples.push({ at, profile: snapshot });
        save();
        break;
      }
      if (at - started >= 12000) throw Error("隔离宿主启动配置未稳定");
      await pause(150);
    }
    a.initial = configuration();
    verifyStartup(samples, a.initial.sha256);
    if (
      a.initial.path !== virtual ||
      a.initial.global !== virtual ||
      a.initial.stored !== virtual ||
      a.initial.check !== true
    )
      throw Error("真实隔离配置未就绪");
    badge.text = marker;
    badge.show();
    const view = (ui = await nativeWindow(out, Number(port), marker, emit));
    const app = (loaded = connect(vscode, emit, a.blobs));
    const quiet = (s: NativeState) => !s.notices.length && !s.picker;
    const panel = (s: NativeState) =>
      !!s.picker?.items.length && !s.notices.length;
    const notice = (s: NativeState) =>
      s.notices.some((n) => n.buttons.length >= 2);
    const capture = async (
      stage: Phase,
      ready: (s: NativeState) => boolean,
    ) => {
      const receipt = await view.capture(stage, ready);
      const row = {
        ...receipt,
        configuration: configuration(),
        cached: app.cached(),
        target: null as ReturnType<typeof target>,
      };
      a.frames.push(row);
      save();
      row.target = target(stage, row.view);
      save();
      if (row.target) await view.click(stage, row.target);
    };
    await view.wait(
      (s) => quiet(s) && s.bars.some((p) => p.text === installed),
      "status",
    );
    await app.start();
    await capture("prompt", notice);
    await view.wait(quiet, "dismissal");
    // Wait with the status item visible. Do not manually refresh the cache
    // or invoke the manager. Only the real UI click can launch the next step.
    await pause(950);
    await capture("later", quiet);
    await capture("manage", panel);
    await capture(
      "methods",
      (s) => panel(s) && s.picker?.placeholder !== manage,
    );
    await capture(
      "progress",
      (s) => app.waiting() && !s.picker && s.notices.length > 0,
    );
    app.release();
    await capture("success", notice);
    await capture("done", (s) => app.finished() && quiet(s));
    await pause(600);
    a.final = configuration();
    a.finished = app.finished();
    judgeUpdateHost(a);
    a.status = "passed";
  } catch (e) {
    a.reason = String(e).slice(0, 450);
    a.status =
      e instanceof assert.AssertionError
        ? "failed"
        : a.events.some((e: any) => e.kind === "denied" || e.kind === "error")
          ? "script"
          : "blocked";
  } finally {
    loaded?.dispose();
    badge.dispose();
    ui?.close();
    save();
  }
}
