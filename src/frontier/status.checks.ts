import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  statusFaults,
  statusRoot,
  type Point,
  type Stages,
} from "./status-judge";

const root = "/tmp/p0-1AaB8c",
  inactive = "No Active Venv";
const fixture = {
  workspace: root + "/workspace",
  binary: root + "/bin/ruyi",
  calls: root + "/trace/calls.jsonl",
  selected: [{ id: "P3-FRONT-S079" }],
  frontier: { key: "S079-active" },
  mode: "ui",
  backend: "real",
  version: "0.1.9-beta.1",
  ruyiVersion: "0.55.0",
  compiler: "gnu-plct-rv64ilp32-elf",
};
test("S079 active control binds its actual version and never accepts an unrelated workspace or recipe", () => {
  const base = {
    ...fixture,
    version: "0.1.8",
    frontier: { key: "S079-base-active" },
  };
  for (const cfg of [fixture, base]) {
    assert.equal(statusRoot(cfg, root, root + "/home"), root);
    for (const bad of [
      { frontier: { key: "S079" } },
      { workspace: "/tmp/other" },
      { backend: "fixture" },
      { binary: "/usr/bin/ruyi" },
      { compiler: "../../bin" },
    ])
      assert.throws(
        () => statusRoot({ ...cfg, ...bad }, root, root + "/home"),
        Blocked,
      );
  }
  assert.throws(
    () =>
      statusRoot({ ...base, frontier: fixture.frontier }, root, root + "/home"),
    Blocked,
  );
});
function point(
  at: number,
  active: string,
  moved: boolean,
  stale = false,
): Point {
  return {
    at,
    active,
    rows: (!moved || stale ? ["target", "sibling"] : ["sibling"]).map(
      (name) => ({ name, path: name }),
    ),
    bar: {
      text: active,
      aria:
        active === inactive
          ? "No Ruyi virtual environment is currently active"
          : "Active Ruyi Venv: " + active,
      check: active !== inactive,
      slash: active === inactive,
      hover: false,
      hit: true,
    },
    targetExists: !moved,
    sibling: "unchanged",
    archived: moved ? "initial" : null,
  };
}
const ok: Stages = {
  before: point(1, inactive, false),
  activated: point(3, "target", false),
  moved: point(5, "target", true, true),
  refreshAt: 6,
  refreshed: point(8, inactive, true),
  settled: point(14, inactive, true),
  reopened: point(20, inactive, true),
  targetBefore: "initial",
};
test("S079 a restart must not erase the first stale state or changes to neighboring files", () => {
  assert.deepEqual(statusFaults(ok), []);
  assert.ok(
    statusFaults({ ...ok, refreshed: point(8, "target", true) }).length,
  );
  assert.ok(statusFaults({ ...ok, settled: point(14, "target", true) }).length);
  assert.ok(
    statusFaults({ ...ok, reopened: point(20, "target", true) }).length,
  );
  assert.ok(
    statusFaults({ ...ok, refreshed: point(8, inactive, true, true) }).length,
  );
  assert.ok(
    statusFaults({ ...ok, moved: { ...ok.moved, sibling: "changed" } }).length,
  );
  assert.ok(
    statusFaults({ ...ok, settled: { ...ok.settled, archived: null } }).length,
  );
});
test("S079 refuses tooltip-only, occluded, conflicting or premature readings", () => {
  for (const change of [
    { hit: false },
    { hover: true },
    { aria: "" },
    { text: inactive },
    { check: false },
  ])
    assert.throws(
      () =>
        statusFaults({
          ...ok,
          activated: {
            ...ok.activated,
            bar: { ...ok.activated.bar, ...change },
          },
        }),
      Blocked,
    );
  assert.throws(
    () => statusFaults({ ...ok, settled: point(9, inactive, true) }),
    Blocked,
  );
});
