import { test } from "node:test";
import assert from "node:assert/strict";
import { classification, localized, requireScript } from "./locale-repair";
test("only the precise Chinese emulator title maps back to the CLI category", () => {
  assert.equal(localized("emulator", "zh-cn"), "emulator（模拟器）");
  assert.equal(localized("emulator", "en"), "emulator");
  assert.equal(localized("qemu-user", "zh-cn"), "qemu-user");
  for (const label of [
    "emulator",
    "emulator（仿真）",
    "emulator（模拟器） extra",
    "emulator（模拟器）\n",
    "emulator（模拟器） 2 versions",
  ])
    assert.equal(classification(label, "zh-cn"), null);
  assert.equal(classification("emulator（模拟器）", "zh-cn"), "emulator");
});
test("a second local observer repair must preserve the label and re-check its CLI identity", () => {
  const clean =
    "export async function S051(ui: Driver): Promise<void> {await ui.localizedCategory();await ui.capture();await ui.verify();}";
  requireScript("S051", clean);
  for (const x of ["prefix", "ignore", "changeAssertion", "readVisibleLines"])
    assert.throws(() =>
      requireScript("S051", clean.replace("localizedCategory", x)),
    );
});
