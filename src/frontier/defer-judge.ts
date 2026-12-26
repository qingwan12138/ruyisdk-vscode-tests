import assert from "node:assert/strict";
import { gt, valid } from "semver";
import { Blocked } from "../results";

export const installed = "0.54.0";

export function stableTarget(release: any): string {
  const tag = release?.tag_name;
  if (
    typeof tag !== "string" ||
    !/^v?\d+\.\d+\.\d+$/.test(tag) ||
    !valid(tag) ||
    !gt(tag, installed) ||
    release.prerelease !== false ||
    release.draft !== false ||
    release.html_url !== "https://github.com/ruyisdk/ruyi/releases/tag/" + tag
  )
    throw new Blocked(
      "官方 latest 记录未能证明有高于 " + installed + " 的较新正式版",
    );
  return tag.replace(/^v/, "");
}

export function checkAccess(lines: string[], required: number) {
  const error = lines.find((l) => /Failed to fetch GitHub releases/.test(l));
  if (error) throw new Blocked("插件无法获取 GitHub Releases：" + error);
  const count = lines.filter((l) =>
    /Fetched [1-9]\d* releases from GitHub/.test(l),
  ).length;
  if (count < required)
    throw new Blocked(
      "插件发行信息读取证据不足，已见 " + count + " 次，需 " + required + " 次",
    );
  return count;
}

export function offer(labels: string[], stable: string) {
  const expected = "Update Ruyi to " + stable;
  assert.deepEqual(
    labels.filter((l) => l.startsWith("Update Ruyi to ")),
    [expected],
    "管理入口的更新项应唯一并指向最新正式版",
  );
  assert.equal(
    labels.filter((l) => /^ruyi \(0\.54\.0\)(?: |$)/.test(l)).length,
    1,
    "缺少唯一的原有安装项",
  );
  return labels.indexOf(expected);
}

export function verifyDeferred(a: {
  first: string;
  expected: string;
  extra: string[];
  methods: string[];
  before: unknown;
  atMethods: unknown;
  after: unknown;
}) {
  assert.equal(
    a.first,
    "A new version of Ruyi is available: " +
      a.expected +
      " (current: " +
      installed +
      ")",
    "首次升级提示的目标或当前版本有误",
  );
  assert.deepEqual(a.extra, [], "关闭通知后重复打扰、意外更新或改写路径");
  assert.deepEqual(
    [...a.methods].sort(),
    ["pip", "pipx"],
    "安装方式选择器未完整显示",
  );
  assert.deepEqual(
    a.atMethods,
    a.before,
    "进入更新方式选择器前，原有文件或配置已改变",
  );
  assert.deepEqual(a.after, a.before, "取消更新后，原有文件或配置发生了变化");
}
