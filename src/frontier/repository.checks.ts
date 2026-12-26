import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtempSync,
  realpathSync,
  writeFileSync,
  copyFileSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { indexProof } from "./repository-data";

test("X001 index witness rejects empty copies and detects altered bytes", () => {
  const temp = realpathSync(tmpdir());
  const a = mkdtempSync(join(temp, "x001-a-")),
    b = mkdtempSync(join(temp, "x001-b-"));
  const x = join(a, "catalog"),
    y = join(b, "catalog");
  try {
    assert.throws(() => indexProof(a));
    writeFileSync(x, "first", { flag: "wx" });
    copyFileSync(x, y);
    assert.deepEqual(indexProof(a), indexProof(b));
    writeFileSync(y, "other");
    assert.notEqual(indexProof(a).sha256, indexProof(b).sha256);
  } finally {
    for (const f of [x, y])
      try {
        unlinkSync(f);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
    rmdirSync(a);
    rmdirSync(b);
  }
});
import {
  catalogProof,
  checkPanel,
  checkSwitch,
  checkConfig,
  checkRestart,
  checkPicker,
} from "./repository-judge";

const original = {
  id: "ruyisdk",
  active: true,
  priority: 0,
  local_path: null,
  is_system: false,
};
const copy = {
  id: "xlocal",
  active: false,
  priority: 11,
  local_path: "/tmp/xlocal",
  is_system: false,
};
const pair = [original, copy];
test("X001 checks exclusive source, path, priority and selected UI state", () => {
  const switched = [
    { ...copy, active: true },
    { ...original, active: false },
  ];
  checkConfig(pair, switched, "xlocal");
  for (const wrong of [
    pair,
    switched.slice(0, 1),
    [...switched, copy],
    [{ ...copy, active: true, local_path: "/tmp/other" }, switched[1]],
    [{ ...copy, active: true, priority: 12 }, switched[1]],
  ])
    assert.throws(() => checkConfig(pair, wrong, "xlocal"));
  const visible = {
    selected:
      "Local (xlocal)\nLocal Path: /tmp/xlocal | Priority: 11 | Disabled",
    choices: ["Set Priority", "Remove", "Enable"],
  };
  checkPicker(visible, copy);
  for (const change of [
    { selected: "Local (ruyisdk)" },
    { selected: visible.selected.replace("Disabled", "Enabled") },
    { choices: ["Enable", "Disable"] },
    { choices: ["Disable"] },
    { choices: ["Enable", "Enable"] },
  ])
    assert.throws(() => checkPicker({ ...visible, ...change }, copy));
});

test("X001 requires fresh plugin queries and exactly one intended UI change before refresh", () => {
  const call = (...args: string[]) => ({ args, exit: 0 });
  const a = call("--porcelain", "repo", "list"),
    b = call("repo", "disable", "ruyisdk"),
    c = call("--porcelain", "list", "--name-contains", "");
  checkSwitch([a, b, c], ["disable", "ruyisdk"]);
  checkSwitch([c, a], null);
  for (const invalid of [
    [a, b],
    [b, c],
    [a, c, b],
    [a, b, b, c],
    [a, b, { ...c, exit: 1 }],
    [a, b, call("repo", "enable", "xlocal"), c],
    [a, b, call("--porcelain", "list", "--name-contains", "old")],
  ])
    assert.throws(() => checkSwitch(invalid, ["disable", "ruyisdk"]));
  assert.throws(() => checkSwitch([a, b, c], null));
});

test("X001 rejects stale rows, changed package versions and a restart that loses configuration", () => {
  const pkg = {
    ty: "pkglistoutput-v1",
    category: "source",
    name: "sample",
    vers: [{ semver: "1.2.0" }],
  };
  const initial = catalogProof([pkg]);
  const before = {
    catalog: initial,
    ui: { rows: ["source"], levels: [1], busy: false, message: "" },
  };
  const empty = {
    catalog: catalogProof([]),
    ui: { ...before.ui, rows: [], levels: [] },
  };
  checkPanel(before, before, true);
  checkPanel(before, empty, false);
  assert.throws(() => checkPanel(before, { ...empty, ui: before.ui }, false));
  assert.throws(() => checkPanel(before, { ...before, ui: empty.ui }, true));
  assert.throws(() =>
    checkPanel(
      before,
      {
        ...before,
        catalog: catalogProof([{ ...pkg, vers: [{ semver: "1.3.0" }] }]),
      },
      true,
    ),
  );
  const state = { session: "a".repeat(64), config: "b".repeat(64) };
  const reboot = { ...state, session: "c".repeat(64) };
  checkRestart(state, reboot);
  assert.throws(() => checkRestart(state, state));
  assert.throws(() =>
    checkRestart(state, { ...reboot, config: "d".repeat(64) }),
  );
});
