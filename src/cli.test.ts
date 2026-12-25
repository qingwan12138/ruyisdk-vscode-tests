import { createHash } from "node:crypto";
import { downloadTarget } from "./downloadTarget";
import { spawnSync } from "node:child_process";
import { install, notify } from "./progress";
import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Blocked, category } from "./results";
const cfg = JSON.parse(process.env.P0!);
const { workspace, binary, out } = cfg;
function exec(file: string, ...args: string[]) {
  notify(file === binary ? args.join(" ") : "编译并检查 RISC-V 目标文件");
  const r = spawnSync(file, args, {
    cwd: workspace,
    encoding: "utf8",
    timeout: 900000,
    maxBuffer: 16777216,
  });
  console.log(file, args, r.status, r.stdout, r.stderr);
  if (r.error) throw r.error;
  if (r.status !== 0) {
    if (
      /HTTP|fetch|network|connect|download|mirror|timed out|curl:|certificate/i.test(
        r.stderr,
      )
    )
      throw new Blocked("下载或网络前置失败 " + r.stderr.slice(-500));
    throw Error(
      args.join(" ") + " exit " + r.status + " " + r.stderr.slice(-400),
    );
  }
  return r.stdout.trim();
}
const cli = (...args: string[]) => exec(binary, ...args);
const rows = (...args: string[]) =>
  cli("--porcelain", ...args)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((x) => JSON.parse(x));
const installed = () =>
  rows("list", "--name-contains", "wlink")
    .find((x) => x.name === "wlink")
    ?.vers.filter((v: any) => v.is_installed)
    .map((v: any) => v.semver);
