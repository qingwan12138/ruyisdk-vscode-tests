import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, control } from "./target";
import { select } from "./catalog";
import { category, Blocked } from "./results";
test("targets and historical isolation", () => {
  for (const version of ["latest", "0.1.7", "0.1.8-beta.1"]) {
    validate({ version });
    assert.throws(() => validate({ version }, true));
  }
  validate({ commit: control }, true);
  for (const bad of [
    { commit: "abc" },
    { version: "../abc" },
    { vsix: "a", commit: control },
    { version: "latest", vsix: "a" },
  ])
    assert.throws(() => validate(bad));
});
test("filters and classifications", () => {
  assert.deepEqual(
    select("baseline", {}).map((c) => c.id),
    ["PKG-271", "PKG-272"],
  );
  assert.ok(select("ui", { module: "packages" }).length >= 2);
  assert.equal(select("ui", { case: "PKG-271" }).length, 1);
  assert.throws(() => select("ui", { case: "x" }));
  assert.throws(() => select("ui", { module: "x" }));
  assert.equal(category(new Error("locator")), "script");
  assert.equal(category(new Blocked("precondition")), "blocked");
  assert.equal(category(new Error("TimeoutError")), "environment");
});
