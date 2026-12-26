import assert from "node:assert/strict";
import test from "node:test";
import {
  destinationLabels,
  readable,
  verifyReadablePaths,
  type Paint,
  type PathProof,
} from "./extract-judge";

const base =
  "/tmp/p0-12ABcd/含空格的长路径 真实解压目标 工作区 abcdefghijklmnopqrstuvwxyz/p3-current";
const name = "ruyisdk-demo-0.20231114.0";
const paths = [
  "Extracted path: " + base,
  "Extracted path: " + base + "/" + name,
];
const paint = (text: string): Paint => ({
  text,
  box: [25, 50, 420, 22],
  glyphs: [...text.replace(/\s/gu, "")].length,
  clipped: 0,
  covered: 0,
  hidden: 0,
  overflow: false,
});
const fresh = (): PathProof => ({
  geometry: [1440, 900, 600, 145, 1],
  labels: destinationLabels.map(paint),
  details: paths.map(paint),
  name: paint(name),
  actions: [],
});
const hover = () => {
  const v = fresh();
  for (const [index, cell] of v.details.entries()) {
    cell.overflow = true;
    cell.clipped = 20;
    v.actions.push({
      method: "hover",
      index,
      selected: true,
      text: paint(paths[index]),
      suffix: "path-" + (index ? "nested" : "current") + "-hover",
    });
  }
  return v;
};
const verify = (
  v: PathProof,
  screens = ["picker", ...v.actions.map((x) => x.suffix)],
) =>
  verifyReadablePaths(
    v,
    base,
    name,
    "current",
    screens.map((s) => ({ file: "current-" + s + ".png" })),
  );

test("S048 full inline paths or distinct visible hover panels for both clipped rows", () => {
  verify(fresh());
  verify(hover());
  const v = hover();
  v.actions[0].text = undefined;
  v.actions.push({
    method: "keyboard",
    index: 0,
    selected: true,
    text: paint(paths[0]),
    suffix: "path-current-keyboard",
  });
  verify(v);
  assert.equal(v.details[0].clipped, 20);
});
test("S048 DOM text alone, partial ranges, hidden text and occlusion never establish readability", () => {
  for (const patch of [
    { overflow: true },
    { clipped: 1 },
    { hidden: 1 },
    { covered: 1 },
    { glyphs: 0 },
    { text: paths[0].slice(0, -8) + "..." },
    { box: [0, 0, 0, 18] },
  ]) {
    assert.equal(readable({ ...paint(paths[0]), ...patch }, paths[0]), false);
    const v = fresh();
    Object.assign(v.details[0], patch);
    assert.throws(() => verify(v), assert.AssertionError);
    const p = hover();
    Object.assign(p.actions[0].text!, patch);
    assert.throws(() => verify(p), assert.AssertionError);
  }
});
test("S048 stale, wrong-target, hidden, ambiguous prompts and missing screenshots cannot pass", () => {
  for (const change of [
    (v: PathProof) => (v.actions[0].selected = false),
    (v: PathProof) => (v.actions[0].text = paint(paths[1])),
    (v: PathProof) => (v.actions[0].text = undefined),
    (v: PathProof) => (v.actions[0].index = 1),
    (v: PathProof) => v.actions[1].text!.covered++,
    (v: PathProof) => (v.details[1].text = paths[0]),
    (v: PathProof) => v.labels[2].hidden++,
    (v: PathProof) => v.name.clipped++,
    (v: PathProof) => (v.geometry[3] = 0),
  ]) {
    const v = hover();
    change(v);
    assert.throws(() => verify(v), assert.AssertionError);
  }
  for (const list of [
    ["picker"],
    ["path-current-hover", "path-nested-hover"],
    ["picker", "path-current-hover", "path-current-hover", "path-nested-hover"],
  ])
    assert.throws(() => verify(hover(), list), assert.AssertionError);
});
