import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selection, variants, schema, validateUI, details } from "./catalog";
import { cliVersion } from "./catalog";
test("independent user-level followups never replace controlled observations", () => {
  assert.deepEqual(
    selection("S053,S053-real,S077-link,S078-swap").map((s) => s.name),
    ["controls", "S053-real", "S077-link", "S078-swap"],
  );
  const cfg = {
    version: "0.1.9-beta.1",
    backend: "real",
    case: "P3-FRONT-S053",
    "ruyi-version": "0.54.0",
  };
  assert.equal(
    validateUI("ui", cfg, "S053-real", false)?.task.layer,
    "ui-real",
  );
  assert.throws(() => validateUI("ui", cfg, "S053", false));
  assert.throws(() =>
    validateUI("ui", { ...cfg, "ruyi-version": "0.55.0" }, "S053-real", false),
  );
  assert.equal(details("S053").layer, "source-controlled");
  assert.equal(details("S053").digest, details("S053-real").digest);
});
test("supplements keep the frozen denominator, backend and release pairs", () => {
  for (const k of ["X001", "S023-sh-preview", "S023-bash-preview"]) {
    assert.ok(!variants.includes(k));
    const task = details(k);
    const expected = k === "X001" ? "0.55.0" : "0.56.0-beta.20261217";
    assert.equal(cliVersion(k), expected);
    assert.equal(task.shell, k === "S023-sh-preview" ? "sh" : "bash");
    const o = {
      case: "P3-FRONT-" + task.id,
      version: "0.1.9-beta.1",
      backend: "real",
      "ruyi-version": expected,
    };
    assert.equal(validateUI("ui", o, k, false)?.task, task);
    assert.throws(() =>
      validateUI(
        "ui",
        {
          ...o,
          "ruyi-version":
            expected === "0.55.0" ? "0.56.0-beta.20261217" : "0.55.0",
        },
        k,
        false,
      ),
    );
    assert.throws(() =>
      validateUI("ui", { ...o, backend: "fixture" }, k, false),
    );
  }
  assert.throws(() => selection("S023-sh-preview,S023-sh-preview"));
  assert.throws(() => selection("S037-preview"));
});

test("the 25 frozen gaps resolve to explicit independent attempts", () => {
  const a = JSON.parse(readFileSync("docs/p3-6/acceptance.json", "utf8"));
  assert.deepEqual(Object.keys(schema).sort(), a.scenarioIdsByObservation.gap);
  assert.equal(variants.length, 31);
  assert.equal(variants.filter((v) => details(v).risk === "高").length, 18);
  assert.deepEqual(
    selection("S019-mac,S023-sh,S053").map((s) => s.runner),
    ["macos-15", "ubuntu-24.04", "ubuntu-24.04"],
  );
  assert.deepEqual(
    selection("S001,S007-base-en").map((s) => s.keys),
    ["S001", "S007-base-en"],
  );
  assert.deepEqual(
    selection("S010,S018,S024").map((s) => s.keys),
    ["S010,S018,S024"],
  );
  for (const k of variants) {
    const d = details(k);
    assert.ok(d.steps.length > 1 && d.checks.length > 7 && d.title.length >= 4);
    if (d.layer === "ui-real") {
      const request = {
        case: "P3-FRONT-" + d.id,
        version: d.version,
        backend: "real",
        "ruyi-version": "0.55.0",
      };
      assert.equal(validateUI("ui", request, k, false)?.id, request.case);
      for (const diff of [
        { version: "latest" },
        { backend: "fixture" },
        { case: "P3-FRONT-S042" },
        { module: "all" },
        { "ruyi-version": "0.56.0" },
        { vsix: "custom" },
      ])
        assert.throws(() =>
          validateUI("ui", { ...request, ...diff }, k, false),
        );
      assert.throws(() => validateUI("ui", request, k, true));
      assert.throws(() => validateUI("host", request, k, false));
    }
  }
});
test("status reproductions only compare the two frozen releases", () => {
  const jobs = selection("S079-active,S079-base-active");
  assert.equal(jobs.length, 2);
  assert.deepEqual(
    jobs.map((j) => details(j.name).version),
    ["0.1.9-beta.1", "0.1.8"],
  );
  assert.throws(() => selection("S079-unknown"));
});
test("unreviewed ids, wildcard selectors and unintended combinations stop the batch", () => {
  for (const key of [
    "",
    "all",
    "S007",
    "S019",
    "S024-base-en",
    "S020,",
    "S053,S053",
    "S016;echo",
    "S001\n",
    "S079,S008,S099",
    "S002",
    "__proto__",
    "S018,$PATH",
  ])
    assert.throws(() => selection(key), key);
  assert.throws(() =>
    validateUI("ui", { backend: "real", case: "P3-FRONT-S011" }, "S011", false),
  );
  assert.equal(
    validateUI("ui", { backend: "real", case: "PKG-271" }, undefined, false),
    undefined,
  );
});