async function installPackage(pkg: string) {
  const r = await install(binary, workspace, pkg);
  if (r.status !== 0) {
    if (
      /HTTP|fetch|network|connect|download|mirror|timed out|curl:|certificate/i.test(
        r.stderr,
      )
    )
      throw new Blocked("下载或网络前置失败 " + r.stderr.slice(-500));
    throw Error("安装失败 " + r.status + " " + r.stderr.slice(-400));
  }
}
const operations: Record<string, (e: any) => Promise<void>> = {
  async "CLI-REPO"(e) {
    const priority = () =>
      rows("repo", "list").find((x) => x.id === "ruyisdk").priority;
    e.before = priority();
    try {
      cli("repo", "set-priority", "ruyisdk", "17");
      e.changed = priority();
      assert.equal(e.changed, 17);
    } finally {
      cli("repo", "set-priority", "ruyisdk", String(e.before));
      e.restored = priority();
      assert.equal(e.restored, e.before);
    }
  },
  async "CLI-CURL"(e) {
    const target =
      process.arch === "arm64"
        ? downloadTarget(
            ["emulator", "toolchain"].flatMap((category) =>
              rows("list", "--category-is", category),
            ),
            process.arch,
          )
        : undefined;
    if (target) e.downloadTarget = target;
    const name = target?.name ?? "qemu-system-riscv-upstream";
    const pkg = rows("list", "--name-contains", name)
      .find((r) => r.name === name)
      ?.vers.find((v: any) => v.remarks.includes("latest"));
    if (!pkg?.download_size_host_bytes)
      throw new Blocked("缺少 QEMU 索引字节数");
    e.bytes = pkg.download_size_host_bytes;
    e.version = pkg.semver;
    const p = await install(
      binary,
      workspace,
      (target?.category ?? "emulator") + "/" + name + "(==" + pkg.semver + ")",
      true,
    );
    fs.writeFileSync(join(out, "curl.stderr"), p.stderr || "");

    if (p.status !== 0)
      throw new Blocked("curl 安装失败 " + p.stderr.slice(-300));
    const cache = join(process.env.XDG_CACHE_HOME!, "ruyi/distfiles");
    const files = fs.readdirSync(cache);
    const file = target
      ? files.find(
          (f) =>
            pkg.pm.binary.some(
              (b: any) =>
                (b.host === target.host || b.host === "linux/" + target.host) &&
                b.distfiles.includes(f),
            ) && fs.statSync(join(cache, f)).size === e.bytes,
        )
      : files.find(
          (f) =>
            f.startsWith(name) && fs.statSync(join(cache, f)).size === e.bytes,
        );
    e.cacheFiles = files;
    if (target && file) {
      const sha = pkg.pm.distfiles.find((d: any) => d.name === file)?.checksums
        ?.sha256;
      assert.ok(sha, "索引缺少选定文件摘要");
      e.sha256 = createHash("sha256")
        .update(fs.readFileSync(join(cache, file)))
        .digest("hex");
      assert.equal(e.sha256, sha);
    }
    assert.ok(file);
    e.file = file;
    e.actualBytes = fs.statSync(join(cache, file)).size;
    e.totals = [
      ...new Set(
        p.stderr
          .split(/[\r\n]/)
          .map((l) => l.trim().match(/^\d+\s+(\d+(?:\.\d+)?[MGk])\s+/)?.[1])
          .filter(Boolean),
      ),
    ];
    assert.equal(e.actualBytes, e.bytes);
    assert.ok(e.totals.length, "缺少 curl 进度");
  },
  async "CLI-PKG"(e) {
    e.before = installed();
    if (!e.before || e.before.length)
      throw new Blocked("需要可用且未安装的 wlink");
    await installPackage("board-util/wlink");
    e.installed = installed();
    assert.ok(
      e.installed.length &&
        e.installed.every((v: string) => cfg.expected.versions.includes(v)),
    );
    cli("uninstall", "-y", "board-util/wlink");
    e.after = installed();
    assert.deepEqual(e.after, []);
  },
  async "CLI-SOURCE"(e) {
    const dest = join(workspace, "demo");
    fs.mkdirSync(dest);
    cli("extract", "-d", dest, "source/ruyisdk-demo");
    e.files = fs
      .readdirSync(dest, { recursive: true })
      .filter((f) => fs.statSync(join(dest, String(f))).isFile());
    assert.ok(e.files.length);
  },
  async "CLI-MIRROR"(e) {
    const mirror = join(workspace, "mirror");
    const index = join(process.env.XDG_CACHE_HOME!, "ruyi/repos/ruyisdk");
    if (!fs.existsSync(index)) throw new Blocked("缺少官方索引工作副本");
    fs.cpSync(index, mirror, { recursive: true, verbatimSymlinks: true });
    await installPackage("board-util/wlink");
    e.first = installed();
    assert.ok(e.first?.length);
    cli("repo", "add", "localcopy", "--local", mirror, "--priority", "11");
    try {
      cli("repo", "disable", "ruyisdk");
      e.sources = rows("repo", "list");
      assert.deepEqual(
        e.sources.filter((r: any) => r.active).map((r: any) => r.id),
        ["localcopy"],
      );
      await installPackage("board-util/wlink");
      e.second = installed();
      assert.deepEqual(e.second, e.first);
    } finally {
      cli("repo", "enable", "ruyisdk");
      cli("repo", "remove", "localcopy");
      cli("uninstall", "-y", "board-util/wlink");
    }
  },
  async "CLI-SYSROOT"(e) {
    const tool = "gnu-plct-rv64ilp32-elf";
    await installPackage(tool);
    const args = ["venv", "--with-sysroot", "-t", tool];
    const invalid = spawnSync(
      binary,
      [
        ...args,
        "--copy-sysroot-from-dir",
        "invalid*?",
        "generic",
        "invalid-env",
      ],
      { cwd: workspace, encoding: "utf8", timeout: 30000 },
    );
    if (invalid.error) throw invalid.error;
    e.invalid = { code: invalid.status, stderr: invalid.stderr };
    console.log(e.invalid);
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /sysroot.*does not exist/is);
    assert.equal(fs.existsSync(join(workspace, "invalid-env")), false);
    const source = join(workspace, "source-dir");
    fs.mkdirSync(join(source, "usr/include"), { recursive: true });
    const header = "usr/include/probe.h";
    fs.writeFileSync(join(source, header), "original");
    for (const mode of ["copy", "symlink"])
      cli(...args, "--" + mode + "-sysroot-from-dir", source, "generic", mode);
    fs.writeFileSync(join(source, header), "changed");
    for (const mode of ["copy", "symlink"]) {
      const file = join(workspace, mode, "sysroot", header);
      e[mode] = {
        path: fs.realpathSync(file),
        value: fs.readFileSync(file, "utf8"),
      };
      assert.equal(e[mode].value, mode === "copy" ? "original" : "changed");
    }
  },
  async "CLI-VENV"(e) {
    // Match the extension’s opt-in for the experimental entity command.
    process.env.RUYI_EXPERIMENTAL = "1";
    const profiles = rows("entity", "list", "-t", "profile-v1").map(
      (v) => v.data?.["profile-v1"]?.id ?? v.entity_id,
    );
    if (!profiles.includes("generic"))
      throw new Blocked("缺少 generic profile");
    await installPackage("gnu-plct");
    const dir = join(workspace, "env");
    cli("venv", "-t", "gnu-plct", "generic", dir);
    e.bin = fs.readdirSync(join(dir, "bin"));
    assert.ok(e.bin.includes("ruyi-activate"));
    const gcc = e.bin.find((f: string) => f.endsWith("-gcc"));
    assert.ok(gcc);
    fs.writeFileSync(join(workspace, "main.c"), "int main(void){return 0;}");
    e.machine = exec(
      "bash",
      "-ec",
      'source ./env/bin/ruyi-activate; "$1" -c main.c -o main.o; readelf -h main.o',
      "test",
      gcc,
    );
    assert.match(e.machine, /RISC-V/);
  },
};
describe("Ruyi CLI only", function () {
  this.timeout(960000);
  for (const [i, { id }] of cfg.selected.entries())
    it(id, async function () {
      notify("[" + (i + 1) + "/" + cfg.selected.length + "] " + id);
      const actual = {},
        start = Date.now();
      const r: any = { actual, status: "passed" };
      try {
        await operations[id](actual);
      } catch (err) {
        r.status =
          err instanceof assert.AssertionError ? "failed" : category(err);
        r.error = String(err);
        throw err;
      } finally {
        notify(r.status);
        fs.writeFileSync(
          join(out, id + ".json.result"),
          JSON.stringify({ ...r, durationMs: Date.now() - start }),
        );
      }
    });
});
