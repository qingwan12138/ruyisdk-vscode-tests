import assert from "node:assert/strict";
import test from "node:test";
import { Blocked } from "../results";
import {
  checkRoots,
  discoveryFaults,
  removalFaults,
  selectedVersion,
  transferSummary,
  type TreeView,
} from "./venv-judge";

function tree(...paths: string[]): TreeView {
  return {
    at: 1,
    active: "No Active Venv",
    rows: paths.map((path) => ({ path, name: path.split("/").at(-1)! })),
  };
}
test("venv execution is refused outside the isolated real Linux profile", () => {
  const root = "/tmp/p0-Abc123";
  const opts = {
    workspace: root + "/workspace",
    binary: root + "/bin/ruyi",
    calls: root + "/trace/calls.jsonl",
    backend: "real",
    mode: "ui",
    version: "0.1.9-beta.1",
    ruyiVersion: "0.55.0",
    compiler: "gnu-plct-rv64ilp32-elf",
    selected: [{ id: "P3-FRONT-S079" }],
  };
  assert.equal(checkRoots("S079", root, root + "/home", opts), root);
  for (const changes of [
    { backend: "fixture" },
    { compiler: "../../user" },
    { calls: "/tmp/trace" },
    { workspace: root + "/workspace/../workspace" },
    { binary: "/usr/bin/ruyi" },
    { ruyiVersion: "0.54.0" },
    { selected: [...opts.selected, ...opts.selected] },
  ])
    assert.throws(
      () => checkRoots("S079", root, root + "/home", { ...opts, ...changes }),
      Blocked,
    );
  assert.throws(() => checkRoots("S079", root, "/home/user", opts), Blocked);
  assert.throws(
    () => checkRoots("S079", "/tmp/../../p0-Abc123", root + "/home", opts),
    Blocked,
  );
});
test("toolchain evidence requires a unique compatible release with explicit state", () => {
  const row = {
    ty: "pkglistoutput-v1",
    category: "toolchain",
    name: "gnu-plct-rv64ilp32-elf",
    vers: [
      {
        semver: "1.1.0+abc",
        is_installed: false,
        is_downloaded: false,
        remarks: ["latest"],
        download_size_host_bytes: 999,
        pm: { binary: [{ host: "linux/x86_64" }] },
      },
    ],
  };
  const current = selectedVersion([row], row.name);
  assert.equal(current.version, "1.1.0+abc");
  for (const changes of [
    { semver: "../bin" },
    { is_installed: undefined },
    { is_downloaded: undefined },
    { remarks: ["latest", "no-binary-for-current-host"] },
    { remarks: [] },
    { pm: { binary: [{ host: "linux/aarch64" }] } },
  ])
    assert.throws(
      () =>
        selectedVersion(
          [{ ...row, vers: [{ ...row.vers[0], ...changes }] }],
          row.name,
        ),
      Blocked,
    );
  assert.throws(() => selectedVersion([row, row], row.name), Blocked);
});
test("two rising bytes from one interrupted transfer cannot prove the selected download completed", () => {
  const request = {
    ty: "downloadrequest-v1",
    req_id: "one",
    dest_path: "/tmp/target",
  };
  const progress = [2, 9, 14].map((n, i) => ({
    ty: "downloadprogress-v1",
    req_id: "one",
    progress_bytes: n,
    total_bytes: 14,
    error: null,
    done: i === 2,
    t: 1000001 + i,
  }));
  const log = (rows: unknown[]) =>
    [request, ...rows].map((x) => JSON.stringify(x)).join("\n");
  const verify = (rows: unknown[]) => transferSummary(log(rows), 14, 1, 2);
  assert.deepEqual(verify(progress).bytes, [2, 9, 14]);
  for (const wrong of [
    [progress[2]],
    progress.slice(0, 2),
    [progress[0], { ...progress[1], req_id: "another" }, progress[2]],
    [progress[1], progress[0], progress[2]],
    [...progress.slice(0, 2), { ...progress[2], t: 2900000 }],
  ])
    assert.throws(() => verify(wrong), Blocked);
  assert.throws(() => transferSummary(log(progress), 20, 1, 2), Blocked);
});
test("depth, link-policy and second-root tests keep each immediate, refreshed and reloaded result", () => {
  const first = tree("one"),
    second = tree("one", "sub/two"),
    all = tree("one", "sub/two", "sub/sub/three");
  const checks = [
    { warning: false, view: first },
    { warning: false, view: second },
    { warning: true, view: second },
  ];
  const expectations = ["one", "sub/two"];
  assert.deepEqual(discoveryFaults("S075", checks, second, second), []);
  assert.ok(
    discoveryFaults("S075", checks, second, all).some((x) =>
      x.includes("重载"),
    ),
  );
  assert.ok(
    discoveryFaults(
      "S075",
      checks.map((r) => ({ ...r, warning: false })),
      second,
      second,
    ).length,
  );
  assert.ok(
    discoveryFaults(
      "S075",
      checks,
      tree(...expectations.map((s) => "foo/" + s)),
      second,
    ).length,
  );
  assert.throws(() => discoveryFaults("S075", checks, second), Blocked);
  assert.deepEqual(
    discoveryFaults("S077", [{ warning: true, view: tree() }], tree()),
    [],
  );
  assert.ok(
    discoveryFaults("S077", [{ warning: false, view: tree() }], tree()).length,
  );
  assert.ok(
    discoveryFaults(
      "S077",
      [{ warning: true, view: tree("link/linked") }],
      tree("link/linked"),
    ).length,
  );
  assert.ok(
    discoveryFaults("S078", [{ warning: true, view: tree() }], tree(), tree())
      .length,
  );
});
test("removal requires the sibling, no stale active venv, correct rejection and successful recovery", () => {
  const before = tree("target", "sibling"),
    after = tree("sibling");
  const base = {
    view: after,
    again: after,
    target: false,
    sibling: true,
    errors: [
      "Failed to delete virtual environment: ENOENT, no such file or directory",
    ],
    repeat: false,
  };
  assert.deepEqual(removalFaults("S079", base), []);
  assert.ok(
    removalFaults("S079", { ...base, view: { ...after, active: "target" } })
      .length,
  );
  assert.ok(removalFaults("S079", { ...base, sibling: false }).length);
  assert.ok(removalFaults("S079", { ...base, repeat: true }).length);
  const denied = {
    ...base,
    view: before,
    target: true,
    errors: ["Failed to delete virtual environment: EACCES: permission denied"],
  };
  assert.deepEqual(removalFaults("S081", denied, base.target), []);
  assert.ok(removalFaults("S081", { ...denied, errors: [] }, false).length);
  assert.ok(removalFaults("S081", { ...denied, target: false }, false).length);
  assert.ok(removalFaults("S081", { ...denied, again: before }, true).length);
  assert.throws(() => removalFaults("S081", denied), Blocked);
});
