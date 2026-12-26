import assert from "node:assert/strict";
import { Blocked } from "./results";

export function mirrorReady(
  commit: string,
  refs: string,
  exit: number | null,
  signal: string | null,
) {
  if (exit !== null || signal !== null)
    throw new Blocked("Git daemon 已退出 " + (signal ?? exit));
  return refs.trim() === commit + "\trefs/heads/main";
}

export function bashUnavailable(
  errors: (string | undefined)[],
  shExit: number | null,
) {
  return (
    shExit === 0 &&
    errors.length === 3 &&
    errors.every((code) => code === "ENOENT" || code === "EACCES")
  );
}
export function roots(s: { rows: string[]; levels: number[] }) {
  assert.equal(s.rows.length, s.levels.length);
  return s.rows.filter((_, i) => s.levels[i] === 1).sort();
}
export function verifyRefresh(a: {
  originalRoots: string[];
  restoredRoots: string[];
  cliBefore: string[];
  cliDisabled: string[];
  cliEnabled: string[];
  hidden: { rows: string[] };
}) {
  assert.ok(a.originalRoots.length && a.cliBefore.includes("board-util/wlink"));
  for (const group of a.originalRoots)
    assert.ok(
      a.cliBefore.some((pkg) => pkg.startsWith(group + "/")),
      "侧栏分类没有对应的 CLI 软件包 " + group,
    );
  assert.deepEqual(a.cliDisabled, []);
  assert.deepEqual(a.hidden.rows, []);
  assert.deepEqual(a.cliEnabled, a.cliBefore, "CLI 包清单未恢复");
  assert.deepEqual(a.restoredRoots, a.originalRoots, "侧栏分类未完整恢复");
}
export function verifyProgress(a: {
  protocol: string;
  installArgs: string[];
  events: {
    ty?: string;
    progress_bytes?: number;
    total_bytes?: number;
    line?: string;
  }[];
  expectedTotal: string;
  indexBytes: number;
  totals: string[];
}) {
  assert.ok(a.installArgs.includes("install"));
  assert.equal(
    a.protocol,
    a.installArgs.includes("--porcelain") ? "downloadprogress-v1" : "curl",
  );
  assert.equal(a.indexBytes, 2086666);
  assert.equal(a.expectedTotal, "1.99 MiB");
  if (a.protocol === "downloadprogress-v1")
    assert.deepEqual(
      a.events.map((e) => [e.ty, e.progress_bytes, e.total_bytes]),
      [
        [a.protocol, 524288, a.indexBytes],
        [a.protocol, 1048576, a.indexBytes],
      ],
    );
  else
    assert.deepEqual(
      a.events.map((e) => e.line?.split(/\s+/).slice(0, 4)),
      [
        ["25", "1.9M", "25", "512k"],
        ["50", "1.9M", "50", "1024k"],
      ],
    );
  assert.deepEqual(
    a.totals,
    [a.expectedTotal, a.expectedTotal],
    "两次下载进度总量都应与悬浮提示完全一致",
  );
}
