import { operations } from "./operations";
import vm from "node:vm";
import path from "node:path";
import ts from "typescript";
import assert from "node:assert/strict";
import { source } from "./reference";
import { finiteProgress } from "./contracts";
import { record, Trial, results } from "./records";
type Evidence = Trial["evidence"];
type Inject = Record<string, unknown>;
type Translate = (s: string, ...args: string[]) => string;
const compiled = new Map<string, vm.Script>();
// Only reviewed modules at the immutable upstream object ID. VM supplies a
// controllable clock and platform. It is not a sandbox for arbitrary JS.
export function load(file: string, modules: Inject, bindings: Inject = {}) {
  const filename = "src/" + file + ".ts";
  if (!compiled.has(filename)) {
    const output = ts.transpileModule(source(filename), {
      fileName: filename,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    });
    compiled.set(filename, new vm.Script(output.outputText, { filename }));
  }
  const api: Record<string, any> = {};
  compiled.get(filename)!.runInNewContext(
    {
      ...bindings,
      exports: api,
      require: (name: string) => {
        if (!Object.hasOwn(modules, name)) throw Error("未审核的依赖 " + name);
        return modules[name];
      },
    },
    { timeout: 2000, contextCodeGeneration: { strings: false, wasm: false } },
  );
  return api;
}
function news(e: Evidence, platform: "win32" | "linux" | "darwin") {
  const win = platform === "win32",
    p = win ? path.win32 : path.posix;
  const home = win ? "C:\\Users\\sample" : "/home/sample";
  const absolute = win ? "D:\\news\\cache" : "/cache/selected";
  const recordings: Record<string, unknown>[] = [];
  e.reads = recordings;
  for (const cwd of ["project-a", "project-b"])
    for (const input of [undefined, "", "./cached", "../news", absolute]) {
      const bindings = {
        process: {
          platform,
          cwd: () => p.join(home, cwd),
          env: { XDG_CACHE_HOME: input },
        },
      };
      const deps = {
        path: p,
        os: { homedir: () => home },
        "../common/logger": { logger: {} },
      };
      const helper = load("news/news.helper", deps, bindings);
      const news = load(
        "news/news.service",
        {
          ...deps,
          vscode: {},
          "../ruyi": {},
          "../common/helpers": {},
          "./news.helper": helper,
        },
        bindings,
      );
      const service = news.NewsService.getInstance();
      const root =
        input === absolute
          ? absolute
          : platform === "darwin"
            ? p.join(home, "Library", "Caches")
            : p.join(home, ".cache");
      const expected = p.join(root, "ruyi", "repos", "ruyisdk", "news");
      recordings.push({
        cwd,
        input: input ?? null,
        expected,
        directory: service.localNewsDir,
      });
      assert.equal(service.localNewsDir, expected);
      assert.ok(p.isAbsolute(service.localNewsDir));
      assert.ok(!service.localNewsDir.includes(cwd));
    }
}
const MiB = 1024 * 1024;
const curl = (total = "2M", received = "512k", speed = "256k") =>
  "25 " + total + " 25 " + received + " 0 0 0 0 0 0 0 " + speed;
// Same fields as PorcelainDownloadProgressV1, including the optional unknown total.
export const event = (
  received: number | undefined,
  total: number | null | undefined,
  request = 1,
  error: string | null = null,
) =>
  JSON.stringify({
    ty: "downloadprogress-v1",
    t: 1_800_000_000_000_000 + (received ?? 0),
    req_id: "req-" + request,
    done: error === null && received !== undefined && received === total,
    error,
    progress_bytes: received,
    total_bytes: total,
  });
