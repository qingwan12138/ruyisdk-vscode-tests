import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { join, resolve } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import { flow, locators } from "./guard";
export type Assertion = {
  actual: unknown;
  expected: unknown;
  matches: boolean;
};
export async function drive(
  candidate: string,
  expectedCount: number,
  observer: (op: string, args: string[]) => Promise<unknown>,
  checks: Assertion[],
) {
  // On macOS the temporary root can resolve through /var to /private/var.
  // The loader and the exact file permission must refer to one canonical name.
  const requested = resolve(candidate);
  assert.ok(lstatSync(requested).isFile(), "候选必须是普通文件");
  const script = realpathSync.native(requested);
  assert.doesNotMatch(script, /[*,\r\n]/, "拒绝含权限通配符或分隔符的路径");
  assert.ok(lstatSync(script).isFile());
  const instance = spawn(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=" + script,
      "--max-old-space-size=64",
      "--disable-proto=throw",
      "--disallow-code-generation-from-strings",
      join(__dirname, "child.js"),
      script,
    ],
    {
      env: {},
      windowsHide: true,
      timeout: 97000,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const exit = new Promise<number | null>((res) => {
    instance.once("exit", (code) => res(code));
    instance.once("error", () => res(null));
  });
  instance.stdin.on("error", () => {});
  let ready = false,
    done = false,
    i = 0,
    diagnostic = "";
  instance.stderr.on("data", (buf) => {
    diagnostic = (diagnostic + buf).slice(-500);
  });
  try {
    for await (const line of createInterface({
      input: instance.stdout,
      terminal: false,
    })) {
      if (done || line.length > 8192) throw Error("候选消息越界");
      const { op, args } = JSON.parse(line);
      if (!ready) {
        if (op !== "ready") throw Error("候选隔离握手失败");
        ready = true;
        continue;
      }
      if (op === "equal") {
        if (
          checks.length >= expectedCount ||
          !Array.isArray(args) ||
          args.length !== 2
        )
          throw Error("断言协议不匹配");
        checks.push({
          actual: args[0],
          expected: args[1],
          matches: isDeepStrictEqual(args[0], args[1]),
        });
        continue;
      }
      if (op === "complete") {
        done = true;
        continue;
      }
      const stage = flow[i++];
      if (
        !stage ||
        !Array.isArray(args) ||
        args.length + 1 !== stage.length ||
        stage[0] !== op ||
        !args.every((arg, n) =>
          stage[n + 1] === "*" ? locators.includes(arg) : arg === stage[n + 1],
        )
      )
        throw Error("未授权交互");
      const result = await observer(op, args);
      instance.stdin.write(JSON.stringify({ value: result ?? null }) + "\n");
    }
    const code = await exit;
    if (code !== 0 || !ready || !done)
      throw Error("候选隔离执行中止 " + code + " " + diagnostic.slice(-250));
    assert.equal(i, flow.length);
    assert.equal(checks.length, expectedCount);
  } finally {
    if (instance.exitCode === null && instance.signalCode === null)
      instance.kill("SIGKILL");
    await exit;
  }
}
