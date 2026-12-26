import assert from "node:assert/strict";
import { valid } from "semver";
import { need } from "../reach/judge";
import { loaded } from "./repository-judge";

export const miss = "p3-index-no-match-043";
export const errorMessage = "Failed to load packages.";
export const marker = /(?:tomllib\.)?TOMLDecodeError:\s*Unterminated string\b/i;
export function manifest(root: string, version: string) {
  need(
    /^\/tmp\/p0-[A-Za-z0-9]{6}$/.test(root) &&
      valid(version) === version &&
      /^[0-9][\w.+-]+$/.test(version),
    "本轮临时目录或 wlink 版本不可核验",
  );
  return (
    root +
    "/home/.cache/ruyi/repos/ruyisdk/packages/board-util/wlink/" +
    version +
    ".toml"
  );
}

export function cut(content: Buffer, digest: string) {
  const n = content.indexOf(34);
  need(
    n > 0 &&
      n < 100 &&
      n + 1 < content.length &&
      /^[a-f0-9]{64}$/.test(digest) &&
      content.includes(digest),
    "清单未包含本机归档的 SHA-256 或无法定位首个字符串",
  );
  return n + 1;
}
export function faultExit(code: number | null, output: string) {
  need(
    code === 1 && marker.test(output),
    "独立真实 Ruyi 未产生预期的 TOML 解析错误",
  );
}

export type Call = {
  args: string[];
  binary: string;
  parent: string;
  started: number;
  outage: boolean;
  exit: number;
};
export function reread(
  calls: Call[],
  start: number,
  binary: string,
  exit: number,
) {
  need(
    !calls.some((c) => c.args.includes("update")),
    "发现额外更新调用，无法保证同一索引",
  );
  const fresh = calls.filter((c) => loaded(c.args));
  need(
    fresh.length > 0 &&
      fresh.every(
        (c) =>
          c.binary === binary &&
          c.parent?.endsWith("/code") &&
          c.outage === false &&
          c.started * 1000 >= start &&
          c.exit === exit,
      ),
    "缺少点击后 VS Code 调用同一真实 CLI 的完整列包记录，或退出码与独立 CLI 不一致",
  );
  return fresh;
}

export type Hint = { text: string; source: string };
export function captureKind(hint: Hint) {
  if (
    /running the contributed command|command ['"].+['"] (?:failed|resulted in an error)/i.test(
      hint.text,
    )
  )
    return "host";
  if (/\bRuyiSDK\b/i.test(hint.source)) return "extension";
  return "unattributed";
}
type View = { message: string; rows: string[] };
export function compareFault(p: {
  ordinary: View;
  normal: View;
  fault: View;
  repeat: View;
  recovered: View;
  final: View;
  version: string;
}) {
  for (const item of [p.ordinary, p.normal, p.recovered]) {
    assert.equal(
      item.message,
      "Searching '" + miss + "': No results found.",
      "正常或恢复后未命中提示不符合实际目录",
    );
    assert.deepEqual(item.rows, [], "未匹配查询不应产生结果");
  }
  assert.equal(p.final.message, "Searching 'wlink'");
  for (const name of ["board-util", "wlink", p.version])
    assert.ok(p.final.rows.includes(name), "原始目录恢复后界面缺少 " + name);
  for (const item of [p.fault, p.repeat])
    assert.equal(
      item.message,
      errorMessage,
      "真实列包发生解析错误，侧栏必须明确提示加载失败",
    );
}
