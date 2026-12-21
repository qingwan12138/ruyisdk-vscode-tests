import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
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
export function backend(t: Tools, report: any, version: string) {
  const { dir, cache, run, fetch } = t,
    real = report.backend === "real";
  const folder = join(dir, real ? "trace" : "fixtures");
  const win = process.platform === "win32";
  const ruyi = join(folder, win ? "ruyi.exe" : "ruyi");
  const calls = join(folder, "calls.jsonl");
  let binary = ruyi;
  if (real) {
    if (process.platform !== "linux" || process.arch !== "x64")
      throw new Blocked("真实模式需要 Linux amd64");
    assert.match(version, tag);
    const name = "ruyi-" + version + ".amd64";
    const digest =
      version === "0.55.0"
        ? "sha256:27838da82ceaae50ad1c48e3c9c27cfb24a6fac13db7b82e5697544075ddd292"
        : metadata("ruyisdk/ruyi", version, t).assets.find(
            (a: any) => a.name === name,
          )?.digest;
    assert.match(digest, /^sha256:[a-f0-9]{64}$/);
    const url =
      "https://github.com/ruyisdk/ruyi/releases/download/" +
      version +
      "/" +
      name;
    report.ruyi = { version, url, expected: digest };
    fetch(url, join(cache, name), digest.slice(7));
    fs.mkdirSync(folder);
    fs.mkdirSync(join(dir, "bin"));
    binary = join(dir, "bin", "ruyi");
    fs.copyFileSync(join(cache, name), binary);
    fs.chmodSync(binary, 0o755);
    report.ruyi.sha256 = hash(binary);
    assert.equal("sha256:" + report.ruyi.sha256, digest);
    const actual = run(binary, ["--version"]).stdout.trim();
    report.ruyi.actual = actual;
    assert.ok(actual.split(/\s+/).includes(version), "Ruyi CLI 版本不匹配");
    run(binary, ["telemetry", "optout"]);
    run(binary, ["update"]);
    run(binary, ["--porcelain", "repo", "list"], dir, false);
    // Preserve stdout/stderr and exit status. Only the extension receives this path.
    fs.writeFileSync(
      ruyi,
      `#!/usr/bin/python3
import os, sys, json, subprocess, time
exe = ${JSON.stringify(binary)}
trace = ${JSON.stringify(calls)}
args = sys.argv[1:]
parent = os.readlink('/proc/%d/exe' % os.getppid())
start = time.time()
capture = ${["ui", "offline", "recovery"].includes(report.mode) ? JSON.stringify(report.out) : "None"}
op = next((x for x in args if x in ('install', 'update')), None)
# Only the first recovery attempt uses a closed proxy. Never synthesize CLI output.
outage = bool(capture and op == 'install' and os.path.isfile(os.path.join(capture, 'deny-download')))
if outage:
    for key in ('HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy'):
        os.environ[key]='http://127.0.0.1:1'
    os.environ['no_proxy']=os.environ['NO_PROXY']=''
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
            r.parent.endsWith("/code")
          : r.script === ctx.ruyi.replace(/\.exe$/, "")),
    ),
    "缺少插件调用指定 Ruyi list 的成功记录",
  );
}
