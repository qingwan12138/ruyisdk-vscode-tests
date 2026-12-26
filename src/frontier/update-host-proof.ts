import assert from "node:assert/strict";
import { host } from "../explore/protocol";

export const revision = "b4c2e41986f11ec2824f10dd62154e07a3a31f66";
export const reviewed = {
  "setup/manage.service":
    "2a7b0f3584254d7a817e3c21feeb772a73d45f452d608ce2592f128c7af75926",
  "setup/manage.command":
    "7d20d6e537c03311004a19f6d0423ff3ff7ca27625f1d10e9e567cbe4741ea40",
  "setup/setup.command":
    "dcbccf1352f2aea16ba15da9bd50c81ab006773fcdcd1d9615437c2303b44e13",
  "setup/setup.helper":
    "55ed9b12af090802d847523d6138a877fc716abe342321eec2814f727cdb68ba",
  "common/notification.helper":
    "a11e13418637c5c1d5c741f0f25903bbacf975095a3a39b7ac85e2878c42cdb9",
} as const;
export const virtual = "/p3-fixture/ruyi";
export const releases = [
  { tag_name: "v0.58.0-beta.1", prerelease: true },
  { tag_name: "v0.56.0", prerelease: false },
  { tag_name: "v0.55.0", prerelease: false },
] as const;
export const endpoint = "https://api.github.com/repos/ruyisdk/ruyi/releases";
export const processInput = ["python3", "-m", "pipx", "upgrade", "ruyi"];
export const prompt =
  "A new version of Ruyi is available: 0.56.0 (current: 0.55.0)";
export const success = "Ruyi updated via pipx: 0.56.0";
export const progress = "Updating Ruyi via pipx...";
export const manage = "Select Ruyi installation";
export const methods =
  "Select the installation method you used to install Ruyi";
export const offer = "Update Ruyi to 0.56.0";
export const installed = "Ruyi 0.55.0";
export const phases = [
  "prompt",
  "later",
  "manage",
  "methods",
  "progress",
  "success",
  "done",
] as const;
export type Phase = (typeof phases)[number];
export type Point = {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
};
export type NativeState = {
  marker: string;
  bars: Point[];
  notices: { message: string; buttons: Point[] }[];
  picker: {
    placeholder: string;
    items: (Point & { description: string })[];
  } | null;
};
export type Event = { kind: string; at: number; value: any };
export type Emit = (kind: string, value: any) => void;
const exact = (rows: Point[], label: string) => {
  const found = rows.filter((p) => p.text === label);
  assert.equal(found.length, 1, "没有唯一可见的目标控件 " + label);
  const p = found[0];
  assert.ok([p.x, p.y, p.w, p.h].every((n) => Number.isFinite(n) && n > 0));
  return p;
};
export function target(stage: Phase, state: NativeState) {
  switch (stage) {
    case "prompt":
    case "success": {
      const [message, buttons] =
        stage === "prompt"
          ? [prompt, ["Update now", "Later"]]
          : [success, ["Reload Window", "Later"]];
      const notices = state.notices.filter((t) => t.message === message);
      assert.equal(notices.length, 1, "未出现唯一且正确的原生更新提示");
      assert.deepEqual(
        notices[0].buttons.map((p) => p.text),
        buttons,
      );
      return exact(notices[0].buttons, "Later");
    }
    case "later":
      return exact(state.bars, installed);
    case "manage":
    case "methods": {
      const p = state.picker;
      assert.equal(p?.placeholder, stage === "manage" ? manage : methods);
      assert.ok(p);
      const labels = p.items.map((x) => x.text);
      if (stage === "methods") {
        assert.deepEqual(labels.slice().sort(), ["pip", "pipx"]);
        return exact(p.items, "pipx");
      }
      assert.deepEqual(
        labels.filter((s) => s.startsWith("Update Ruyi to ")),
        [offer],
      );
      assert.equal(
        p.items.filter(
          (x) => x.text === "ruyi (0.55.0)" && x.description === "/p3-fixture",
        ).length,
        1,
      );
      assert.ok(!labels.some((x) => /beta|0\.58\.0/.test(x)));
      return exact(p.items, offer);
    }
    case "progress":
      assert.deepEqual(
        state.notices.map((t) => t.message),
        [progress],
      );
      return null;
    case "done":
      return null;
  }
}

