import assert from "node:assert/strict";
export type Proc = { id: string; proc: string };
export type Recovered = {
  target: string;
  bytes: number[];
  total: number;
  at: number;
  signalAt: number;
  stoppedAt: number;
  before: Proc[];
  after: Proc[];
  settled: { at: number; files: Record<string, number> }[];
  notInstalled: boolean;
  canRetry: boolean;
  versions: string[];
  label: string;
  afterUninstall: string[];
  retry: string;
  installs: number[];
  origin: string;
};
export function assertRecovery(r: Recovered) {
  assert.match(r.target, /^[a-zA-Z0-9._-]+@[^@\s]+$/);
  assert.equal(r.bytes.length, 2);
  assert.ok(
    r.bytes[0] > 0 && r.bytes[0] < r.bytes[1] && r.bytes[1] < r.total,
    "取消前没有持续传输",
  );
  assert.ok(r.at <= r.signalAt && r.signalAt <= r.stoppedAt);
  assert.ok(
    r.before.length && r.before.some((p) => p.id === String(r.installs[0])),
  );
  assert.deepEqual(r.after, [], "存在相关下载进程");
  assert.ok(
    r.settled.length >= 2 &&
      r.settled[0].at >= r.stoppedAt &&
      r.settled.at(-1)!.at - r.settled[0].at >= 2000,
  );
  for (const state of r.settled)
    assert.deepEqual(
      state.files,
      r.settled[0].files,
      "停止后缓存或安装目录仍被写入",
    );
  assert.equal(r.notInstalled, true);
  assert.equal(r.canRetry, true);
  assert.equal(r.target, r.retry);
  assert.equal(r.installs.length, 2);
  assert.equal(new Set(r.installs).size, 2);
  assert.match(r.origin, /\/code$/);
  assert.deepEqual(r.versions, [r.target.split("@")[1]]);
  assert.match(r.label, /\b1\/\d+ installed/);
  assert.deepEqual(r.afterUninstall, []);
}
export function assertCopy(
  selected: string,
  retained: string,
  menu: boolean,
  pasted: string,
) {
  assert.ok(selected.trim().length > 0);
  assert.equal(retained, selected, "右键后选区改变");
  assert.equal(menu, true, "没有可用的 Copy");
  assert.equal(pasted, selected, "粘贴文本与真实选区不同");
}
