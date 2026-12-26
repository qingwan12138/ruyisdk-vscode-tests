import assert from "node:assert/strict";
import ts from "typescript";
import { sha } from "../planner/input";
import { header, checkSource, freeze } from "./guard";

// Reproduce the runner's emitted bytes locally without ever evaluating the candidate.
export function compiledHash(code: string) {
  checkSource(code);
  return sha(
    ts.transpileModule(header + code, {
      compilerOptions: {
        module: ts.ModuleKind.Node16,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        strict: true,
        newLine: ts.NewLineKind.LineFeed,
      },
    }).outputText,
  );
}
export function assertCandidates(
  frozen: string,
  before: string,
  after: string,
  reply: unknown,
) {
  const a = checkSource(frozen);
  const b = freeze(before, after);
  assert.equal(a.businessHash, b.businessHash);
  assert.equal(a.assertionHash, b.assertionHash);
  const r = reply as Record<string, unknown>;
  assert.equal(r.stage, "repair");
  assert.equal(r.provider, "codex-cli");
  assert.equal(r.typescript, after);
  assert.equal(r.sourceHash, b.codeHash);
}
