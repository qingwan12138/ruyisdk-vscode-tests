import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { basename, dirname, join, posix, resolve } from "node:path";
import { valid } from "semver";
import { need } from "../reach/judge";

const name = "riscv64-plct-elf-gcc";
type Observation = {
  gcc: string;
  executable: string;
  compiler: { name: string; version: string };
  header: string;
};
type Event = { pid: number; at: number; path: string; args: string[] };

// Only trace descendants of this single compiler invocation. No -v (environment
// expansion), shell interpolation of workspace data, or host PATH substitution.
export function compilerScript() {
  return [
    "set -eu",
    "test ! -e probe.o && test ! -e execve.log || exit 1",
    "command -v riscv64-plct-elf-gcc > compiler.txt",
    "read -r compiler < compiler.txt",
    '/usr/bin/strace -f -qq -ttt -s 4096 -e trace=execve -o execve.log -- "$compiler" -c main.c -o probe.o',
    "",
  ].join("\n");
}

function events(log: string) {
  const entries: Event[] = [];
  const pending = new Map<string, string>();
  for (let line of log.split(/\r?\n/)) {
    const first = /^\s*(\d+)\s+\d+\.\d+\s+execve\(.*<unfinished \.\.\.>$/.exec(
      line,
    );
    if (first) {
      pending.set(first[1], line.replace(/<unfinished \.\.\.>$/, ""));
      continue;
    }
    const resumed = /^\s*(\d+)\s+\d+\.\d+\s+<\.\.\. execve resumed>(.*)$/.exec(
      line,
    );
    if (resumed) {
      const prefix = pending.get(resumed[1]);
      need(prefix, "execve 续行缺少同 PID 的起始记录");
      line = prefix + resumed[2];
      pending.delete(resumed[1]);
    }
    if (!line.includes("execve(") || !/\)\s*=\s*0\s*$/.test(line)) continue;
    const parts = /^\s*(\d+)\s+(\d+\.\d+)\s+execve\("([^"]+)", (\[.*\]), /.exec(
      line,
    );
    need(parts, "没有可核实的 execve 路径及参数");
    const args: string[] = JSON.parse(parts[4]);
    need(
      Array.isArray(args) && args.every((s) => typeof s === "string"),
      "编译器参数记录不完整",
    );
    entries.push({
      pid: Number(parts[1]),
      at: Number(parts[2]),
      path: parts[3],
      args,
    });
  }
  need(pending.size === 0 && entries.length > 0, "编译执行记录缺失或截断");
  return entries;
}

export function evidence(root: string, a: Observation, trace: string) {
  need(
    /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      a.compiler.name === "gnu-plct-rv64ilp32-elf" &&
      valid(a.compiler.version),
    "未锁定本次隔离目录、工具链和版本",
  );
  const installed =
    root +
    "/home/.local/share/ruyi/binaries/x86_64/" +
    a.compiler.name +
    "-" +
    a.compiler.version;
  assert.equal(
    a.gcc,
    root + "/workspace/cold-venv/bin/" + name,
    "构建未使用已激活环境的命令",
  );
  assert.equal(
    a.executable,
    root + "/bin/ruyi",
    "环境入口未指向受测 Ruyi 代理",
  );
  assert.match(a.header, /^\s*Machine:\s+RISC-V\s*$/m);
  assert.match(a.header, /^\s*Type:\s+REL\b/m);
  const all = events(trace);
  const proxy = all[0];
  const drivers = all.slice(1).filter((e) => posix.basename(e.path) === name);
  const frontends = all.filter((e) => posix.basename(e.path) === "cc1");
  assert.equal(proxy.path, a.gcc);
  assert.equal(drivers.length, 1, "没有唯一成功执行的目标 GCC");
  assert.equal(frontends.length, 1, "没有唯一成功执行的 cc1");
  const [driver] = drivers,
    [frontend] = frontends;
  assert.equal(
    driver.path,
    installed + "/bin/" + name,
    "GCC 不属于选择的工具链和版本",
  );
  assert.ok(
    posix.normalize(frontend.path).startsWith(installed + "/"),
    "cc1 不在选定工具链目录下",
  );
  assert.ok(
    all.indexOf(driver) < all.indexOf(frontend) &&
      proxy.at <= driver.at &&
      driver.at <= frontend.at,
    "编译路径时序不符",
  );
  for (const exec of [proxy, driver]) {
    assert.equal(exec.args[0], exec.path, "argv[0] 与实际编译器路径不符");
    assert.deepEqual(exec.args.slice(-4), ["-c", "main.c", "-o", "probe.o"]);
  }
  assert.ok(frontend.args.includes("main.c"), "cc1 未读取同一源文件");
  return { installed, proxy, driver, frontend };
}

export function riscvObject(h: Buffer) {
  return (
    h.length >= 52 &&
    h.subarray(0, 4).equals(Buffer.from([127, 69, 76, 70])) &&
    (h[4] === 1 || (h[4] === 2 && h.length >= 64)) &&
    h[5] === 1 &&
    h[6] === 1 &&
    h.readUInt16LE(16) === 1 &&
    h.readUInt16LE(18) === 243
  );
}

export function verifyCompiler(
  root: string,
  ws: string,
  a: Observation,
  out: string,
) {
  need(
    process.platform === "linux" &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      ws === root + "/workspace" &&
      fs.realpathSync(ws) === ws &&
      dirname(out) === resolve("reports") &&
      /^p1-ui-[a-zA-Z0-9]{6}$/.test(basename(out)) &&
      fs.realpathSync(out) === out,
    "只接受独立的真实工作区和本次 UI 产物目录",
  );
  const read = (file: string) => {
    const path = join(ws, file);
    need(
      fs.lstatSync(path, { throwIfNoEntry: false })?.isFile() &&
        fs.realpathSync(path) === path,
      "缺少本次构建文件 " + file,
    );
    return fs.readFileSync(path);
  };
  const log = read("execve.log"),
    artifact = "S074-execve.log";
  fs.writeFileSync(join(out, artifact), log, { flag: "wx" });
  const proof = evidence(root, a, log.toString("utf8"));
  assert.equal(read("compiler.txt").toString("utf8").trim(), a.gcc);
  assert.ok(
    fs.lstatSync(a.gcc).isSymbolicLink(),
    "实际入口不是当前 Ruyi 的符号链接",
  );
  assert.equal(fs.realpathSync(a.gcc), a.executable);
  assert.equal(fs.realpathSync(proof.installed), proof.installed);
  const paths = [proof.driver, proof.frontend].map(({ path }) => {
    const resolved = fs.realpathSync(path);
    assert.ok(
      resolved.startsWith(proof.installed + "/") &&
        fs.statSync(resolved).isFile(),
      "工具实际执行文件不在选定工具链内",
    );
    fs.accessSync(resolved, fs.constants.X_OK);
    return resolved;
  });
  const obj = read("probe.o");
  assert.ok(riscvObject(obj), "实际产物不是 RISC-V 可重定位 ELF 文件");
  fs.writeFileSync(join(out, "S074-probe.o"), obj, { flag: "wx" });
  const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  return {
    ...proof,
    paths,
    artifact,
    traceSha256: sha(log),
    objectSha256: sha(obj),
  };
}
