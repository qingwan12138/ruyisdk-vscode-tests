import assert from "node:assert/strict";
import { prompts } from "./contract";

export type WizardFrame = { at: number; prompt: string; messages: string[] };
export type Reply = {
  kind: string;
  args: string[];
  reply: string;
  code: number;
  at?: number;
};

type View = { at: number; rows: unknown[]; active: string };
export type Lifecycle = {
  before: View;
  afterFailure: View;
  inbox: string[];
  retryAt: number;
  selectStart: number;
  selectedAt: number;
  selectEnd: number;
};

// Measure notification state while the first error remains unacknowledged.
// A history entry in Notification Center is not proof of a running task.
export function checkLifecycle(
  frames: WizardFrame[],
  trace: Reply[],
  state: Lifecycle,
) {
  const requests = trace.filter((row) => row.args.includes("venv"));
  assert.deepEqual(
    requests.map((r) => [r.kind, r.code]),
    [
      ["S073", 1],
      ["retry-create", 0],
    ],
  );
  assert.ok(
    requests[0].args.includes("./p3-first") &&
      requests[1].args.includes("./p3-next"),
  );
  const failureAt = requests[0].at!,
    successAt = requests[1].at!;
  const {
    before,
    afterFailure,
    inbox,
    retryAt,
    selectStart,
    selectedAt,
    selectEnd,
  } = state;
  const progress = (f: WizardFrame) =>
    f.messages.some((m) => m.startsWith("Creating venv"));
  const first = frames.findIndex(progress);
  const closed = frames.find((f, i) => i > first && !progress(f));
  const error = frames.find((f) =>
    f.messages.includes("Failed to create venv"),
  );
  const success = frames.find((f) =>
    f.messages.includes("Venv created successfully."),
  );
  if (
    first < 0 ||
    !closed ||
    !error ||
    !success ||
    ![
      before.at,
      afterFailure.at,
      failureAt,
      successAt,
      retryAt,
      selectStart,
      selectedAt,
      selectEnd,
      ...frames.map((f) => f.at),
    ].every(Number.isFinite) ||
    frames.some((f, i) => i > 0 && frames[i - 1].at > f.at)
  )
    throw Error("未取得进度、失败、重试成功的完整时序");
  assert.ok(
    before.at * 1000 <= frames[first].at && frames[first].at < failureAt,
  );
  assert.ok(failureAt <= error.at && error.at <= afterFailure.at * 1000);
  assert.ok(
    failureAt <= closed.at &&
      closed.at <= failureAt + 2000 &&
      closed.at <= afterFailure.at * 1000,
    "模拟 CLI 返回失败后应在 2 秒内关闭进度，无需点击通知",
  );
  assert.ok(
    afterFailure.at * 1000 <= retryAt &&
      retryAt < successAt &&
      successAt <= success.at &&
      success.at <= selectStart &&
      selectStart <= selectedAt &&
      selectedAt <= selectEnd,
    "旧错误未处理时必须能独立重试，且不得提前成功",
  );
  assert.ok(
    !frames.some((f) => f.at > closed.at && f.at < retryAt && progress(f)),
  );
  for (const point of [before, afterFailure]) {
    assert.equal(point.active, "No Active Venv");
    assert.deepEqual(point.rows, []);
  }
  assert.equal(inbox.filter((m) => m === "Failed to create venv").length, 1);
  assert.ok(
    inbox.every((m) => !/Venv created successfully|Creating venv/.test(m)),
    "首次失败未处理时通知中心仍有进度或成功提示",
  );
  return {
    pendingAt: frames[first].at,
    failureAt,
    errorAt: error.at,
    closedAt: closed.at,
    delayMs: closed.at - failureAt,
    retryAt,
    successAt: success.at,
    selectStart,
    selectedAt,
    selectEnd,
  };
}

export function checkEmpty(
  language: keyof typeof prompts,
  frames: WizardFrame[],
  trace: Reply[],
  writes: { before: string[]; events: unknown[]; after: string[] },
) {
  const p = prompts[language];
  const seen = frames.filter((f) => f.prompt.includes(p.profile));
  // Validate the positive control too: a missing observer must not pass a
  // negative assertion about a picker that should never have been opened.
  const queries = trace.filter((c) => c.args.includes("toolchain"));
  const samples = ["empty", "foreign", "recovered"];
  assert.deepEqual(
    trace
      .filter((c) => c.args.includes("profile-v1") && c.code === 0)
      .map((c) => c.kind),
    samples,
  );
  assert.deepEqual(
    queries.map((q) => q.kind),
    samples,
  );
  assert.ok(queries.every((q) => q.code === 0));
  assert.equal(queries[0].reply, "");
  const foreign = JSON.parse(queries[1].reply).vers;
  assert.ok(
    foreign.length > 0 &&
      foreign.every((v: { remarks: string[] }) =>
        v.remarks.includes("no-binary-for-current-host"),
      ),
  );
  assert.ok(!trace.some((c) => c.args.includes("venv")));
  const steps = frames.map((f) =>
    f.prompt.includes(p.profile)
      ? "profile"
      : Object.values(prompts).some((l) => f.prompt.includes(l.tools))
        ? "tools"
        : "",
  );
  const sequence = steps.filter((v, i) => v && v !== steps[i - 1]);
  if (seen.length < 3 || !sequence.includes("tools"))
    throw Error("未取得三次配置选择与恢复选择器的可见证据");
  assert.deepEqual(
    sequence,
    ["profile", "profile", "profile", "tools"],
    "无可用版本时不应进入工具链选择",
  );
  // A stale error from the first attempt must not satisfy the second sample.
  const notices = frames.filter(
    (f, i) =>
      f.messages.includes(p.none) && !frames[i - 1]?.messages.includes(p.none),
  );
  assert.equal(notices.length, 2, "两种输入必须各自触发一条本地化错误通知");
  const profiles = frames.filter(
    (_, i) => steps[i] === "profile" && steps[i - 1] !== "profile",
  );
  for (const [i, notice] of notices.entries()) {
    assert.ok(
      profiles[i].at <= queries[i].at! &&
        queries[i].at! <= notice.at &&
        notice.at < profiles[i + 1].at,
      "错误提示没有对应到本次查询",
    );
  }
  assert.deepEqual(
    writes,
    { before: [], events: [], after: [] },
    "无可用版本与取消重试期间不得写入工作区",
  );
}

export type Video = {
  start: number;
  stop: number;
  frames: number;
  seconds: number;
  width: number;
  height: number;
  sha256: string;
};
export function checkRecording(
  video: Video,
  steps: { stage: string; at: number }[],
) {
  const { start, stop, frames, seconds, width, height } = video;
  const elapsed = (stop - start) / 1000;
  if (
    ![
      start,
      stop,
      frames,
      seconds,
      width,
      height,
      ...steps.map((s) => s.at),
    ].every(Number.isFinite) ||
    width !== 1440 ||
    height !== 1000 ||
    !/^[0-9a-f]{64}$/.test(video.sha256) ||
    !Number.isSafeInteger(frames) ||
    seconds <= 0 ||
    elapsed <= 0 ||
    frames < Math.ceil(seconds * 4) ||
    seconds + 0.25 < elapsed ||
    steps.length !== 7 ||
    steps.some(
      (s, i) => s.at < start || s.at > stop || (i && s.at <= steps[i - 1].at),
    )
  )
    throw Error("缺少完整的连续选择录屏或阶段时间不符");
  assert.deepEqual(
    steps.map((s) => s.stage),
    ["before", "first", "two", "upgrade", "filter", "switch-back", "restore"],
  );
}