export function judgeUpdateHost(a: any) {
  assert.deepEqual(
    [a.version, a.language, a.source, a.fixture, a.vsix],
    [host, "en", revision, true, false],
  );
  assert.match(a.session, /^[0-9a-f]{12}$/);
  assert.deepEqual(a.blobs, reviewed);
  assert.deepEqual(a.feed, releases);
  assert.deepEqual(
    a.frames.map((f: any) => f.stage),
    phases,
  );
  const events: Event[] = a.events;
  const values = (kind: string) =>
    events.filter((e) => e.kind === kind).map((e) => e.value);
  assert.ok(
    events.every(
      (e, i) =>
        Number.isSafeInteger(e.at) &&
        e.at > 0 &&
        (!i || e.at >= events[i - 1].at),
    ),
  );
  assert.deepEqual(values("denied"), [], "出现非白名单请求");
  assert.deepEqual(values("configurationChange"), [], "路径在操作期间发生写入");
  assert.deepEqual(values("warning"), []);
  assert.deepEqual(values("error"), []);
  assert.deepEqual(values("command"), [
    "ruyi.setup.detect",
    "ruyi.setup.manage",
    "ruyi.setup.update",
    "ruyi.packages.refresh",
  ]);
  assert.deepEqual(values("fetch"), [endpoint, endpoint, endpoint]);
  assert.deepEqual(
    values("information"),
    [
      [prompt, "Update now", "Later"],
      [success, "Reload Window", "Later"],
    ],
    "首次关闭后不得再次主动提示更新",
  );
  assert.deepEqual(values("answer"), ["Later", "Later"]);
  assert.deepEqual(values("progress"), [
    "Checking Ruyi installations and updates...",
    progress,
  ]);
  assert.deepEqual(values("progressEnd"), values("progress"));
  assert.deepEqual(values("choice"), ["__update__", "pipx"]);
  assert.deepEqual(
    values("updateFixture"),
    [processInput],
    "只允许一次受控 pipx upgrade",
  );
  assert.deepEqual(values("refreshFixture"), [true]);
  assert.deepEqual(values("released"), ["0.56.0"]);
  const calls = values("version");
  assert.ok(
    calls.length >= 5 &&
      calls.slice(0, -1).every((v) => v === "Ruyi 0.55.0") &&
      calls.at(-1) === "Ruyi 0.56.0",
  );
  const pick = values("quickPick");
  assert.equal(pick.length, 2);
  assert.deepEqual(
    pick.map((p) => p.placeholder),
    [manage, methods],
  );
  assert.deepEqual(
    pick[0].items
      .filter((v: any) => v.targetPath === "__update__")
      .map((v: any) => v.label),
    ["$(cloud-download) " + offer],
  );
  assert.deepEqual(
    pick[0].items
      .filter((v: any) => v.targetPath === virtual)
      .map((v: any) => v.label),
    ["$(package) ruyi (0.55.0)"],
  );
  assert.deepEqual(pick[1].items, [
    { label: "pip", method: "pip" },
    { label: "pipx", method: "pipx" },
  ]);
  const changed = events.filter((e) =>
    [
      "command",
      "fetch",
      "information",
      "answer",
      "quickPick",
      "choice",
      "screenshot",
      "click",
      "updateFixture",
      "released",
      "refreshFixture",
      "complete",
    ].includes(e.kind),
  );
  const route = changed.map((e) =>
    e.kind === "screenshot"
      ? "screenshot " + e.value.stage
      : e.kind === "command" || e.kind === "click" || e.kind === "complete"
        ? e.kind + " " + e.value
        : e.kind,
  );
  assert.deepEqual(route, [
    "command ruyi.setup.detect",
    "fetch",
    "information",
    "screenshot prompt",
    "click prompt",
    "answer",
    "screenshot later",
    "click later",
    "command ruyi.setup.manage",
    "fetch",
    "fetch",
    "quickPick",
    "screenshot manage",
    "click manage",
    "choice",
    "command ruyi.setup.update",
    "quickPick",
    "screenshot methods",
    "click methods",
    "choice",
    "updateFixture",
    "screenshot progress",
    "released",
    "command ruyi.packages.refresh",
    "refreshFixture",
    "information",
    "screenshot success",
    "click success",
    "answer",
    "complete ruyi.setup.update",
    "complete ruyi.setup.manage",
    "screenshot done",
  ]);
  assert.match(a.initial.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(
    [a.initial.path, a.initial.stored, a.initial.global, a.initial.check],
    [virtual, virtual, virtual, true],
  );
  assert.deepEqual(a.final, a.initial);
  const hashes = new Set<string>();
  const captures = events.filter((e) => e.kind === "screenshot");
  assert.equal(captures.length, phases.length);
  let previous = 0;
  for (const [index, frame] of a.frames.entries()) {
    const { stage, view } = frame;
    const capture = captures[index];
    assert.deepEqual(capture.value, {
      stage,
      file: frame.file,
      view,
      at: frame.at,
      sha256: frame.sha256,
    });
    assert.ok(frame.at <= capture.at);
    assert.equal(view.marker, "S053 " + a.session);
    assert.equal(frame.file, stage + ".png");
    assert.match(frame.sha256, /^[0-9a-f]{64}$/);
    hashes.add(frame.sha256);
    assert.ok(frame.at > previous);
    previous = frame.at;
    assert.deepEqual(frame.configuration, a.initial);
    assert.deepEqual(frame.target, target(stage, view));
    if (!["manage", "methods"].includes(stage)) assert.equal(view.picker, null);
    if (["later", "manage", "methods", "done"].includes(stage))
      assert.deepEqual(view.notices, []);
    if (stage === "prompt" || stage === "success")
      assert.equal(view.notices.length, 1);
    assert.equal(
      frame.cached,
      stage === "done" || stage === "success" ? null : "0.56.0",
    );
    if (frame.target) {
      const click = events.filter(
        (e) => e.kind === "click" && e.value === stage,
      );
      assert.equal(click.length, 1);
      assert.ok(click[0].at >= capture.at);
    }
  }
  // The empty post-dismissal and final screens can legitimately be identical.
  assert.ok(hashes.size >= 6);
  assert.equal(a.finished, true);
}

export function verifyUpdateHost(report: any): {
  id: "S053";
  status: string;
  detail: string;
} {
  assert.deepEqual(
    [
      report.id,
      report.mode,
      report.backend,
      report.scope,
      report.source,
      report.host,
      report.platform,
      report.arch,
      report.attempt,
    ],
    ["S053", "host-ui", "fixture", "lab", revision, host, "linux", "x64", "1"],
  );
  assert.equal(report.cleaned, true);
  assert.equal(report.hostAttempts.at(-1)?.state, "resolved");
  assert.equal(report.hostAttempts.at(-1)?.version, host);
  assert.equal(report.session, report.actual.session);
  assert.equal(report.exit, 0);
  assert.equal(report.status, "passed");
  assert.equal(report.reason, "");
  assert.equal(report.actual.status, report.status);
  assert.equal(report.actual.reason, report.reason);
  judgeUpdateHost(report.actual);
  return {
    id: "S053",
    status: "passed",
    detail:
      "真实 VS Code 扩展宿主加载固定上游模块。关闭首次通知后经原生状态栏选择稳定版 0.56.0 和 pipx，未重复通知，路径未改写。发行、CLI 和更新进程均为替身，未运行 pipx。",
  };
}
