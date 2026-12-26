import test from "node:test";
import assert from "node:assert/strict";
import { activationResult } from "./shell-cli";
const venv = "/tmp/p3-shell-cli-test/构建 环境";
const script = venv + "/bin/ruyi-activate";
const gcc = venv + "/bin/riscv64-plct-elf-gcc";
const target = "riscv64-plct-elf";
test("the explicit POSIX comparison must not accept a renamed regular activation script", () => {
  const lines = [venv, gcc, target].join("\n");
  assert.equal(
    activationResult(lines, "", 0, script + ".sh", gcc, "").status,
    "failed",
  );
  assert.equal(
    activationResult(lines, "", 0, script + ".sh", gcc, "", "ruyi-activate.sh")
      .status,
    "passed",
  );
  assert.equal(
    activationResult(lines, "", 0, script, gcc, "", "ruyi-activate.sh").status,
    "failed",
  );
});
const observed = (
  active: string,
  resolved: string,
  machine: string,
  exit = 0,
) =>
  activationResult(
    [active, resolved, machine, ""].join("\n"),
    "",
    exit,
    script,
    gcc,
    "",
  );

test("S023 standalone Ruyi exports the venv root, not the VS Code wrapper's input path", () => {
  const ok = observed(venv, gcc, target);
  assert.equal(ok.status, "passed");
  assert.equal(ok.active, venv);
  assert.equal(observed(script, gcc, target).status, "failed");
  assert.equal(observed(venv + "-other", gcc, target).status, "failed");
  assert.equal(observed(venv, "/usr/bin/gcc", target).status, "failed");
  assert.equal(observed(venv, gcc, "x86_64-linux-gnu").status, "failed");
  assert.equal(observed(venv, gcc, target, 1).status, "failed");
  assert.equal(activationResult("", "", 1, script, gcc, "").badFunction, false);
});

test("S023 links the actual dash diagnostic to its exact source line", () => {
  const cause = "probe: 10: " + script + ": Syntax error: Bad function name\n";
  const line = "ruyi-deactivate () {";
  const src = "\n".repeat(9) + line + "\n";
  const r = activationResult("", cause, 2, script, gcc, src);
  assert.equal(r.status, "failed");
  assert.equal(r.line, 10);
  assert.equal(r.sourceLine, line);
  assert.equal(r.badFunction, true);
  assert.equal(r.stderr, cause);
  for (const [message, code, text] of [
    [cause, 0, src],
    [cause, 2, ""],
    [cause.replace("10:", "9:"), 2, src],
    [cause.replace("Bad function name", "Permission denied"), 2, src],
  ] as const)
    assert.equal(
      activationResult("", message, code, script, gcc, text).badFunction,
      false,
    );
});
