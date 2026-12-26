import { test } from "node:test";
import assert from "node:assert/strict";
import { cliOptions } from "../planner/codex";
import { tasks } from "./site";
import { checkRequest, decodeAnswers } from "./local";
const sample = {
  id: "v01",
  file: "v01.png",
  sha256: "a".repeat(64),
  width: 680,
  height: 402,
  task: tasks[1],
  reference: "v00",
};
test("visual intake only allows the reviewed lab and keeps ephemeral isolation", () => {
  const opts = cliOptions("schema", "last", ["one.png", "two.png"]);
  assert.deepEqual(
    opts.slice(opts.indexOf("--image"), opts.indexOf("--json")),
    ["--image", "one.png", "--image", "two.png"],
  );
  assert.equal(opts.at(-1), "-");
  assert.ok(opts.includes("read-only") && opts.includes("--no-subagents"));
  const request = checkRequest(sample, 1);
  assert.equal(request.id, "v01");
  for (const bad of [
    { file: "../profile.png" },
    { task: "Copy hidden content" },
    { id: "v02" },
    { width: 800 },
    { reference: "v02" },
    { title: "label leak" },
    { sha256: "0" },
  ])
    assert.throws(() => checkRequest({ ...sample, ...bad }, 1));
});
test("visual answers cannot choose an unrelated image, duplicate or invent a screenshot", () => {
  const raw = {
    id: "v01",
    kind: "target",
    box: [100, 30, 200, 50],
    confidence: 0.92,
    label: "Read",
    context: "Window",
  };
  const read = (x: any) => decodeAnswers({ answers: x }, [sample]);
  assert.equal(read([raw])[0].sha256, sample.sha256);
  for (const x of [
    [],
    [raw, raw],
    [{ ...raw, id: "v02" }],
    [{ ...raw, sha256: "0".repeat(64) }],
    [{ ...raw, box: [900, 1, 110, 30] }],
    [{ ...raw, label: "token" }],
    [{ ...raw, confidence: 2 }],
  ])
    assert.throws(() => read(x));
});
