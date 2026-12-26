import test from "node:test";
import assert from "node:assert/strict";
import { compilerScript, evidence, riscvObject } from "./exec-provenance";

const root = "/tmp/p0-YNrM0d";
const compiler = {
  name: "gnu-plct-rv64ilp32-elf",
  version: "0.20240906.0-ruyi.20240906+git.df9313313b45",
};
const home =
  root +
  "/home/.local/share/ruyi/binaries/x86_64/" +
  compiler.name +
  "-" +
  compiler.version;
const gcc = "riscv64-plct-elf-gcc";
const local = root + "/workspace/cold-venv/bin/" + gcc;
const driver = home + "/bin/" + gcc,
  cc1 = home + "/bin/../libexec/gcc/riscv64-plct-elf/14.1.0/cc1";
const observed = {
  gcc: local,
  executable: root + "/bin/ruyi",
  compiler,
  header: "  Type: REL (Relocatable file)\n  Machine: RISC-V",
};
const run = (
  path: string,
  pid: number,
  n: number,
  args = '"-c", "main.c", "-o", "probe.o"',
) =>
  pid +
  " " +
  n +
  '.123456 execve("' +
  path +
  '", ["' +
  path +
  '", ' +
  args +
  "], 0x1234 /* 22 vars */) = 0";
const proxy = run(local, 30, 1),
  actual = run(driver, 32, 2),
  frontend = run(cc1, 33, 3, '"-quiet", "main.c", "-o", "/tmp/out.s"');
const trace = [proxy, actual, frontend].join("\n") + "\n";

test("S074 records the active compiler's own execve tree without tracing credentials", () => {
  const script = compilerScript();
  assert.match(script, /command -v riscv64-plct-elf-gcc/);
  assert.match(script, /strace -f .*trace=execve /);
  assert.ok(!script.includes(" -v ") || script.match(/ -v /g)?.length === 1);
  assert.ok(script.includes("-c main.c -o probe.o"));
  const result = evidence(root, observed, trace);
  assert.equal(result.driver.path, driver);
  assert.equal(result.frontend.path, cc1);
  assert.equal(result.installed, home);
});
test("S074 rejects proxy-only, stale, unsuccessful, other-root and unrelated compiler evidence", () => {
  for (const s of [
    proxy + "\n",
    proxy + "\n" + frontend + "\n",
    trace.replaceAll(home, home + "-other"),
    trace.replace(frontend, frontend.replace("= 0", "= -1 ENOENT")),
    trace.replace(actual, actual.replace("= 0", "= -1 ENOENT")),
    trace.replace(cc1, home + "/../outside/cc1"),
    trace.replaceAll("main.c", "fake.c"),
    trace.replace(proxy, run("/usr/bin/" + gcc, 30, 1)),
    trace.replace(frontend, run("/usr/bin/cc1", 33, 3)),
    trace + run("/usr/bin/cc1", 34, 4) + "\n",
    trace.replace(frontend, run(cc1, 33, 1)),
  ])
    assert.throws(() => evidence(root, observed, s));
  for (const change of [
    { gcc: "/usr/bin/" + gcc },
    { executable: "/usr/bin/ruyi" },
    { header: "Machine: RISC-V" },
    { header: "Type: REL\nMachine: AMD X86-64" },
  ])
    assert.throws(() => evidence(root, { ...observed, ...change }, trace));
});
test("S074 checks the actual ELF architecture and relocatable object, not just a tool message", () => {
  const h = Buffer.alloc(64);
  h.set([127, 69, 76, 70, 2, 1, 1]);
  h.writeUInt16LE(1, 16);
  h.writeUInt16LE(243, 18);
  assert.ok(riscvObject(h));
  for (const i of [0, 4, 5, 16, 18]) {
    const wrong = Buffer.from(h);
    wrong[i] = 0;
    assert.ok(!riscvObject(wrong));
  }
  assert.ok(!riscvObject(h.subarray(0, 19)));
});
