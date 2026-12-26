import assert from "node:assert/strict";
import fs from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { backend } from "../ruyi";
import { need } from "../reach/judge";
import { Blocked } from "../results";
import { hash, type Tools } from "../target";
import { seed } from "./storage-cases";
import { recovered } from "./storage-judge";
import { runner, owned } from "./storage-process";
import {
  capacity,
  cliSHA,
  layout,
  warming,
  rejectPhantom,
  service,
  spaceTrace,
} from "./space-judge";
import {
  clean,
  directory,
  host,
  inside,
  ns,
  parse,
  query,
  snapshot,
  verify,
} from "./space-unit";

// Independently read, never unpack or execute, the target member. Reject
// links, unsafe paths, oversize archives and unexpectedly small binaries.
const inspectArchive = String.raw`
import gzip, hashlib, io, json, sys, tarfile
limit=16*1024*1024
with gzip.open(sys.argv[1],"rb") as stream:
    data=stream.read(limit+1)
if len(data)>limit:
    raise ValueError("oversized wlink archive")
with tarfile.open(fileobj=io.BytesIO(data),mode="r:") as tar:
    found=[]
    for idx,m in enumerate(tar):
        if idx>=256 or m.name.startswith("/") or ".." in m.name.split("/") or not (m.isfile() or m.isdir()):
            raise ValueError("unsafe wlink archive")
        if m.isfile() and ("/"+m.name).endswith("/bin/wlink"):
            if m.size<=131072 or m.size>limit or not m.mode & 0o111:
                raise ValueError("unsuitable wlink payload")
            content=tar.extractfile(m).read()
            found.append(dict(size=len(content),sha=hashlib.sha256(content).hexdigest()))
    if len(found)!=1:
        raise ValueError("non-unique wlink payload")
    print(json.dumps(found[0]))
`;

const mountFree = (root: string) =>
  !fs
    .readFileSync("/proc/self/mountinfo", "utf8")
    .split("\n")
    .some((line) => {
      const path = line.split(" ")[4];
      return path === root || path?.startsWith(root + "/");
    });

function exercise(root: string, out: string, report: any) {
  const { mount, binary } = layout(root);
  const a = report.actual;
  for (const tool of [
    "tar",
    "strace",
    "sudo",
    "systemd-run",
    "python3",
    "curl",
    "env",
  ])
    need(fs.existsSync("/usr/bin/" + tool), "缺少 " + tool);
  const checkNormal = () => {
    const space = fs.statfsSync(root);
    need(
      mountFree(root) && space.bavail * space.bsize > 512 * 1024 * 1024,
      "原目录存在嵌套挂载或正常空间不足",
    );
  };
  checkNormal();
  clean(root);
  const cache = join(root, "download");
  fs.mkdirSync(cache);
  const setup = runner(join(out, "setup.jsonl"));
  const run: Tools["run"] = (file, args, cwd = root, check = true) =>
    setup(file, args, cwd, check);
  const fetch: Tools["fetch"] = (url, file, digest) => {
    const name = "ruyi-0.55.0.amd64";
    need(
      file === join(cache, name) &&
        url ===
          "https://github.com/ruyisdk/ruyi/releases/download/0.55.0/" + name &&
        digest === cliSHA,
      "只允许已固定 SHA-256 的官方 Ruyi 0.55.0",
    );
    const local = resolve(".cache", name);
    if (
      fs.existsSync(local) &&
      fs.lstatSync(local).isFile() &&
      hash(local) === cliSHA
    )
      fs.copyFileSync(local, file, fs.constants.COPYFILE_EXCL);
    else
      run("/usr/bin/curl", [
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--proto",
        "=https",
        "--retry",
        "2",
        "--max-time",
        "180",
        "--output",
        file,
        url,
      ]);
    need(hash(file) === cliSHA, "Ruyi SHA-256 校验失败");
  };
  need(
    backend({ dir: root, cache, run, fetch }, report, "0.55.0").binary ===
      binary && owned(root, binary),
    "非本次真实二进制",
  );
  const repos = parse(
    run(binary, ["--porcelain", "repo", "list"]).stdout,
  ).filter((r) => r.active);
  need(
    repos.length === 1 &&
      repos[0].ty === "repoentry-v1" &&
      repos[0].id === "ruyisdk" &&
      repos[0].remote === "https://github.com/ruyisdk/packages-index.git" &&
      repos[0].branch === "main" &&
      repos[0].local_path === null,
    "仅允许真实官方索引",
  );
  a.repository = repos[0];
  const vars = warming(root);
  for (const path of Object.values(vars)) {
    fs.mkdirSync(path, { mode: 0o700 });
    need((directory(path).mode & 0o777) === 0o700, "预热目录不独立");
  }
  a.preflight = vars;
  a.seed = seed(root, binary, join(out, "seed.jsonl"), vars);
  fs.mkdirSync(mount, { recursive: true, mode: 0o700 });
  a.before = query(root, run);
  need(
    !a.before.installed.length &&
      !a.before.executable &&
      !a.before.entries.length,
    "预热只能下载，不能完成安装",
  );
  const target = a.before.target;
  verify(root, target);
  const expected = JSON.parse(
    run("/usr/bin/python3", ["-I", "-B", "-c", inspectArchive, a.seed.file])
      .stdout,
  );
  need(
    expected.size > capacity && /^[a-f0-9]{64}$/.test(expected.sha),
    "未取得足以触发内核故障的可执行文件",
  );
  a.expected = expected;
  const original = host(root);
  checkNormal();
  a.original = original;
  fs.writeFileSync(
    join(root, "params.json"),
    JSON.stringify({ target, original }),
    { flag: "wx", mode: 0o600 },
  );
  const args = service(
    root,
    original.uid,
    original.gid,
    fs.realpathSync(process.execPath),
    fs.realpathSync(__filename),
  );
  const launch = runner(join(out, "launch.jsonl"))(
    "/usr/bin/sudo",
    args,
    root,
    false,
  );
  a.launch = { exit: launch.status, pid: launch.pid };
  checkNormal();
  a.restored = host(root);
  need(
    isDeepStrictEqual(a.restored, original) && !fs.readdirSync(mount).length,
    "未恢复原命名空间、目录和 HOME",
  );
  for (const name of ["limited.jsonl", "unit.json", "kernel.strace"]) {
    const path = join(root, name);
    if (!fs.existsSync(path)) continue;
    need(owned(root, path).size < 32 * 1024 * 1024, "受限单元证据超出安全上限");
    fs.copyFileSync(path, join(out, name), fs.constants.COPYFILE_EXCL);
  }
  const proof = join(out, "unit.json");
  if (fs.existsSync(proof))
    a.limited = JSON.parse(fs.readFileSync(proof, "utf8"));
  need(
    launch.status === 0 &&
      a.limited?.complete &&
      fs.existsSync(join(out, "kernel.strace")),
    "私有单元未完成隔离校验及查询，详见 launch.jsonl 和 unit.json",
  );
  a.fault = spaceTrace(
    root,
    fs.readFileSync(join(out, "kernel.strace"), "utf8"),
  );
  const recovery = runner(join(out, "recovery.jsonl"));
  a.archive = verify(root, target);
  const retry = recovery(
    binary,
    ["--porcelain", "install", target.spec],
    root,
    false,
  );
  a.retry = { exit: retry.status, pid: retry.pid };
  a.after = query(root, recovery, target);
  a.finalArchive = verify(root, target);
  if (a.after.executable) {
    const exe = a.after.exe;
    a.file = snapshot(root, exe);
    const head = fs.readFileSync(exe).subarray(0, 20);
    a.x64 =
      head.length === 20 &&
      head.subarray(0, 6).equals(Buffer.from([127, 69, 76, 70, 2, 1])) &&
      head.readUInt16LE(18) === 62;
    try {
      fs.accessSync(exe, fs.constants.X_OK);
      a.canExecute = true;
    } catch {
      a.canExecute = false;
    }
  }
  rejectPhantom(a.limited.attempt.exit, a.limited.after);
  assert.ok(
    retry.status === 0 &&
      recovered(
        target,
        a.finalArchive,
        a.after.installed,
        a.after.executable && a.x64 && a.canExecute,
      ),
    "恢复空间后未能按原配置安装同版本 x86_64 可执行文件",
  );
  assert.deepEqual(
    a.file,
    expected,
    "实际安装文件与预热归档中可执行文件不匹配",
  );
  assert.deepEqual(
    a.after.entries,
    ["wlink-" + target.version],
    "重试安装目录有异常残留",
  );
}

