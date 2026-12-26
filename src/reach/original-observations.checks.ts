import assert from "node:assert/strict";
import { test } from "node:test";
import { Blocked } from "../results";
import {
  observedTransfer,
  originalPackages,
  originalState,
  originalTarget,
  type OriginalID,
} from "./original-observations";

const bytes = 95720659;
function index(id: OriginalID) {
  return {
    ...originalPackages[id],
    ty: "pkglistoutput-v1",
    vers: [
      {
        semver:
          id === "I312"
            ? "11.0.0-ruyi.20260421"
            : "0.20240731.0+git.67688c7335e7",
        is_installed: false,
        is_downloaded: false,
        remarks: ["latest"],
        download_size_host_bytes: bytes,
        pm: { metadata: { desc: "description" }, binary: [{ host: "x86_64" }] },
      },
    ],
  };
}
test("the original issue cannot fall back to a similarly named, cached, ambiguous or unsupported package", () => {
  for (const id of ["I312", "I313"] as const) {
    const selected = index(id),
      v = selected.vers[0],
      other = { ...selected, name: selected.name + "-alternate" };
    const target = originalTarget(id, [other, selected]);
    assert.deepEqual(target, {
      ...originalPackages[id],
      version: v.semver,
      bytes,
    });
    for (const bad of [
      [other],
      [selected, selected],
      [{ ...selected, vers: [v, v] }],
      ...[
        { is_installed: true },
        { is_downloaded: true },
        { remarks: [] },
        { download_size_host_bytes: null },
        { remarks: ["latest", "no-binary-for-current-host"] },
        { pm: { binary: [{ host: "aarch64" }] } },
        { semver: "11.0.0\ninvalid" },
      ].map((change) => [{ ...selected, vers: [{ ...v, ...change }] }]),
    ])
      assert.throws(() => originalTarget(id, bad), Blocked);
  }
  const pkg = index("I312");
  pkg.vers[0].semver = "11.0.1";
  assert.throws(() => originalTarget("I312", [pkg]), Blocked);
  assert.throws(() => originalTarget("I313", [index("I312")]), Blocked);
});

test("both CLI observations must refer to the selected version, with explicit installation and cache flags", () => {
  const pkg = index("I313"),
    v = pkg.vers[0],
    target = originalTarget("I313", [pkg]);
  const read = (vers: any[]) => originalState([{ ...pkg, vers }], target);
  assert.deepEqual(read([v]), { installed: false, downloaded: false });
  assert.deepEqual(read([{ ...v, is_installed: true }]), {
    installed: true,
    downloaded: false,
  });
  for (const bad of [
    [],
    [v, v],
    [{ ...v, is_installed: null }],
    [{ ...v, is_downloaded: 0 }],
    [{ ...v, semver: "0.2.1" }],
    [v, { ...v, semver: "0.2.1", is_installed: true }],
  ])
    assert.throws(() => read(bad), Blocked);
});

const req = { ty: "downloadrequest-v1", req_id: "a" };
const progress = (n: number, t: number) => ({
  ty: "downloadprogress-v1",
  t,
  req_id: "a",
  done: false,
  error: null,
  progress_bytes: n,
  total_bytes: bytes,
});
const first = progress(966656, 1100000),
  second = progress(1916928, 1200000);
test("a repeated byte count is not another increase and the next sample keeps the latest plateau timestamp", () => {
  const plateau = { ...first, t: 1150000 };
  assert.equal(
    observedTransfer(lines(req, first, plateau), bytes, 1.3),
    undefined,
  );
  assert.deepEqual(
    observedTransfer(lines(req, first, plateau, second), bytes, 1.3)?.records,
    [plateau, second],
  );
});
const lines = (...rows: object[]) =>
  rows.map((r) => JSON.stringify(r) + "\n").join("");
test("active transfer needs two increasing positive samples of one request, including the last complete line only", () => {
  const sample = lines(req, progress(0, 1000000), first, second);
  assert.deepEqual(observedTransfer(sample + '{"partial"', bytes, 1.3), {
    at: 1.3,
    req_id: "a",
    bytes: 1916928,
    total: bytes,
    records: [first, second],
  });
  for (const s of [
    lines(req, first),
    lines(req, first, first),
    sample.trimEnd(),
    sample + lines({ ...req, req_id: "another" }),
    sample + lines({ ...progress(bytes, 1300000), done: true }),
    sample +
      lines({ ...progress(2000000, 1300000), error: "connection reset" }),
    sample + lines(progress(bytes, 1300000)),
  ])
    assert.equal(observedTransfer(s, bytes, 1.3), undefined);
});

test("the original issue cannot use a mismatched request, wrong total, stale bytes or timestamps from the future", () => {
  for (const change of [
    { req_id: "other" },
    { total_bytes: 2 },
    { progress_bytes: -1 },
    { progress_bytes: 1 },
    { progress_bytes: bytes + 1 },
    { progress_bytes: 3.4 },
    { t: 1 },
    { t: 1500000 },
  ])
    assert.throws(
      () =>
        observedTransfer(
          lines(req, first, { ...second, ...change }),
          bytes,
          1.3,
        ),
      Blocked,
    );
});
