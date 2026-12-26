import assert from "node:assert/strict";
import { posix } from "node:path";
export function verifyVersions(a: any, zh: boolean) {
  assert.equal(a.initial, "", "自动探测必须从未设置路径的配置开始");
  assert.equal(a.cancelled, a.initial, "取消选择后路径发生了变化");
  assert.equal(a.manual, a.path, "手动选择后读取到的路径与原安装不符");
  assert.ok(a.raw.trim().split(/\s+/).includes("0.55.0"), "实际 CLI 版本不符");
  assert.ok(
    a.calls[0] > 0 && a.calls[1] > a.calls[0],
    "重新打开时缺少新的版本探测",
  );
  for (const entry of [a.auto, a.recheck]) {
    assert.equal(entry.status, "Ruyi 0.55.0", "状态栏产品名称或版本异常");
    assert.equal(
      entry.placeholder,
      zh ? "选择 Ruyi 安装位置" : "Select Ruyi installation",
    );
    assert.deepEqual(entry.descriptions, [posix.dirname(a.path)]);
    assert.equal(entry.labels.length, 1);
    assert.match(entry.labels[0], /^ruyi \(0\.55\.0\)(?: [^\r\n]*)?$/);
    assert.equal(entry.labels[0].match(/ruyi/gi)?.length, 1, "重复的产品名称");
    assert.equal(
      entry.labels[0].match(/0\.55\.0/g)?.length,
      1,
      "重复的产品版本",
    );
    assert.deepEqual(entry.details, [zh ? "版本：0.55.0" : "Version: 0.55.0"]);
  }
}
