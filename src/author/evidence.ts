import assert from "node:assert/strict";
import fs from "node:fs";
import { join, basename } from "node:path";
import { z } from "zod";
import { readJson } from "../planner/input";
import { hash } from "../target";
import { spec, type Spec } from "./entry";
import { compiledHash } from "./integrity";
import { editorOnly, indexRevisions } from "./comparison";
import { scenarioId, judge, stages } from "./judge";
import { checkSource, header, locators } from "./guard";
import { stable, beta, host } from "../explore/protocol";
import { fromDisk, verifyBundle } from "../explore/bundle";

export const repository = "qingwan12138/ruyisdk-vscode-tests";
export function ensureRun(
  data: any,
  commit: string,
  branch: string,
  id: string,
) {
  assert.equal(data.head_sha, commit);
  assert.equal(data.head_branch, branch);
  assert.equal(String(data.id), id);
  assert.equal(data.head_repository.full_name, repository);
  assert.equal(data.event, "workflow_dispatch");
  assert.equal(data.path, ".github/workflows/p3-replay.yml");
  assert.equal(data.run_attempt, 1);
}
export type Result = {
  status: string;
  eligibleLocator?: boolean;
  transient?: boolean;
};
export function decide(
  e: Result,
  round: number,
  lane: Spec["lane"],
  retried: boolean,
  repeated: boolean,
) {
  if (e.status === "passed")
    return repeated
      ? "stop"
      : lane === "original" && round === 0
        ? "drill"
        : "done";
  if (e.status === "failed" && lane === "original" && !repeated)
    return "repeat";
  if (e.status === "environment" && e.transient && !retried) return "retry";
  if (e.status === "script" && e.eligibleLocator && round < 3 && !repeated)
    return "repair";
  return "stop";
}
const locator = z.strictObject({
  failed: z.enum(locators as [string, ...string[]]),
  visible: z
    .array(
      z.strictObject({
        tag: z.literal("input"),
        type: z.string().regex(/^[\w-]{0,32}$/),
        role: z.string().regex(/^[\w-]{0,40}$/),
        className: z.string().regex(/^[\w -]{0,180}$/),
      }),
    )
    .length(1),
  step: z.literal("fill"),
});
export function inspect(
  root: string,
  s: Spec,
  branch: string,
  run: string,
  conclusion: string,
) {
  const patch = readJson(join(root, "patch.json")) as any;
  const { run: id, attempt, branch: ref, js, assertionCount, ...rest } = patch;
  assert.deepEqual(spec.parse(rest), s);
  assert.equal(id, run);
  assert.equal(attempt, "1");
  assert.equal(ref, branch);
  assert.match(js, /^[a-f0-9]{64}$/);
  const source = fs.readFileSync(join(root, "candidate.ts"), "utf8");
  assert.ok(source.startsWith(header));
  const audit = checkSource(source.slice(header.length));
  assert.equal(js, compiledHash(source.slice(header.length)));
  assert.equal(audit.codeHash, s.source);
  assert.equal(audit.businessHash, s.business);
  assert.equal(audit.assertionHash, s.assertions);
  assert.equal(assertionCount, audit.assertions.length);
  const dirs = fs.readdirSync(root).filter((d) => /^p1-ui-[\w-]+$/.test(d));
  assert.equal(dirs.length, 1);
  const dir = join(root, dirs[0]);
  const hashes = Object.fromEntries(
    fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => [f.name, hash(join(dir, f.name))]),
  );
  assert.ok(hashes["raw.log"] && hashes["report.json"]);
  const r = readJson(join(dir, "report.json")) as any;
  assert.equal(r.generated, s.source);
  assert.equal(r.run, run);
  assert.equal(r.revision, s.commit);
  assert.equal(r.backend, "real");
  assert.equal(r.requested["ruyi-version"], stable);
  assert.equal(r.requested.version, beta);
  assert.equal(r.cases?.length, 1);
  const c = r.cases[0],
    a = c.actual ?? {};
  assert.equal(c.id, scenarioId);
  const status =
    c.status === "not-run" ? (r.failureKind ?? "not-run") : c.status;
  let editor = false;
  const error = String(c.error ?? r.error ?? "").slice(0, 320);
  if (status === "passed" || status === "failed" || a.locatorFailure) {
    assert.equal(r.packageIndex.mode, s.index);
    assert.match(r.packageIndex.revision, /^[a-f0-9]{40}$/);
    assert.equal(a.indexRevision, r.packageIndex.revision);
    if (s.index !== "live")
      assert.equal(a.indexRevision, indexRevisions[s.index]);
    assert.equal(r.platform, "linux");
    assert.equal(r.arch, "x64");
    assert.equal(r.vscode, host);
    assert.equal(r.installed, "ruyisdk.ruyisdk-vscode-extension@" + beta);
    assert.equal("sha256:" + r.sha256, verifyBundle(fromDisk()).release.vsix);
    assert.equal(r.ruyi.version, stable);
    assert.equal("sha256:" + r.ruyi.sha256, r.ruyi.expected);
    assert.equal(
      r.ruyi.sha256,
      "27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292",
    );
    assert.equal(
      r.exitCode,
      status === "passed" ? 0 : status === "failed" ? 1 : 2,
    );
    assert.equal(r.runnerExit, status === "passed" ? 0 : 1);
    assert.equal(conclusion, status === "passed" ? "success" : "failure");
    assert.ok(!r.cleanupError);
    assert.deepEqual(a.hashes, {
      source: s.source,
      logic: s.business,
      assertions: s.assertions,
      compiled: js,
    });
    assert.deepEqual(readJson(join(dir, "observations.json")), a);
    const calls = fs
      .readFileSync(join(dir, "calls.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.ok(
      calls.some(
        (row) =>
          row.args[0] === "--porcelain" &&
          row.args[1] === "list" &&
          row.exit === 0 &&
          row.parent.endsWith("/code") &&
          row.binary,
      ),
    );
    for (const name of [
      c.screenshot,
      ...(status === "passed" || status === "failed" ? stages : ["start"]).map(
        (stage) => stage + ".png",
      ),
    ]) {
      assert.equal(basename(name), name);
      const png = fs.readFileSync(join(dir, name));
      assert.ok(
        png.length > 1000 &&
          png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
      );
    }
    if (["passed", "failed"].includes(status)) {
      assert.equal(a.assertions.length, assertionCount);
      const index = readJson(join(dir, "real-index.json")) as {
        name: string;
        category: string;
      }[];
      const all = readJson(join(dir, "cli-index.json")) as typeof index;
      assert.deepEqual(
        index,
        all.filter((row) => row.category !== "source"),
      );
      editor =
        status === "failed" &&
        error.includes("start 缺少真实分类") &&
        editorOnly(index, a.observed, [
          ...new Set(index.map((row) => row.category)),
        ]);
      if (status === "passed") {
        judge(index, a.observed);
        assert.ok(a.judged && a.assertions.every((x: any) => x.matches));
      } else
        assert.throws(() => judge(index, a.observed), assert.AssertionError);
    }
  }
  const failure =
    status === "script" && error.includes("P3_LOCATOR_MISS")
      ? locator.parse(a.locatorFailure)
      : undefined;
  if (failure) assert.ok(audit.locators.includes(failure.failed));
  return {
    run,
    commit: s.commit,
    source: s.source,
    index: s.index,
    revision: r.packageIndex?.revision as string | undefined,
    passed: Number(
      a.assertions?.filter((x: any) => x.matches === true).length ?? 0,
    ),
    editor,
    assertions: s.assertions,
    lane: s.lane,
    round: s.round,
    reason: s.reason,
    status,
    error,
    hashes,
    folder: dirs[0],
    assertionCount,
    performed: a.assertions?.length ?? 0,
    eligibleLocator: !!failure,
    locator: failure,
    transient:
      status === "environment" &&
      /ECONNRESET|ETIMEDOUT|curl: \(28\)|HTTP 50[234]/i.test(error),
    extension: r.sha256,
    ruyi: r.ruyi?.sha256,
    summary: {
      reference: a.reference,
      observed: a.observed,
      messages: a.messages,
    },
  };
}
