import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import { linkReview, swapReview, verifyOrder, type Point } from "./roots-judge";
function snapshot(at: number, visible: string[], control = false): Point {
  return {
    at,
    active: "No Active Venv",
    rows: visible.map((path) => ({ path, name: path.split("/").at(-1)! })),
    target: {
      real: control ? "/outside/control" : "/second/env",
      inode: control ? "1:10" : "1:11",
      manifest: (control ? "e" : "a").repeat(64),
    },
  };
}
test("workspace order must come from exact and unique Explorer rows", () => {
  assert.deepEqual(
    verifyOrder("EXPLORER\np3-second\nsecond-env\np3-first", true),
    ["p3-second", "p3-first"],
  );
  for (const invalid of [
    "p3-first\np3-second",
    "p3-second folder\np3-first",
    "p3-second\np3-first\np3-first",
    "p3-second",
  ])
    assert.throws(() => verifyOrder(invalid, true), Blocked);
});
test("reversing and restoring roots can explain a failure but cannot erase it", () => {
  const rows = ["second-env"];
  const a = {
    created: { warning: true, view: snapshot(1, []) },
    refreshed: snapshot(2, []),
    reloaded: snapshot(3, []),
    swapped: snapshot(4, rows),
    swappedRefresh: snapshot(5, rows),
    restored: snapshot(6, []),
    restoredRefresh: snapshot(7, []),
  };
  const r = swapReview(a);
  assert.equal(r.visibleOnlyWhenFirst, true);
  assert.equal(r.originalFaults.length, 4);
  assert.equal(r.faults.length, 5);
  for (const key of ["inode", "real", "manifest"] as const) {
    const changed = structuredClone(a);
    changed.swapped.target[key] =
      key === "manifest" ? "9".repeat(64) : key === "inode" ? "2:10" : "/moved";
    const result = swapReview(changed);
    assert.equal(result.visibleOnlyWhenFirst, false);
    assert.ok(result.faults.some((f) => f.includes("标识")));
  }
  assert.equal(
    swapReview({ ...a, restored: snapshot(6, rows) }).visibleOnlyWhenFirst,
    false,
  );
  assert.throws(() => swapReview({ ...a, reloaded: a.refreshed }), Blocked);
  const all = {
    ...a,
    created: { warning: false, view: snapshot(1, rows) },
    refreshed: snapshot(2, rows),
    reloaded: snapshot(3, rows),
    restored: snapshot(6, rows),
    restoredRefresh: snapshot(7, rows),
  };
  assert.deepEqual(swapReview(all).faults, []);
});
test("the pre-existing external environment must be the same one before and after adding a link", () => {
  const rows = ["link/control", "link/linked"];
  const a = {
    direct: { warning: true, view: snapshot(1, [], true) },
    directRefresh: snapshot(2, [], true),
    added: snapshot(3, ["link/control"], true),
    created: { warning: false, view: snapshot(4, rows) },
    refreshed: snapshot(5, rows),
    retained: snapshot(5, rows, true),
  };
  const r = linkReview(a);
  assert.deepEqual(r.directFaults, []);
  assert.equal(r.visibleViaLinkAlone, true);
  assert.equal(r.originalFaults.length, 3);
  assert.equal(r.faults.length, 4);
  assert.equal(
    linkReview({ ...a, added: snapshot(3, ["link/other"], true) })
      .visibleViaLinkAlone,
    false,
  );
  const changed = structuredClone(a);
  changed.retained.target.manifest = "d".repeat(64);
  assert.equal(linkReview(changed).visibleViaLinkAlone, false);
  assert.throws(
    () => linkReview({ ...a, retained: snapshot(4, rows, true) }),
    Blocked,
  );
  assert.throws(
    () =>
      linkReview({
        ...a,
        created: { warning: false, view: snapshot(4, rows, true) },
      }),
    Blocked,
  );
  const hidden = {
    ...a,
    added: snapshot(3, [], true),
    created: { warning: true, view: snapshot(4, []) },
    refreshed: snapshot(5, []),
    retained: snapshot(5, [], true),
  };
  assert.deepEqual(linkReview(hidden).faults, []);
  assert.ok(
    linkReview({ ...hidden, direct: { ...hidden.direct, warning: false } })
      .faults.length,
  );
});
