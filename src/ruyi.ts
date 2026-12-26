import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  comparisonIdentity,
  prepareComparison,
  profile,
} from "./author/comparison";
import { mirrorURL } from "./iscas";
import { Blocked } from "./results";
import { Tools, metadata, hash, tag } from "./target";
export function isolate(dir: string) {
  const home = join(dir, "home");
  for (const [key, name] of Object.entries({
    HOME: "",
    XDG_CONFIG_HOME: ".config",
    XDG_DATA_HOME: ".local/share",
    XDG_STATE_HOME: ".local/state",
    XDG_CACHE_HOME: ".cache",
    TMPDIR: "tmp",
  })) {
    const value = join(home, name);
    fs.mkdirSync(value, { recursive: true });
    process.env[key] = value;
  }
  process.env.GIT_TERMINAL_PROMPT = "0";
}
export function expectations(text: string) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((r) => r.ty === "pkglistoutput-v1");
  const w = rows.find((p) => p.name === "wlink" && p.category === "board-util");
  const emulator = rows.filter(
    (p) => p.category === "emulator" && p.name.includes("qemu"),
  );
  return {
    versions: w?.vers.map((v: any) => v.semver).sort() ?? [],
    qemu:
      emulator.find((e) => e.name === "qemu-user-riscv-upstream")?.name ??
      emulator[0]?.name,
    qemuNames: emulator.map((e) => e.name),
    count: rows.length,
  };
}
export function realPlatform(os: string, arch: string) {
  if (os === "linux" && arch === "x64") return "amd64";
  if (os === "linux" && arch === "arm64") return "arm64";
  if (os === "darwin" && arch === "arm64") return "wheel";
  throw new Blocked("真实模式仅支持 Linux x64/ARM64 和 macOS ARM64");
}
export function backend(t: Tools, report: any, version: string) {
  const { dir, cache, run, fetch } = t,
    real = report.backend === "real";
  const folder = join(dir, real ? "trace" : "fixtures");
  const win = process.platform === "win32";
  const ruyi = join(folder, win ? "ruyi.exe" : "ruyi");
  const calls = join(folder, "calls.jsonl");
  let binary = ruyi;
  if (real) {
    const platform = realPlatform(process.platform, process.arch);
    assert.match(version, tag);
    const betaWheel =
      platform === "wheel" && version === "0.56.0-beta.20261217";
    if (platform === "wheel" && version !== "0.55.0" && !betaWheel)
      throw new Blocked("macOS 无该版本已锁定的 PyPI wheel");
    const name =
      platform === "wheel"
        ? betaWheel
          ? "ruyi-0.56.0b20261217-py3-none-any.whl"
          : "ruyi-0.55.0-py3-none-any.whl"
        : "ruyi-" + version + "." + platform;
    const digest =
      version === "0.55.0"
        ? {
            amd64:
              "sha256:27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292",
            arm64:
              "sha256:4965a940ca1de48bbe8b2a469b4e27bcf2004c38585a87bb80b4210cbb887806",
            wheel:
              "sha256:cc5a2070d87eb27823bcf2c7e7b21b55d79439e43adb51098dcb0d4bbaf0dad2",
          }[platform]
        : betaWheel
          ? "sha256:0278f1afd85a2e530ca8de18a3c73eb017e1afa48f27c97609d0a22519bddef5"
          : metadata("ruyisdk/ruyi", version, t).assets.find(
              (a: any) => a.name === name,
            )?.digest;
    assert.match(digest, /^sha256:[a-f0-9]{64}$/);
    if (process.env.P3_FRONTIER === "S053-real") {
      assert.equal(version, "0.54.0");
      assert.equal(platform, "amd64");
      assert.equal(digest, "sha256:8c5aa27a46fa7b65642c578bd6590a2f5310fe90db7841dbab135aea9ef3ef6e");
    }
    if (process.env.P3_FRONTIER && version === "0.56.0-beta.20261217") {
      assert.equal(platform, "amd64");
      assert.equal(digest, "sha256:f3d29d0943bdbeed56d5194aa3f1344abe5911c62ca33844258fafe66626445d");
    }
    const mirror = platform !== "wheel" && process.env.RUYI_SOURCE === "iscas";
    const url = mirror
      ? mirrorURL(version, platform)
      : platform === "wheel"
        ? betaWheel
          ? "https://files.pythonhosted.org/packages/51/6f/fac3de24d46ceb22da50fd3a26c78309a2e6037a137163f88a2210691410/ruyi-0.56.0b20261217-py3-none-any.whl"
          : "https://files.pythonhosted.org/packages/8d/75/3b097aa3f6c0558e82d89b417d1a129f367d89ff371838a93fd4984a801f/ruyi-0.55.0-py3-none-any.whl"
        : "https://github.com/ruyisdk/ruyi/releases/download/" +
          version +
          "/" +
          name;
    const asset = join(cache, mirror ? "iscas-" + name : name);
    report.ruyi = {
      version,
      url,
      expected: digest,
      source: platform === "wheel" ? "pypi" : mirror ? "iscas" : "github",
      cacheHit: fs.existsSync(asset),
    };
    fetch(url, asset, digest.slice(7));
    fs.mkdirSync(folder);
    if (platform === "wheel") {
      const env = join(dir, "ruyi-env");
      run("python3", ["-m", "venv", env]);
      run(join(env, "bin", "python"), [
        "-m",
        "pip",
        "install",
        "--disable-pip-version-check",
        join(cache, name),
      ]);
      binary = join(env, "bin", "ruyi");
      report.ruyi.sha256 = hash(join(cache, name));
      report.ruyi.entrypointSha256 = hash(binary);
    } else {
      fs.mkdirSync(join(dir, "bin"));
      binary = join(dir, "bin", "ruyi");
      fs.copyFileSync(asset, binary);
      fs.chmodSync(binary, 0o755);
      report.ruyi.sha256 = hash(binary);
    }
    assert.equal("sha256:" + report.ruyi.sha256, digest);
    const actual = run(binary, ["--version"]).stdout.trim();
    report.ruyi.actual = actual;
    assert.ok(actual.split(/\s+/).includes(version), "Ruyi CLI 版本不匹配");
    const authorIndex =
      process.env.P3_AUTHORED === "1"
        ? profile.parse(process.env.P3_INDEX)
        : undefined;
    if (authorIndex) prepareComparison(t, authorIndex);
    run(binary, ["telemetry", "optout"]);
    run(binary, ["update"]);
    if (authorIndex) report.packageIndex = comparisonIdentity(t, authorIndex);
    run(binary, ["--porcelain", "repo", "list"], dir, false);
    // Preserve stdout/stderr and exit status. Only the extension receives this path.
    fs.writeFileSync(
      ruyi,
      `#!/usr/bin/python3
import os, sys, json, subprocess, time
exe = ${JSON.stringify(binary)}
trace = ${JSON.stringify(calls)}
args = sys.argv[1:]
if sys.platform == 'darwin':
    import ctypes
    buf = ctypes.create_string_buffer(4096)
    size = ctypes.CDLL('/usr/lib/libproc.dylib').proc_pidpath(os.getppid(), buf, len(buf))
    parent = os.fsdecode(buf.value) if size > 0 else ''
else:
    parent = os.readlink('/proc/%d/exe' % os.getppid())
start = time.time()
capture = ${["ui", "offline", "recovery"].includes(report.mode) ? JSON.stringify(report.out) : "None"}
op = next((x for x in args if x in ('install', 'update'${["S048", "S049", "S050"].includes(report.frontier?.id) ? ", 'extract'" : ""})), None)
concurrent = ${report.frontier?.id === "S037" || report.frontier?.key === "S039-cancel" ? "True" : "False"}
if concurrent and op == "install":
    op_file = 'install-' + str(os.getpid()) + '.stderr'
else:
    op_file = str(op) + '.stderr'
# Only the first recovery attempt uses a closed proxy. Never synthesize CLI output.
outage = bool(capture and op == 'install' and os.path.isfile(os.path.join(capture, 'deny-download')))
if outage:
    for key in ('HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy'):
        os.environ[key]='http://127.0.0.1:1'
    os.environ['no_proxy']=os.environ['NO_PROXY']=''
if capture and op == 'install' and (concurrent or ${["recover", "cancel"].includes(report.exploration?.recipe) ? "True" : "False"}):
    # Keep the plugin's direct signal target. The child only copies stderr; it never owns Ruyi.
    main = os.getpid()
    marker = str(main) + '-' + str(time.time_ns())
    read_end, write_end = os.pipe()
    observer = os.fork()
    if observer == 0:
        os.close(write_end)
        os.close(0)
        os.close(1)
        forwarding = True
        with open(os.path.join(capture, op_file), 'wb', buffering=0) as evidence:
            while chunk := os.read(read_end, 16384):
                evidence.write(chunk)
                if forwarding:
                    try:
                        sys.stderr.buffer.write(chunk)
                        sys.stderr.buffer.flush()
                    except BrokenPipeError:
                        forwarding = False
        os._exit(0)
    os.close(read_end)
    os.dup2(write_end,2)
    os.close(write_end)
    with open(trace, 'a') as f:
        print(json.dumps(dict(event='exec',pid=main,observer=observer,marker=marker,binary=exe,parent=parent,args=args,started=start)), file=f)
    os.environ['P3_TRANSFER_ID']=marker
    os.execv(exe,[exe,*args])
if capture and op:
    p = subprocess.Popen([exe, *args], stderr=subprocess.PIPE)
    with open(os.path.join(capture, op + '.stderr'), 'wb') as evidence:
        while chunk := os.read(p.stderr.fileno(), 16384):
            evidence.write(chunk)
            evidence.flush()
            sys.stderr.buffer.write(chunk)
            sys.stderr.buffer.flush()
    p.wait()
else:
    p = subprocess.run([exe, *args])
with open(trace, 'a') as f:
    print(json.dumps(dict(binary=exe, outage=outage, fetcher=os.environ.get("RUYI_OVERRIDE_FETCHER"), parent=parent, args=args, exit=p.returncode, started=start, elapsed=time.time()-start)), file=f)
sys.exit(p.returncode)
`,
      { mode: 0o755 },
    );
  } else {
    fs.cpSync("fixtures", folder, { recursive: true });
    if (win)
      run(
        join(
          process.env.SystemRoot!,
          "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
        ),
        ["/out:" + ruyi, join(folder, "launcher.cs")],
      );
    else fs.chmodSync(ruyi, 0o755);
    report.ruyi = {
      version: "0.45.0",
      simulated: true,
      indexSha256: hash(join(folder, "index.json")),
    };
  }
  const output = ["wlink", "qemu"]
    .map((name) =>
      run(binary, [
        "--porcelain",
        "list",
        "--name-contains",
        name,
      ]).stdout.trim(),
    )
    .join("\n");
  fs.writeFileSync(join(report.out, "preflight.jsonl"), output);
  const expected = expectations(output);
  report.preflight = expected;
  if (!real) {
    assert.deepEqual(expected.versions, ["0.1.0", "0.2.0"]);
    assert.equal(expected.qemu, "qemu-user-riscv-upstream");
  }
  fs.writeFileSync(calls, "");
  return { calls, binary, ruyi, expected };
}
export function verifyCalls(
  ctx: ReturnType<typeof backend>,
  out: string,
  real: boolean,
) {
  const data = fs.readFileSync(ctx.calls, "utf8");
  fs.writeFileSync(join(out, "calls.jsonl"), data);
  const records = data
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  assert.ok(
    records.some(
      (r) =>
        r.args[0] === "--porcelain" &&
        r.args[1] === "list" &&
        (real
          ? r.binary === ctx.binary &&
            r.exit === 0 &&
            (process.platform === "darwin"
              ? r.parent.includes("/Visual Studio Code.app/Contents/") &&
                /\/(Code Helper \(Plugin\)|Electron|Code Helper)$/.test(
                  r.parent,
                )
              : r.parent.endsWith("/code"))
          : r.script === ctx.ruyi.replace(/\.exe$/, "")),
    ),
    "缺少插件调用指定 Ruyi list 的成功记录",
  );
}

export function multiVersionToolchain(rows: any[], platform: string) {
  const available = rows
    .filter((x) => x.category === "toolchain" && Array.isArray(x.vers))
    .map((x) => ({
      name: x.name,
      versions: x.vers.filter(
        (v: any) => !v.remarks.includes("no-binary-for-current-host"),
      ),
    }));
  const valid = available.filter(
    (x) =>
      new Set(x.versions.map((v: any) => v.semver)).size >= 2 &&
      x.versions.some((v: any) => v.remarks.includes("latest")),
  );
  const target =
    valid.find((x) => x.name === "gnu-plct") ??
    (platform === "darwin"
      ? (valid.find((x) => x.name === "gnu-ruyisdk") ?? valid[0])
      : undefined);
  if (!target)
    throw new Blocked("当前主机没有满足多版本和 latest 条件的目标工具链");
  return {
    name: target.name as string,
    latest: target.versions.find((v: any) => v.remarks.includes("latest"))
      .semver as string,
  };
}
