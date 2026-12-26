import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  compareFault,
  captureKind,
  cut,
  faultExit,
  miss,
  reread,
  manifest,
} from "./index-fault-judge";

test("S043-index 只允许本轮真实仓库 wlink 对应版本，截断前检查原文", () => {
  const root = "/tmp/p0-xYz390";
  assert.equal(
    manifest(root, "0.1.2-ruyi.20260501"),
    root +
      "/home/.cache/ruyi/repos/ruyisdk/packages/board-util/wlink/0.1.2-ruyi.20260501.toml",
  );
  for (const [base, v] of [
    [root, "../../any"],
    ["/tmp", "1.0.0"],
    [root + "/nested", "1.0.0"],
  ])
    assert.throws(() => manifest(base, v), Blocked);
  const f = Buffer.from('format = "v1"\nsha256 = "' + "a".repeat(64) + '"\n');
  assert.equal(f.subarray(0, cut(f, "a".repeat(64))).toString(), 'format = "');
  assert.throws(() => cut(f, "b".repeat(64)), Blocked);
  assert.throws(() => cut(Buffer.from("no quotes"), "a".repeat(64)), Blocked);
});
test("S043-index 证据必须是对应解析错误，拒绝旧记录、缓存、模拟与网络更新", () => {
  const error =
    "tomllib.TOMLDecodeError: Unterminated string (at end of document)";
  faultExit(1, error);
  assert.throws(() => faultExit(0, error), Blocked);
  assert.throws(() => faultExit(1, "unreachable"), Blocked);
  const row = {
    started: 1.01,
    binary: "/bin/ruyi",
    parent: "/tmp/Code/code",
    args: ["--porcelain", "list", "--name-contains", ""],
    exit: 1,
    outage: false,
  };
  assert.equal(reread([row], 1000, row.binary, 1).length, 1);
  for (const patch of [
    { started: 0.8 },
    { binary: "other" },
    { parent: "/usr/bin/node" },
    { exit: 0 },
    { outage: true },
    { args: ["--porcelain", "list", "--name-contains", "wlink"] },
  ]) {
    assert.throws(
      () => reread([{ ...row, ...patch }], 1000, row.binary, 1),
      Blocked,
    );
  }
  assert.throws(
    () => reread([row, { ...row, args: ["update"] }], 1000, row.binary, 1),
    Blocked,
  );
  assert.throws(() => reread([], 1000, row.binary, 1), Blocked);
});
test("S043-index 宿主报错、插件标明来源和未知来源分开记录", () => {
  assert.equal(
    captureKind({
      text: "Running the contributed command: 'ruyi.packages.shallow-refresh' failed. TOMLDecodeError",
      source: "RuyiSDK",
    }),
    "host",
  );
  assert.equal(
    captureKind({
      text: "Failed to load packages.",
      source: "Source: RuyiSDK",
    }),
    "extension",
  );
  assert.equal(
    captureKind({ text: "Failed to load packages.", source: "" }),
    "unattributed",
  );
});
test("S043-index 真正未命中、故障、同词恢复及正向版本检查不能互相替代", () => {
  const empty = {
    message: "Searching '" + miss + "': No results found.",
    rows: [],
  };
  const failure = { message: "Failed to load packages.", rows: [] };
  const final = {
    message: "Searching 'wlink'",
    rows: ["board-util", "wlink", "1.0.0"],
  };
  const proof = {
    ordinary: empty,
    normal: empty,
    fault: failure,
    repeat: failure,
    recovered: empty,
    final,
    version: "1.0.0",
  };
  compareFault(proof);
  for (const patch of [
    { fault: empty },
    { ordinary: failure },
    { repeat: empty },
    { normal: failure },
    { recovered: failure },
    { final: empty },
    { version: "1.0.1" },
  ]) {
    assert.throws(
      () => compareFault({ ...proof, ...patch }),
      assert.AssertionError,
    );
  }
});