export const fixtureIds = [
  "S021",
  "S028",
  "S029",
  "S030",
  "S031",
  "S032",
  "S035",
  "S036",
  "S040",
  "S041",
  "S047",
];
export async function fixtures(t: Translate, host?: string) {
  const layer = host ? "host-fixture" : "node-fixture";
  const rows: Trial[] = [];
  async function run(id: string, name: string, fn: (e: Evidence) => unknown) {
    rows.push(await record(id, name, layer, fn));
  }
  async function tracker(e: Evidence, version: string, name = "trace") {
    const output: { increment?: number; message?: string }[] = [];
    const trace: any[] = [];
    e[name] = { version, trace };
    let clock = 0;
    const api = load(
      "common/helpers",
      {
        vscode: { l10n: { t } },
        "../ruyi": { version: async () => version },
        "./curl.helper": load("common/curl.helper", {}),
        "./format.helper": load("common/format.helper", {}),
      },
      { Date: { now: () => clock } },
    );
    const [send, value] = await api.createProgressTracker({
      report: (data: (typeof output)[number]) => output.push(data),
    });
    return (ms: number, line: string) => {
      const count = output.length,
        previous = value();
      clock = ms;
      send(line);
      const messages = output.slice(count);
      const point = {
        ms,
        line,
        previous,
        current: value(),
        message: messages.map((x) => x.message).join("\n"),
        increment: messages.reduce((n, x) => n + (x.increment ?? 0), 0),
        reports: messages.length,
      };
      trace.push(point);
      return point;
    };
  }
  for (const os of ["linux", "darwin", "win32"] as const)
    await run("S021", os, (e) => news(e, os));
  for (const [total, size, speed] of [
    ["2M", "512k", "256k"],
    ["2m", "512K", "256K"],
    ["2.0M", "0.5M", "0.25m"],
  ]) {
    await run("S028", total + " " + size + " " + speed, async (e) => {
      const input = await tracker(e, "0.55.0");
      const first = input(2000, curl(total, size, speed)),
        second = input(2600, curl(total, size, "512k"));
      for (const [x, increment, velocity, eta] of [
        [first, 25, 256, 6],
        [second, 0, 512, 3],
      ] as const) {
        finiteProgress({ ...x, complete: false });
        assert.equal(x.current, 25);
        assert.equal(x.increment, increment);
        assert.equal(x.reports, 1);
        assert.equal(
          x.message,
          "Downloaded 512 KiB of 2 MiB (" +
            velocity +
            " KiB/s, " +
            eta +
            "s remaining)",
        );
      }
    });
  }
  const invalidLegacy: Record<string, string> = {
    字段缺失: "25 2M 25 512k",
    仅百分比: "25%",
    总量未知: curl("0"),
    速度为零: curl("2M", "1M", "0"),
    超出总量: curl("2M", "3M"),
    倒序: curl("2M", "256k"),
    损坏单位: curl("2F"),
  };
  for (const [name, line] of Object.entries(invalidLegacy))
    await run("S029", name, async (e) => {
      const input = await tracker(e, "0.55.0");
      const a = input(2000, curl()),
        b = input(3000, line),
        c = input(4000, curl("2M", "1536k")),
        d = input(5000, curl("2M", "2M"));
      assert.equal(a.current, 25);
      finiteProgress({ ...a, complete: false });
      finiteProgress({ ...b, complete: false });
      assert.equal(c.current, 75);
      assert.match(c.message, /1\.5 MiB of 2 MiB/);
      assert.equal(d.current, 100);
      assert.match(d.message, /2 MiB of 2 MiB/);
      finiteProgress({ ...d, complete: true });
    });
  for (const version of [
    "0.55.0",
    "0.56.0",
    "0.56.0-beta.20261217",
    "0.57.0",
  ]) {
    await run("S030", version, async (e) => {
      const input = await tracker(e, version),
        json = event(MiB, 4 * MiB);
      const legacy = version === "0.55.0";
      const ignored = input(1000, legacy ? json : curl());
      const point = input(2000, legacy ? curl() : json);
      assert.equal(ignored.reports, 0);
      assert.equal(ignored.current, 0);
      assert.equal(point.current, 25);
      assert.equal(point.increment, 25);
      assert.equal(
        point.message,
        legacy
          ? "Downloaded 512 KiB of 2 MiB (256 KiB/s, 6s remaining)"
          : "Downloaded 1 MiB of 4 MiB (512 KiB/s, 6s remaining)",
      );
    });
  }
  const invalidJSON: Record<string, string> = {
    零耗时: event(MiB, 4 * MiB),
    总量未知: event(MiB, null),
    缺失总量字段: event(MiB, undefined),
    总量为零: event(MiB, 0),
    缺少字节数: event(undefined, 4 * MiB),
    负值: event(-MiB, 4 * MiB),
    无关事件: '{"ty":"other"}',
    记录损坏: '{"ty":"downloadprogress-v1",',
    错误终态: event(MiB, 4 * MiB, 9, "aborted"),
    错误终态已收满字节: event(4 * MiB, 4 * MiB, 9, "aborted"),
  };
  for (const [name, line] of Object.entries(invalidJSON))
    await run("S031", name, async (e) => {
      const input = await tracker(e, "0.56.0");
      const a = input(name === "零耗时" ? 0 : 1000, line),
        b = input(2000, event(2 * MiB, 4 * MiB));
      finiteProgress({ ...a, complete: false });
      assert.doesNotMatch(a.message, /success|completed/i);
      if (["无关事件", "记录损坏"].includes(name)) assert.equal(a.reports, 0);
      finiteProgress({ ...b, complete: false });
      assert.equal(b.current, 50);
      assert.equal(b.increment, 50 - a.current);
      assert.equal(
        b.message,
        "Downloaded 2 MiB of 4 MiB (1 MiB/s, 2s remaining)",
      );
    });
  await run("S032", "两个独立安装", async (e) => {
    const a = await tracker(e, "0.56.0", "A"),
      b = await tracker(e, "0.56.0", "B");
    const points = [
      a(1000, event(1, 4)),
      b(2000, event(6, 8, 2)),
      b(3000, event(8, 8, 2)),
      a(4000, event(2, 4)),
      a(5000, event(4, 4)),
    ];
    assert.deepEqual(
      points.map((x) => x.current),
      [25, 75, 100, 50, 100],
    );
    assert.deepEqual(
      points.map((x) => x.increment),
      [25, 75, 25, 25, 50],
    );
  });
  await run("S032", "同一安装切换请求 · 需核实是否共用跟踪器", async (e) => {
    const input = await tracker(e, "0.56.0");
    const points = [
      input(1000, event(1, 4)),
      input(2000, event(4, 4)),
      input(3000, event(2, 16, 2)),
      input(4000, event(8, 16, 2)),
      input(5000, event(16, 16, 2)),
    ];
    finiteProgress({ ...points[2], complete: false });
    finiteProgress({ ...points[3], complete: false });
    assert.equal(points[4].current, 100);
  });
  await run("S032", "同一安装交错请求 · 需核实协议可达性", async (e) => {
    const input = await tracker(e, "0.56.0");
    const points = [
      input(1000, event(1, 4)),
      input(2000, event(2, 16, 2)),
      input(3000, event(4, 4)),
      input(4000, event(8, 16, 2)),
      input(5000, event(16, 16, 2)),
    ];
    points.forEach((point, i) =>
      finiteProgress({ ...point, complete: i === 4 }),
    );
    assert.equal(points[4].current, 100);
  });
  await operations(run, load, t, !!host);
  return results(
    rows,
    host
      ? "VS Code " + host + " · 测试扩展宿主"
      : "Node.js " + process.version + " · 本地模块",
  );
}