function main() {
  const out = resolve("reports/space");
  fs.mkdirSync(out, { recursive: true });
  need(
    fs.realpathSync(out) === out && !fs.readdirSync(out).length,
    "需要全新独立的报告目录",
  );
  const report = {
    id: "X003",
    scope: "lab",
    mode: "cli",
    backend: "real",
    out,
    boundary:
      "真实 Ruyi 0.55.0 与官方 wlink。128 KiB 私有 tmpfs 触发真实 ENOSPC，仅限 CLI，不计入 VSIX、UI 或物理磁盘测试。",
    platform: process.platform,
    arch: process.arch,
    run: process.env.GITHUB_RUN_ID,
    commit: process.env.GITHUB_SHA,
    status: "blocked",
    reason: "",
    cleaned: false,
    actual: {},
  };
  const save = () =>
    fs.writeFileSync(
      join(out, "results.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
  let root = "",
    id: fs.Stats | undefined,
    namespace = "";
  save();
  try {
    need(
      process.platform === "linux" &&
        process.arch === "x64" &&
        process.env.GITHUB_ACTIONS === "true" &&
        process.env.RUNNER_OS === "Linux" &&
        process.getuid?.() &&
        process.getgid?.() &&
        process.getuid?.() === process.geteuid?.() &&
        process.getgid?.() === process.getegid?.(),
      "仅在普通用户的 Linux x64 Actions 中执行",
    );
    namespace = ns();
    root = fs.mkdtempSync("/tmp/p3-storage-");
    layout(root);
    id = directory(root);
    need((id.mode & 0o777) === 0o700, "本次临时目录非私有");
    exercise(root, out, report);
    report.status = "passed";
  } catch (e) {
    report.status =
      e instanceof Blocked
        ? "blocked"
        : e instanceof assert.AssertionError
          ? "failed"
          : "script";
    report.reason = String(e);
  } finally {
    try {
      if (id) {
        layout(root);
        const now = directory(root);
        need(
          now.dev === id.dev &&
            now.ino === id.ino &&
            ns() === namespace &&
            mountFree(root),
          "隔离目录或挂载发生变化，拒绝清理",
        );
        fs.rmSync(root, { recursive: true, force: false, maxRetries: 3 });
        report.cleaned = !fs.existsSync(root);
        need(report.cleaned, "未完成隔离目录清理");
      }
    } catch (e) {
      if (report.status !== "failed") report.status = "blocked";
      report.reason += " " + String(e);
    }
    save();
    console.log(report.id, report.status, report.reason);
    process.exitCode =
      report.status === "passed" ? 0 : report.status === "failed" ? 1 : 2;
  }
}
if (require.main === module) {
  if (process.argv.length === 3 && process.argv[2] === "--inside") inside();
  else if (process.argv.length === 2) main();
  else throw new Blocked("不接受自定义目录、工具或 shell 命令");
}
