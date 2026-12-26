import assert from "node:assert/strict";
import test from "node:test";
import { fixtures } from "./update-host-ports";
import {
  endpoint,
  processInput,
  releases,
  virtual,
  installed,
  prompt,
  success,
  methods,
  manage,
  offer,
  target,
  type NativeState,
  type Point,
  verifyUpdateHost,
} from "./update-host-proof";

test("fixture I/O accepts only one virtual executable, exact version args and a fixed release endpoint", async () => {
  const recorded: string[] = [];
  const f = fixtures((k) => recorded.push(k));
  const response = await f.feed(endpoint);
  assert.deepEqual(await response.json(), releases);
  assert.equal((await f.probe(virtual, ["--version"])).stdout, "Ruyi 0.55.0\n");
  await assert.rejects(f.feed(endpoint + "?other"));
  await assert.rejects(f.probe("/usr/bin/ruyi", ["--version"]));
  await assert.rejects(f.probe(virtual, ["install"]));
  assert.equal(recorded.filter((x) => x === "denied").length, 3);
});

test("no update before the approved UI choice and no real or repeated process dispatch", async () => {
  const records: any[] = [];
  const f = fixtures((k, v) => records.push([k, v]));
  const ask = () =>
    f.update(processInput[0], processInput.slice(1), { timeout: 60000 });
  await assert.rejects(ask);
  assert.throws(() => f.allowSelected("pip"));
  assert.throws(() => f.release());
  f.allowSelected("pipx");
  for (const bad of [
    ["pipx", "upgrade", "ruyi"],
    ["python3", "-m", "pipx", "install", "ruyi"],
    ["python3", "-m", "pipx", "upgrade", "other"],
  ])
    await assert.rejects(f.update(bad[0], bad.slice(1), { timeout: 60000 }));
  const hold = ask();
  assert.equal(f.waiting(), true);
  assert.equal((await f.probe(virtual, ["--version"])).stdout, "Ruyi 0.55.0\n");
  f.release();
  await hold;
  assert.equal((await f.probe(virtual, ["--version"])).stdout, "Ruyi 0.56.0\n");
  assert.equal(f.waiting(), false);
  await assert.rejects(ask);
  assert.throws(() => f.allowSelected("pipx"));
  assert.deepEqual(
    records.filter((r) => r[0] === "updateFixture"),
    [["updateFixture", ["python3", "-m", "pipx", "upgrade", "ruyi"]]],
  );
});

// Hit-test decisions only. Synthetic controls never become a test report.
const control = (text: string): Point => ({ text, x: 25, y: 20, w: 40, h: 19 });
const item = (text: string, description = "") => ({
  ...control(text),
  description,
});
const state = (): NativeState => ({
  marker: "unit",
  bars: [control(installed)],
  notices: [],
  picker: null,
});

test("mouse targets are bound to the current dialog, precise stable version and a unique visible Later action", () => {
  const v = state();
  assert.equal(target("later", v)?.text, installed);
  v.notices = [
    { message: prompt, buttons: ["Update now", "Later"].map(control) },
  ];
  assert.equal(target("prompt", v)?.text, "Later");
  assert.throws(() => target("success", v));
  v.notices.push(v.notices[0]);
  assert.throws(() => target("prompt", v));
  v.notices = [
    { message: success, buttons: ["Reload Window", "Later"].map(control) },
  ];
  assert.equal(target("success", v)?.text, "Later");
  v.notices[0].buttons[1].w = 0;
  assert.throws(() => target("success", v));
  v.notices[0].buttons.pop();
  assert.throws(() => target("success", v));
});
test("management cannot select a preview, a wrong install, a duplicate offer or a hidden button", () => {
  const v = state();
  v.picker = {
    placeholder: manage,
    items: [item(offer), item("ruyi (0.55.0)", "/p3-fixture")],
  };
  assert.equal(target("manage", v)?.text, offer);
  assert.throws(() => target("methods", v));
  for (const change of [
    (x: NativeState) => (x.picker!.items[1].description = "/other"),
    (x: NativeState) => x.picker!.items.push(item(offer)),
    (x: NativeState) => (x.picker!.items[0].x = -10),
    (x: NativeState) =>
      (x.picker!.items[0].text = "Update Ruyi to 0.58.0-beta.1"),
    (x: NativeState) => (x.picker!.placeholder = "Other dialog"),
  ]) {
    const copy = structuredClone(v);
    change(copy);
    assert.throws(() => target("manage", copy));
  }
  v.picker = { placeholder: methods, items: [item("pip"), item("pipx")] };
  assert.equal(target("methods", v)?.text, "pipx");
  v.picker.items.shift();
  assert.throws(() => target("methods", v));
  assert.throws(() =>
    verifyUpdateHost({
      id: "S053",
      backend: "fixture",
      status: "passed",
      frames: [],
    }),
  );
});
