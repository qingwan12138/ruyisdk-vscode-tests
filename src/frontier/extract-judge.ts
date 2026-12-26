import assert from "node:assert/strict";
import { posix as path } from "node:path";
export const destinationLabels = [
  "Extract to current folder",
  "Extract to new subfolder",
  "Manually select...",
];
export type Destination = { label: string; description: string; text: string };
export function verifyDestinations(
  rows: Destination[],
  base: string,
  name: string,
) {
  assert.deepEqual(
    rows.map((r) => r.label),
    destinationLabels,
    "解压去向名称或顺序异常",
  );
  assert.equal(rows[0].text, "Extracted path: " + base, "当前目录未完整列出");
  assert.equal(
    rows[1].text,
    "Extracted path: " + path.join(base, name),
    "新子目录未完整列出",
  );
  assert.equal(rows[1].description, name, "新子目录缺少独立的名称");
}
export type Manifest = Record<string, string>;
type Delta = Record<string, string | null>;
export function manifestDelta(before: Manifest, after: Manifest): Delta {
  return Object.fromEntries(
    [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort()
      .filter((k) => before[k] !== after[k])
      .map((k) => [k, after[k] ?? null]),
  );
}
export function verifyExtraction(o: {
  path: string;
  source: string;
  exit: number;
  notice: string;
  change: Delta;
  relative: string;
  files: Manifest;
  created?: boolean;
}) {
  assert.equal(o.exit, 0, "真实解压命令失败");
  assert.equal(
    o.notice,
    "Successfully extracted " + o.source + " to " + o.path,
    "成功信息与真实目标不符",
  );
  assert.ok(o.files["rvv-autovec/test.c"], "对照目录缺少示例源码");
  const expected: Manifest = Object.fromEntries(
    Object.entries(o.files).map(([p, d]) => [
      o.relative ? o.relative + "/" + p : p,
      d,
    ]),
  );
  if (o.created) expected[o.relative + "/"] = "directory";
  assert.deepEqual(
    o.change,
    expected,
    "解压内容与原始对照不符或写入了目标之外的目录",
  );
}
const progress =
  /^(?:Extracting |Successfully extracted |RuyiSDK failed to extract)/;
export function verifyCancellation(
  change: Delta,
  calls: number,
  notices: string[],
) {
  assert.deepEqual(change, {}, "取消后新增、修改或删除了文件");
  assert.equal(calls, 0, "取消后仍调用了真实解压命令");
  assert.deepEqual(
    notices.filter((s) => progress.test(s)),
    [],
    "取消后仍出现解压或结果提示",
  );
}
export function verifyDenial(o: {
  exit: number;
  notice: string;
  details: string;
  stderr: string;
  change: Delta;
  remaining: string[];
}) {
  assert.ok(o.exit > 0, "不可写目录被报告为成功");
  assert.equal(o.notice, "RuyiSDK failed to extract the source package");
  const clean = (s: string) => s.replace(/\r\n?/g, "\n").trim();
  assert.match(
    o.stderr,
    /permission denied|operation not permitted|EACCES/i,
    "真实 CLI 未出现预设的权限诊断",
  );
  assert.equal(
    clean(o.details),
    "Ruyi failed to unpack the files: " + clean(o.stderr),
    "错误详情未保留原始权限诊断",
  );
  assert.deepEqual(o.change, {}, "错误期间工作区发生了改动");
  assert.deepEqual(
    o.remaining.filter((s) =>
      /^(?:Extracting |Successfully extracted )/.test(s),
    ),
    [],
    "失败后进度仍显示或出现成功通知",
  );
}
