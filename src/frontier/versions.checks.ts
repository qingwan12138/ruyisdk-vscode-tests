import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyVersions } from "./versions-judge";
function sample(zh = false) {
  const pick = {
    status: "Ruyi 0.55.0",
    labels: ["ruyi (0.55.0)"],
    descriptions: ["/tmp/profile/trace"],
    details: [zh ? "版本：0.55.0" : "Version: 0.55.0"],
    placeholder: zh ? "选择 Ruyi 安装位置" : "Select Ruyi installation",
  };
  return {
    path: "/tmp/profile/trace/ruyi",
    initial: "",
    cancelled: "",
    manual: "/tmp/profile/trace/ruyi",
    raw: "Ruyi 0.55.0\n",
    auto: pick,
    recheck: structuredClone(pick),
    calls: [2, 5],
  };
}
test("S051 en + zh compare the same path, one product prefix and one clean version", () => {
  for (const zh of [false, true]) {
    verifyVersions(sample(zh), zh);
    for (const part of ["auto", "recheck"] as const) {
      for (const wrong of [
        { status: "Ruyi Ruyi 0.55.0" },
        { status: "Ruyi 0.55.0\nwarning" },
        { labels: ["ruyi (Ruyi 0.55.0)"] },
        { details: ["Version: 0.55.0\nRuyi 0.54.0"] },
        { descriptions: ["/usr/bin"] },
        { placeholder: "Other" },
      ]) {
        const a = sample(zh);
        Object.assign(a[part], wrong);
        assert.throws(() => verifyVersions(a, zh));
      }
    }
    for (const wrong of [
      { manual: "" },
      { initial: "/usr/bin/ruyi" },
      { cancelled: "/tmp/profile/trace/ruyi" },
      { calls: [1, 1] },
      { raw: "Ruyi 0.54.0\n" },
    ]) {
      assert.throws(() => verifyVersions({ ...sample(zh), ...wrong }, zh));
    }
  }
});
