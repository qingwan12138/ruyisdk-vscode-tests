import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { wizardBatch } from "../accept/evidence";
import { cases, reviewWizard } from "../controls/review";
import { readJson } from "../planner/input";
import { hash } from "../target";
import { root, signature } from "./ledger";

// Add reviewed receipts independently. The original 57+25 ledger stays sealed.
export const wizardRoot = join(root, "wizard");
const pin = "4ea3475a8dcc7f7027d18318b89cfb3b8446a4eb43664357a337680cba7f8156";
const oldKeys = ["S065", "S065-zh", "S067", "S073"];
const history: [string, string[]][] = [
  ["52525754106", oldKeys],
  ["52526634771", ["S065-zh"]],
  ["52527484787", oldKeys],
  ["52529689622", oldKeys],
  ["52531317509", ["S066", "S066-zh", "S068"]],
];

function realSelection() {
  const run = "52526742644";
  const prefix = "results-regression/p1-ui-Vnp6gu/";
  const dir = join("reports", "cloud-" + run, prefix);
  const r = readJson(join(dir, "report.json")) as any;
  assert.deepEqual(
    [
      r.run,
      r.revision,
      r.mode,
      r.backend,
      r.attempt,
      r.trial,
      r.runnerExit,
      r.exitCode,
    ],
    [run, "0f9b4041c99541fd50ede6d310cb64c5d7fc0220", "ui", "real", 1, 1, 0, 0],
  );
  assert.equal(r.installed, "ruyisdk.ruyisdk-vscode-extension@0.1.9-beta.1");
  assert.equal(
    r.sha256,
    "394668711cc02c47f568e20c57f369e5f94e53eea021dbf7c5eda46543300115",
  );
  assert.equal(
    r.ruyi.sha256,
    "27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292",
  );
  assert.equal(r.ruyi.expected, "sha256:" + r.ruyi.sha256);
  assert.match(r.ruyi.actual, /^Ruyi 0\.55\.0\b/);
  assert.ok(!r.ruyi.simulated);
  const [c] = r.cases;
  assert.deepEqual(
    [r.cases.length, c.id, c.status, c.screenshot],
    [1, "VENV-05", "passed", "0.1.9-beta.1-VENV-05.png"],
  );
  const calls = readFileSync(join(dir, "calls.jsonl"), "utf8")
    .trim()
    .split(/\r?\n/)
    .map((s) => JSON.parse(s));
  const queries = calls.filter(
    (row) => row.args.includes("profile-v1") || row.args.includes("toolchain"),
  );
  assert.deepEqual(
    queries.map((q) => q.args),
    [
      ["--porcelain", "entity", "list", "-t", "profile-v1"],
      [
        "--porcelain",
        "list",
        "--category-is",
        "toolchain",
        "--name-contains",
        "",
      ],
    ],
  );
  for (const q of queries) {
    assert.equal(q.exit, 0);
    assert.equal(q.outage, false);
    assert.match(q.parent, /\/vscode-linux-x64-1\.149\.0\/code$/);
    assert.match(q.binary, /^\/tmp\/p0-[\w-]+\/bin\/ruyi$/);
    assert.equal(q.binary, queries[0].binary);
  }
  assert.ok(
    !calls.some(
      (row) => row.args.includes("venv") || row.args.includes("install"),
    ),
  );
  const { multi, tool, latest } = c.actual;
  assert.equal(tool, "gnu-plct");
  assert.equal(multi.length, 2);
  for (const { clicked, picked } of multi) {
    assert.ok(c.actual.rows.includes(clicked));
    assert.deepEqual(picked, [clicked]);
    assert.ok(clicked.startsWith(tool + "v"));
  }
  assert.ok(multi[0].clicked.includes(latest));
  assert.notEqual(
    multi[0].clicked.split("\n")[0],
    multi[1].clicked.split("\n")[0],
  );
  return {
    run,
    prefix,
    commit: r.revision,
    backend: r.backend,
    status: c.status,
    tool,
    multi,
    sha256: r.sha256,
    cli: r.ruyi.version,
    cliSha256: r.ruyi.sha256,
    queries: queries.map(({ args, exit }) => ({ args, exit })),
    files: Object.fromEntries(
      [
        "report.json",
        "calls.jsonl",
        "raw.log",
        "VENV-05.json.result",
        c.screenshot,
      ].map((f) => [f, hash(join(dir, f))]),
    ),
  };
}

export async function assembleWizard(run: string) {
  const earlier = [];
  for (const [id, keys] of history) {
    const b = await wizardBatch(id, true, false, keys);
    assert.equal(b.ctx.branch, "codex/beta1-issues");
    earlier.push({
      run: id,
      commit: b.ctx.commit,
      conclusion: b.ctx.conclusion,
      rows: b.cases.map((t) => ({
        key: t.id,
        status: t.status,
        sha256: t.sha256,
      })),
    });
  }
  const combined = await reviewWizard(run, true, cases);
  const real = realSelection();
  return { schema: 1, earlier, combined, real };
}
type Receipt = Awaited<ReturnType<typeof assembleWizard>>;
export const attached = [
  ["S065", "S065-empty.png"],
  ["S065-zh", "S065-foreign.png"],
  ["S066-zh", "S066-mismatch.png"],
  ["S067", "S067-restore.png"],
  ["S068", "S068-keyboard.png"],
  ["S073", "S073-unhandled.png"],
  ["S073", "S073-details.png"],
] as const;
export function checkWizardReceipt(raw: unknown) {
  const r = raw as Receipt;
  assert.equal(signature(raw), pin, "向导补测与审核时的原始证据摘要不符");
  const { combined, real } = r;
  assert.equal(combined.branch, "codex/beta1-issues");
  assert.equal(combined.conclusion, "success");
  assert.equal(combined.backend, "fixture");
  assert.deepEqual(
    combined.rows.map((t) => t.key),
    [...cases].sort(),
  );
  assert.ok(combined.rows.every((t) => t.status === "passed" && t.proof));
  assert.equal(combined.listener?.status, "pass");
  assert.equal(real.backend, "real");
  assert.equal(real.status, "passed");
  for (const [key, file] of attached) {
    const row = combined.rows.find((t) => t.key === key)!;
    assert.equal(hash(join(wizardRoot, file)), row.files[file], file);
  }
  const picker = combined.rows.find((r) => r.key === "S067")!.proof;
  assert.ok(picker && "video" in picker);
  assert.equal(
    hash(join(wizardRoot, "S067-selection.mp4")),
    picker.video.sha256,
    "选择录屏与 Actions 原件不同",
  );
  return r;
}
export function wizardReceipt() {
  return checkWizardReceipt(readJson(join(wizardRoot, "receipt.json")));
}
export async function verifyWizardOriginals() {
  const r = wizardReceipt();
  const actual = await assembleWizard(r.combined.run);
  assert.equal(signature(actual), signature(r), "缓存原件与向导摘要不一致");
}
