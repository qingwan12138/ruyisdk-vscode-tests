import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { z } from "zod";
import { compileSource, filename, header } from "./guard";
import { compiledHash } from "./integrity";
import { profile } from "./comparison";
import { scenarioId } from "./judge";
import { hash } from "../target";
import { save } from "../planner/run";
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.string().regex(/^[0-9a-f]{40}$/);
export const spec = z.strictObject({
  base: revision,
  commit: revision,
  source: digest,
  business: digest,
  assertions: digest,
  index: profile,
  lane: z.enum(["original", "drill"]),
  reason: z.enum(["first", "repair", "repeat", "retry"]),
  round: z.int().min(0).max(3),
});
export type Spec = z.infer<typeof spec>;
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", timeout: 10000 }).trim();
function main() {
  const input = spec.parse(JSON.parse(process.env.P3_SPEC!));
  const branch = process.env.GITHUB_REF_NAME!;
  assert.equal(
    process.env.GITHUB_REPOSITORY,
    "qingwan12138/ruyisdk-vscode-tests",
  );
  assert.match(branch, /^codex\/p3-s042-[0-9a-f]{12}$/);
  assert.equal(process.env.GITHUB_SHA, input.commit);
  assert.equal(git("rev-parse", "HEAD"), input.commit);
  assert.equal(git("merge-base", input.base, input.commit), input.base);
  assert.equal(
    git("diff", "--no-renames", "--name-only", input.base, input.commit),
    filename,
  );
  assert.match(git("ls-tree", "HEAD", "--", filename), /^100644 blob /);
  const code = fs.readFileSync(filename, "utf8").replace(/\r\n/g, "\n");
  assert.ok(code.startsWith(header));
  const audit = compileSource(code.slice(header.length));
  assert.equal(input.source, audit.codeHash);
  assert.equal(input.business, audit.businessHash);
  assert.equal(input.assertions, audit.assertionHash);
  const trusted = compileSource(
    JSON.parse(fs.readFileSync("docs/p3-6/author/original.json", "utf8"))
      .typescript,
  );
  assert.equal(trusted.businessHash, input.business);
  assert.equal(trusted.assertionHash, input.assertions);
  if (input.lane === "original" && input.round === 0)
    assert.equal(trusted.codeHash, audit.codeHash);
  if (process.argv[2] === "validate") return;
  assert.equal(process.argv[2], "run");
  fs.mkdirSync("reports", { recursive: true });
  const js = hash("dist/generated/s042.js");
  assert.equal(
    js,
    compiledHash(code.slice(header.length)),
    "编译结果未通过独立复核",
  );
  save("reports/patch.json", {
    ...input,
    branch,
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    js,
    assertionCount: audit.assertions.length,
  });
  fs.copyFileSync(filename, "reports/candidate.ts");
  fs.writeFileSync(
    "reports/candidate.patch",
    git(
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      input.base,
      input.commit,
      "--",
      filename,
    ) + "\n",
  );
  const allow = [
    "PATH",
    "HOME",
    "TMPDIR",
    "DISPLAY",
    "GITHUB_RUN_ID",
    "GITHUB_SHA",
    "GITHUB_ACTIONS",
    "ImageOS",
    "LANG",
    "CI",
  ];
  const clean = Object.fromEntries(
    allow.flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])),
  );
  const r = spawnSync(
    "xvfb-run",
    [
      "-a",
      "-s",
      "-screen 0 1600x1000x24",
      process.execPath,
      "dist/cli.js",
      "ui",
      "--backend",
      "real",
      "--case",
      scenarioId,
      "--version",
      "0.1.9-beta.1",
      "--ruyi-version",
      "0.55.0",
    ],
    {
      env: {
        ...clean,
        P3_AUTHORED: "1",
        P3_INDEX: input.index,
        P1_RELEASE_CACHE: "1",
        P3_JS_HASH: js,
        P3_SOURCE: input.source,
        P3_BUSINESS: input.business,
      },
      stdio: "inherit",
      timeout: 780000,
    },
  );
  process.exitCode = r.status ?? 2;
}
if (require.main === module) main();
