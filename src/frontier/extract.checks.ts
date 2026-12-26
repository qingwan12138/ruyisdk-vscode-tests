import assert from "node:assert/strict";
import test from "node:test";
import {
  destinationLabels,
  verifyDestinations,
  manifestDelta,
  verifyExtraction,
  verifyCancellation,
  verifyDenial,
} from "./extract-judge";

const path = "/tmp/p0-ab12CD/含空格 长路径";
const source = "ruyisdk-demo (0.1.0)";
const rows = [
  {
    label: "Extract to current folder",
    description: "",
    text: "Extracted path: " + path,
  },
  {
    label: "Extract to new subfolder",
    description: "ruyisdk-demo-0.1.0",
    text: "Extracted path: " + path + "/ruyisdk-demo-0.1.0",
  },
  { label: "Manually select...", description: "", text: "" },
];
test("S048 rejects ambiguous paths, incomplete version labels and writes outside the selected directory", () => {
  verifyDestinations(rows, path, "ruyisdk-demo-0.1.0");
  for (const diff of [
    { label: destinationLabels[1] },
    { text: path.slice(0, 10) },
    { text: rows[1].text },
  ])
    assert.throws(() =>
      verifyDestinations(
        [{ ...rows[0], ...diff }, ...rows.slice(1)],
        path,
        "ruyisdk-demo-0.1.0",
      ),
    );
  assert.throws(() =>
    verifyDestinations(
      [rows[0], { ...rows[1], description: "" }, rows[2]],
      path,
      "ruyisdk-demo-0.1.0",
    ),
  );
  const files = { "rvv-autovec/test.c": "a".repeat(64) };
  const change = manifestDelta(
    { keep: "aa" },
    { keep: "aa", "ok/rvv-autovec/test.c": files["rvv-autovec/test.c"] },
  );
  const data = {
    path: path + "/ok",
    source,
    notice: "Successfully extracted " + source + " to " + path + "/ok",
    exit: 0,
    change,
    relative: "ok",
    files,
  };
  verifyExtraction(data);
  for (const diff of [
    { notice: source },
    { exit: 2 },
    { relative: "other" },
    { change: { ...change, outside: "123" } },
    { change: { ...change, "ok/rvv-autovec/test.c": "wrong" } },
  ])
    assert.throws(() => verifyExtraction({ ...data, ...diff }));
});
test("S049 cancellation preserves files, existing directories and CLI count", () => {
  verifyCancellation({}, 0, []);
  for (const diff of [
    { file: "wrong" },
    { "dir/": "new" },
    { deleted: null },
  ] as Array<Record<string, string | null>>)
    assert.throws(() => verifyCancellation(diff, 0, []));
  assert.throws(() => verifyCancellation({}, 1, []));
  for (const msg of [
    "Successfully extracted example",
    "Extracting ruyisdk-demo...",
    "RuyiSDK failed to extract the source package",
  ])
    assert.throws(() => verifyCancellation({}, 0, [msg]));
});
test("S050 requires real CLI permission diagnostics and stable final state", () => {
  const line =
    "PermissionError: [Errno 13] Permission denied: '/tmp/读取 文件'";
  const row = {
    exit: 1,
    notice: "RuyiSDK failed to extract the source package",
    details: "Ruyi failed to unpack the files: " + line,
    stderr: line,
    change: {},
    remaining: [],
  };
  verifyDenial(row);
  for (const diff of [
    { notice: "failed" },
    { details: "permission denied" },
    { stderr: "network error" },
    { exit: 0 },
    { change: { keep: null } },
    { remaining: ["Extracting ruyisdk-demo..."] },
    { remaining: ["Successfully extracted sample"] },
  ])
    assert.throws(() => verifyDenial({ ...row, ...diff }));
});
