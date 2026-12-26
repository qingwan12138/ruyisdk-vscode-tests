// Loaded in a dedicated Node permission process. No browser, credentials, test reports or filesystem APIs are passed to the candidate.
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
const send = (value: unknown) =>
  process.stdout.write(JSON.stringify(value) + "\n");
async function main() {
  const p = process.permission!;
  assert.ok(
    p &&
      !p.has("fs.write") &&
      !p.has("child") &&
      !p.has("worker") &&
      !p.has("addons") &&
      !p.has("fs.read", process.cwd()) &&
      !p.has("fs.read", process.execPath),
  );
  // libuv seeds a few OS defaults on Windows even with an empty env object.
  for (const name of Object.keys(process.env)) delete process.env[name];
  assert.equal(Object.keys(process.env).length, 0);
  const lines = createInterface({ input: process.stdin, terminal: false });
  const responses = lines[Symbol.asyncIterator]();
  const actions: Record<string, unknown> = Object.create(null);
  for (const op of ["index", "observe", "fill", "expand", "click", "confirm"]) {
    actions[op] = async (...args: unknown[]) => {
      send({ op, args });
      const next = await responses.next();
      if (next.done) throw Error("RPC ended");
      return JSON.parse(next.value).value;
    };
  }
  actions.equal = (actual: unknown, expected: unknown) =>
    send({ op: "equal", args: [actual, expected] });
  const test = require(process.argv[2]) as {
    scenario: (t: unknown) => Promise<void>;
  };
  send({ op: "ready", args: [] });
  await test.scenario(Object.freeze(actions));
  send({ op: "complete", args: [] });
  lines.close();
  process.stdin.destroy();
}
if (require.main === module)
  main().catch(() => {
    process.stderr.write("candidate worker error");
    process.exitCode = 1;
    process.stdin.destroy();
  });
