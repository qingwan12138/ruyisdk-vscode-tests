import assert from "node:assert/strict";
import test from "node:test";
import {
  menuFaults,
  routeFaults,
  windowFaults,
  recoveryFaults,
  invalidEvents,
} from "./content-judge";

test("S010 needs a newly visible menu before every invalid selection and no writes", () => {
  const rows = invalidEvents.map(([name]) => ({
    name,
    opened: true,
    visible: false,
    writes: 0,
    transfers: 0,
  }));
  assert.deepEqual(menuFaults(rows), []);
  for (const edit of [
    { opened: false },
    { visible: true },
    { writes: 1 },
    { transfers: 1 },
  ]) {
    const changed = rows.map((r, i) => (i === 0 ? { ...r, ...edit } : r));
    assert.ok(menuFaults(changed).length);
  }
  assert.ok(menuFaults(rows.slice(1)).length);
});
test("S011 sender and helper evidence are evaluated independently", () => {
  const row = {
    before: true,
    after: true,
    copied: ["document A"],
    helpers: [],
  };
  assert.deepEqual(windowFaults(row), []);
  assert.equal(
    windowFaults({ ...row, copied: ["different"], helpers: ["unexpected"] })
      .length,
    2,
  );
  assert.ok(windowFaults({ ...row, before: false }).length);
  assert.ok(windowFaults({ ...row, copied: [] }).length);
});
test("S012 does not credit a missing or doubled transfer, or a transfer from the wrong action", () => {
  const rows = [
    { step: "normal", helpers: ["fixture:document"], copied: [] },
    { step: "missing", helpers: [], copied: [] },
    { step: "not-text", helpers: [], copied: [] },
    { step: "unknown", helpers: [], copied: [] },
    { step: "copy", helpers: [], copied: ["document A"] },
  ];
  assert.deepEqual(routeFaults(rows), []);
  assert.ok(routeFaults(rows.slice(1)).length);
  assert.ok(routeFaults(rows.map((r) => ({ ...r, helpers: [] }))).length);
  assert.ok(
    routeFaults(
      rows.map((r) =>
        r.step === "copy" ? { ...r, helpers: ["fixture:document"] } : r,
      ),
    ).length,
  );
  assert.ok(
    routeFaults(
      rows.map((r) => ({ ...r, helpers: [...r.helpers, ...r.helpers] })),
    ).length,
  );
});
test("S018 requires failed write, exact localized notice and a distinct successful retry", () => {
  const e = {
    locale: "zh-cn",
    entry: "news",
    saved: "original",
    restored: "second",
    errors: ["复制文本失败：EACCES fixture clipboard"],
    writes: ["first", "second"],
    firstErrors: 1,
    menus: [true, true],
  };
  assert.deepEqual(recoveryFaults(e), []);
  for (const edit of [
    { saved: "first" },
    { restored: "original" },
    { writes: ["first", "first"] },
    { firstErrors: 0 },
    { errors: [] },
    { menus: [true, false] },
    { locale: "en" },
    { errors: e.errors.concat(e.errors) },
  ]) {
    assert.ok(recoveryFaults({ ...e, ...edit }).length);
  }
});
