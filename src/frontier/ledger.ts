import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { readJson, sha } from "../planner/input";
import { verifyVision, visionSummary } from "../vision/archive";
import { type Receipt, collectAll, parseFrontRun, reduceRows } from "./collect";
import { details, selection, cliVersion } from "./catalog";
import { labProof, type LabKind } from "./lab-proof";
import { eventProof, verifyEvent } from "./event-proof";
import { priorRows, verifyPrior } from "./prior";
import { programs } from "./author";
import { experience } from "./experience";
import { repairs } from "./repair";

export const root = "docs/p3-6/frontier";
export const target = "reports/p3-frontier";
export const runs = [
  "51947571104",
  "51948421480",
  "51949872083",
  "51951063711",
  "51952108519",
  "51952853566",
  "51954098067",
  "51954968221",
  "51955931689",
  "51956757978",
  "51957809641",
  "51959987231",
  "51960063102",
  "51961784789",
  "51962891077",
  "51963969197",
];
export const labs: Record<string, LabKind> = {
  "51948419157": "S018",
  "51949103759": "S018",
  "51949077780": "S023",
  "51949875754": "S023",
  "51952113620": "X002",
  "51955017571": "X003",
  "51955939700": "X003",
  "51956773227": "X003",
  "51959970446": "S053",
  "51961448568": "S053",
};
export const signature = (v: unknown) => sha(JSON.stringify(v));
const hash = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const contractFiles = [
  "programs",
  "repair-1",
  "repair-2",
  "repair-3",
  "experience",
  "scope",
  "prior-scope",
  "diagnostics/evidence",
  "images",
  "timeout",
  "dedup",
  "../reach/verified",
  "../reach/issues/verified",
];
function materials(offline = false) {
  const illustrations = readJson(join(root, "images.json")) as Record<
    string,
    { run: string; file: string; sha256: string }
  >;
  const imageKeys: string[] = [];
  const inputs = contractFiles.map((n) => [
    n,
    signature(readJson(join(root, n + ".json"))),
  ]);
  for (const folder of [
    "edge",
    "duration",
    "article",
    "update",
    "diagnostics",
    "s079",
    "venv",
  ]) {
    const d = join(root, folder);
    for (const file of readdirSync(d)
      .filter((n) => n.endsWith(".png"))
      .sort()) {
      const image = folder + "/" + file;
      const ref = illustrations[image];
      assert.ok(
        ref && [...runs, ...Object.keys(labs)].includes(ref.run),
        image,
      );
      assert.match(
        ref.file,
        /^(?:p3-front-[A-Za-z0-9-]+\/p1-ui-[A-Za-z0-9_-]+|p3-lab-S053\/update-host)\/[A-Za-z0-9_.-]+\.png$/,
      );
      const actual = hash(join(d, file));
      assert.equal(actual, ref.sha256, image);
      if (offline)
        assert.equal(
          hash(join("reports", "p3-actions", ref.run, ref.file)),
          actual,
          image,
        );
      imageKeys.push(image);
      inputs.push([image, actual]);
    }
  }
  assert.deepEqual(Object.keys(illustrations).sort(), imageKeys.sort());
  return inputs;
}
export async function assemble() {
  const { receipt, invalid } = await collectAll(runs, true);
  assert.deepEqual(invalid, []);
  const lab = [];
  for (const [id, kind] of Object.entries(labs))
    lab.push(await labProof(id, kind, true));
  return JSON.parse(
    JSON.stringify({
      schema: 1 as const,
      prior: priorRows(),
      rawReport: (readJson("docs/p3-6/acceptance.json") as any).rawReportSha256,
      context: receipt.context,
      rows: receipt.rows,
      lab,
      event: eventProof(),
      visual: verifyVision().archiveSha256,
      materials: materials(true),
    }),
  ) as {
    schema: 1;
    prior: ReturnType<typeof priorRows>;
    rawReport: string;
    context: typeof receipt.context;
    rows: Receipt[];
    lab: typeof lab;
    event: ReturnType<typeof eventProof>;
    visual: string;
    materials: string[][];
  };
}
export type Ledger = Awaited<ReturnType<typeof assemble>>;
const pin = "a153f4d91283e1ad13756532c0b0659a79bbca27e6abe25fe2abc3c795a52773";
export function auditLedger(s: Ledger) {
  assert.equal(s.schema, 1);
  verifyPrior(s.prior);
  assert.equal(
    s.rawReport,
    (readJson("docs/p3-6/acceptance.json") as any).rawReportSha256,
  );
  assert.deepEqual(
    s.context.map((g) => g.run),
    runs,
  );
  assert.ok(s.rows.every((r) => runs.includes(r.run)));
  const digest = /^[a-f0-9]{64}$/;
  for (const ctx of s.context) {
    const keys = parseFrontRun(ctx);
    assert.equal(ctx.branch, "codex/beta1-issues");
    const rows = s.rows.filter((r) => r.run === ctx.run);
    assert.deepEqual(rows.map((r) => r.key).sort(), keys.split(",").sort());
    const groups = selection(keys);
    for (const r of rows) {
      const d = details(r.key);
      const g = groups.find((i) => i.keys.split(",").includes(r.key))!;
      assert.deepEqual(
        [r.id, r.name, r.artifact, r.layer, r.commit],
        [d.id, g.name, "p3-front-" + g.name, d.layer, ctx.commit],
      );
      assert.equal(r.complete, ["passed", "failed"].includes(r.status));
      if (!r.complete) continue;
      assert.match(r.raw, digest);
      const p = r.proof;
      if (d.layer === "ui-real") {
        assert.deepEqual(
          [p.version, p.cli, p.platform],
          [d.version, cliVersion(d.key), d.platform],
        );
        for (const name of [
          "raw",
          "report",
          "screenshot",
          "trace",
          "extension",
          "cliHash",
        ])
          assert.match(p[name], digest);
        if (d.recordVideo) assert.match(p.video, digest);
        assert.ok(p.listCalls > 0 && p.images > 0);
      } else {
        assert.match(p.observation, digest);
        assert.match(p.blobs, digest);
      }
    }
  }
  const summary = reduceRows(s.rows);
  assert.ok(summary.length === 25 && summary.every((i) => i.all));
  assert.deepEqual(
    s.lab.map((x) => [x.run, x.kind]),
    Object.entries(labs),
  );
  for (const x of s.lab) {
    assert.ok(x.files > 0 && x.rows.length > 0);
    assert.match(x.sha256, digest);
    assert.equal(
      x.conclusion,
      x.rows.every((r) => r.status === "passed") ? "success" : "failure",
    );
  }
  const event = verifyEvent(s.event, s.rows);
  const vision = visionSummary();
  assert.equal(s.visual, vision.archiveSha256);
  assert.deepEqual(s.materials, materials());
  const memory = experience(),
    authored = programs();
  repairs();

  return { summary, event, vision, memory, authored };
}
export function verifyLedger(s: Ledger) {
  const report = auditLedger(s);
  assert.equal(signature(s), pin, "原批次、首轮结果或归档内容发生变化");
  return report;
}
export function portable() {
  const data = readJson(join(root, "ledger.json")) as Ledger;
  return { data, ...verifyLedger(data) };
}
