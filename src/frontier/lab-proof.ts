import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { join, posix, resolve } from "node:path";
import { fetchRun } from "../accept/evidence";
import { repository } from "../author/evidence";
import { expectations } from "../ruyi";
import {
  inspectBatch,
  languages,
  entries,
  type MarkerTrial,
} from "./content-host-judge";
import {
  pinned,
  cacheSample,
  quotaTrace,
  recovered,
  type Target,
} from "./storage-judge";
import {
  capacity,
  checkMount,
  cliSHA,
  layout,
  service,
  spaceTrace,
  warming,
  rejectPhantom,
} from "./space-judge";

import { updateHost } from "./lab-update";

const folders = {
  S053: "update-host",
  S018: "content-host",
  S023: "shell-cli",
  X002: "storage",
  X003: "space",
} as const;
export type LabKind = keyof typeof folders;
type Row = { id: string; status: string; detail: string };
const digest = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
const sha = /^[a-f0-9]{64}$/;
const parse = (s: string): any[] =>
  s
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));

// Snapshot each file once. Never interpret paths, commands or logs supplied
// by an artifact as instructions, and never follow file or directory links.
function regular(path: string, dir: boolean) {
  const s = fs.lstatSync(path);
  assert.ok(
    (dir ? s.isDirectory() : s.isFile() && s.nlink === 1) &&
      fs.realpathSync(path) === resolve(path),
    "不接受链接或非预期文件",
  );
  return s;
}
function snapshot(root: string) {
  const files = new Map<string, Buffer>();
  let size = 0;
  const visit = (path: string, prefix: string) => {
    regular(path, true);
    for (const name of fs.readdirSync(path)) {
      assert.match(name, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/);
      const f = join(path, name);
      if (fs.lstatSync(f).isDirectory()) {
        assert.ok(prefix.split("/").length < 3);
        visit(f, prefix + name + "/");
      } else {
        const s = regular(f, false);
        size += s.size;
        assert.ok(
          s.size > 0 && size <= 64 * 1024 * 1024 && files.size < 64,
          "实验文件异常",
        );
        const bytes = fs.readFileSync(f);
        assert.equal(bytes.length, s.size);
        files.set(prefix + name, bytes);
      }
    }
  };
  visit(root, "");
  return files;
}

class Evidence {
  private seen = new Set<string>();
  constructor(
    readonly files: ReadonlyMap<string, Buffer>,
    readonly prefix: string,
  ) {}
  bytes(name: string) {
    const path = this.prefix + "/" + name;
    const b = this.files.get(path);
    assert.ok(b?.length, "缺少实验原件 " + name);
    this.seen.add(path);
    return b;
  }
  text(name: string) {
    return this.bytes(name).toString("utf8");
  }
  json(name: string) {
    return JSON.parse(this.text(name));
  }
  lines(name: string) {
    return parse(this.text(name));
  }
  seal() {
    const paths = [...this.files.keys()].sort();
    assert.deepEqual([...this.seen].sort(), paths, "出现未核验的文件");
    return digest(
      JSON.stringify(paths.map((p) => [p, digest(this.files.get(p)!)])),
    );
  }
}

// These hashes identify the reviewed beta.1 content payload, independent of
// the UI screenshots and of any local Git clone or network connection.
const scripts = {
  board: [
    "23275a72e894fe89af776b5d600ced1e9fb2c0404ddf7aa07c6cfd2f1623099a",
    "src/board-docs/board-docs-webview.provider.ts",
    "6c5c477effbe941b38f5f03c96558ccaa50d533e9f5e19a77426c79ac7578705",
  ],
  home: [
    "7c234648437bc05f6d05ec2465bfc9ac4fe27ae1831150e8c23722bde4ac6250",
    "src/home/home-webview.provider.ts",
    "f46514c9b2cfba3d50f4a30c90277e10addb026d97577995fdebfca6a3f53c3a",
  ],
  news: [
    "5e5651b6e5ef16891aceeb311e96ffb6bc2ebfc8249f305b630cd7489f009ce4",
    "src/news/news-webview.provider.ts",
    "9f519c8a1bfbf605141eb611fa17ae5de50b563bf8a8b9b7e15e49c289a86ab0",
  ],
};
function notice(d: Evidence, r: any): Row[] {
  assert.deepEqual(
    [r.schema, r.attempt, r.host, r.source],
    [1, "1", "1.149.0", "b4c2e41986f11ec2824f10dd62154e07a3a31f66"],
  );
  assert.match(r.session, /^[0-9a-f]{12}$/);
  assert.match(r.langpack, /^ms-ceintl\.vscode-language-pack-zh-hans@[\d.]+$/i);
  assert.equal(r.hostAttempts.at(-1).state, "resolved");
  assert.equal(r.hostAttempts.at(-1).version, r.host);
  const rows: MarkerTrial[] = [],
    failures: string[] = [],
    starts: any[] = [];
  for (const lang of languages) {
    const report = d.json(lang + ".json");
    assert.deepEqual(
      [report.session, report.locale, report.version, report.failures],
      [r.session, lang, r.host, []],
    );
    if (r.starts) {
      for (const start of ["1", "2"]) {
        const file = lang + "-start-" + start + ".json";
        const first = d.json(file);
        assert.deepEqual(
          [
            first.session,
            first.locale,
            first.version,
            first.start,
            first.failures,
          ],
          [r.session, lang, r.host, start, []],
        );
        starts.push({
          file,
          locale: lang,
          language: first.language,
          version: r.host,
          restartForLanguage: first.restartForLanguage,
          observations: first.rows.length,
        });
        if (first.restartForLanguage) {
          assert.deepEqual(
            [lang, start, first.language, first.rows],
            ["zh-cn", "1", "en", []],
          );
          continue;
        }
        assert.equal(first.restartForLanguage, false);
        assert.deepEqual(first, report);
        break;
      }
    }
    if (report.language !== lang) {
      assert.deepEqual(
        [r.starts, lang, report.language, report.rows],
        [undefined, "zh-cn", "en", []],
      );
      failures.push(
        "zh-cn 启动 test-electron失败 1，请查阅本次日志和分语言记录",
        "zh-cn 无法验证本轮结果 实际宿主、语言或批次不匹配",
      );
      continue;
    }
    assert.deepEqual(
      report.rows.map((row: any) => row.entry),
      [...entries],
    );
    for (const row of report.rows as MarkerTrial[]) {
      assert.equal(row.locale, lang);
      assert.equal(
        row.marker,
        "S018 " + lang + " " + row.entry + " " + r.session,
      );
      const [script, path, blob] = scripts[row.entry];
      const messages =
        lang === "en"
          ? {
              "l10n/bundle.l10n.json":
                "d9ddbbce0ad74a92787333d12d8d37593d6167937493e645e30dbbfad9ea4831",
            }
          : {
              "l10n/bundle.l10n.zh-cn.json":
                "deecb650ddb6b648b28bda8c208570db190baedd6ae65904fbf1be64d95eb4ed",
            };
      assert.equal(row.trial.proof.script, script);
      assert.deepEqual((row.trial.proof as any).blobs, {
        [path]: blob,
        ...messages,
        ...(row.entry === "news"
          ? {
              "src/news/news-reader.view.ts":
                "4778e1ddf502ab5f52dd8aeca113eec5503d2490ad34118ae7b4bb9383152b19",
            }
          : {}),
      });
      for (const [stage, image] of [
        ["before", row.before],
        ["error", row.after],
      ] as const) {
        assert.equal(image.file, lang + "-" + row.entry + "-" + stage + ".png");
        const png = d.bytes(image.file);
        assert.ok(
          png.length > 1000 &&
            png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
            png.subarray(-8).toString("hex") === "49454e44ae426082",
        );
        assert.equal(digest(png), image.sha256);
      }
      rows.push(row);
    }
  }
  if (r.starts) assert.deepEqual(r.starts, starts);
  const judged = inspectBatch(rows, failures);
  for (const [k, v] of Object.entries(judged)) assert.deepEqual(r[k], v);
  const counted = judged.counts;
  const reason = failures.length
    ? "中文请求实际启动为英文，中文 3 项无业务观察"
    : starts.some((x) => x.restartForLanguage)
      ? "中文首次启动为英文，重启后按中文宿主记录"
      : "已核对分语言观察";
  return [
    {
      id: "S018",
      status: judged.status,
      detail:
        "真实 VS Code 宿主，受控剪贴板与错误转呈，非 VSIX。" +
        counted.passed +
        "/6 通过，" +
        reason +
        "。",
    },
  ];
}

const list = (name: string) => ["--porcelain", "list", "--name-contains", name];
const install = (t: Target, fetch = false) => [
  "--porcelain",
  "install",
  ...(fetch ? ["--fetch-only"] : []),
  t.spec,
];
const archive = (t: Target) => ({ size: t.bytes, sha: t.sha });
function commands(log: any[], root: string, exe = root + "/bin/ruyi") {
  let i = 0;
  const next = (args: string[], exit = 0, file = exe) => {
    const row = log[i++];
    assert.ok(row, "缺少原始调用");
    assert.deepEqual(
      [row.cwd, row.file, row.args, row.exit, row.signal, row.error],
      [root, file, args, exit, null, undefined],
    );
    if (row.pid !== undefined)
      assert.ok(
        Number.isSafeInteger(row.pid) && row.pid > 1 && row.start <= row.end,
      );
    return row;
  };
  return {
    next,
    take: () => log[i++],
    done: () => assert.equal(i, log.length, "发现未核对的调用"),
  };
}
const repoArgs = ["--porcelain", "repo", "list"];
function cli(d: Evidence, r: any, folder = "") {
  assert.deepEqual(
    [
      r.mode,
      r.backend,
      r.ruyi.version,
      r.ruyi.source,
      r.ruyi.expected,
      r.ruyi.sha256,
    ],
    ["cli", "real", "0.55.0", "github", "sha256:" + cliSHA, cliSHA],
  );
  assert.equal(
    r.ruyi.url,
    "https://github.com/ruyisdk/ruyi/releases/download/0.55.0/ruyi-0.55.0.amd64",
  );
  const log = d.lines(folder + (r.id === "S023" ? "raw.log" : "setup.jsonl"));
  const root = log[0].cwd as string;
  assert.match(
    root,
    r.id === "S023"
      ? /^\/tmp\/p3-shell-cli-[a-zA-Z0-9]{6}$/
      : /^\/tmp\/p3-storage-[a-zA-Z0-9]{6}$/,
  );
  const c = commands(log, root);
  if (log[0].file === "curl" || log[0].file === "/usr/bin/curl") {
    const curl = c.take();
    assert.equal(curl.cwd, root);
    assert.deepEqual(
      [curl.exit, curl.signal, curl.args.at(-1)],
      [0, null, r.ruyi.url],
    );
  }
  assert.equal(c.next(["--version"]).stdout.trim(), r.ruyi.actual);
  assert.match(r.ruyi.actual, /^Ruyi 0\.55\.0\s+Running on linux\/x86_64\./);
  c.next(["telemetry", "optout"]);
  c.next(["update"]);
  const repos = parse(c.next(repoArgs).stdout);
  assert.equal(repos.length, 1);
  const repo = repos[0];
  assert.deepEqual(
    [repo.ty, repo.id, repo.active, repo.remote, repo.branch, repo.local_path],
    [
      "repoentry-v1",
      "ruyisdk",
      true,
      "https://github.com/ruyisdk/packages-index.git",
      "main",
      null,
    ],
  );
  const output = [c.next(list("wlink")).stdout, c.next(list("qemu")).stdout]
    .join("")
    .trim();
  assert.equal(d.text(folder + "preflight.jsonl").trim(), output);
  assert.deepEqual(r.preflight, expectations(output));
  const rows = parse(output);
  return { root, c, repo, rows };
}

function shell(d: Evidence, r: any): Row[] {
  const { root, c } = cli(d, r);
  const cc = "gnu-plct-rv64ilp32-elf",
    tool = "riscv64-plct-elf-gcc";
  assert.equal(r.compiler, cc);
  c.next(["install", cc]);
  assert.equal(r.rows.length, 6);
  const corrected = r.rows[0].activation !== undefined;
  let index = 0,
    bashOK = 0,
    dashFault = 0;
  const hashes = new Set<string>();
  for (const profile of ["构建 环境", "构建环境", "seed"]) {
    c.next(["venv", "--without-sysroot", "-t", cc, "generic", profile]);
    const home = root + "/" + profile,
      script = home + "/bin/ruyi-activate",
      compiler = home + "/bin/" + tool;
    const sameScript = r.rows[index].sha256;
    assert.match(sameScript, sha);
    hashes.add(sameScript);
    for (const bash of [true, false]) {
      const row = r.rows[index++],
        sh = bash ? "/bin/bash" : "/bin/sh";
      assert.deepEqual(
        [
          row.profile,
          row.shell,
          row.actualShell,
          row.cc,
          row.script,
          row.sha256,
        ],
        [
          profile,
          sh,
          bash ? "/usr/bin/bash" : "/usr/bin/dash",
          compiler,
          script,
          sameScript,
        ],
      );
      const activate = '. "$1"';
      const probe =
        activate +
        " && printenv " +
        (corrected ? "RUYI_VENV" : "RUYI_ACTIVATE_SCRIPT") +
        ' && command -v "$2" && "$2" -dumpmachine';
      const first = corrected
        ? c.next(["-c", activate, "probe", script], bash ? 0 : 2, sh)
        : null;
      if (first) {
        assert.deepEqual(row.activation, {
          exit: first.exit,
          stdout: first.stdout,
          stderr: first.stderr,
        });
        assert.equal(row.compilerProbe, first.exit === 0);
        assert.match(
          row.scriptHeader,
          /^# This file must be used with "source bin\/ruyi-activate" \*from bash\*$/,
        );
        assert.ok(
          Number.isInteger(row.venvExportLine) && row.venvExportLine > 0,
        );
      } else assert.ok(!("activation" in row) && !("compilerProbe" in row));
      const result =
        first && first.exit !== 0
          ? first
          : c.next(
              ["-c", probe, "probe", script, tool],
              bash ? (corrected ? 0 : 1) : 2,
              sh,
            );
      assert.deepEqual(
        [row.exit, row.stdout, row.stderr],
        [result.exit, result.stdout, result.stderr],
      );
      if (!bash) {
        assert.deepEqual(
          [
            row.status,
            row.active,
            row.stdout,
            row.line,
            row.sourceLine,
            row.badFunction,
          ],
          ["failed", "", "", 10, "ruyi-deactivate () {", true],
        );
        assert.equal(
          result.stderr,
          "probe: 10: " + script + ": Syntax error: Bad function name\n",
        );
        dashFault++;
      } else if (corrected) {
        assert.deepEqual(
          [first.stdout, first.stderr, result.stdout, result.stderr],
          ["", "", home + "\n" + compiler + "\nriscv64-plct-elf\n", ""],
        );
        assert.deepEqual(
          [
            row.status,
            row.active,
            row.resolved,
            row.target,
            row.line,
            row.badFunction,
          ],
          ["passed", home, compiler, "riscv64-plct-elf", null, false],
        );
        bashOK++;
      } else {
        assert.deepEqual(
          [
            row.status,
            row.line,
            row.stdout,
            row.stderr,
            row.active,
            row.badFunction,
          ],
          ["failed", null, "", "", "", false],
        );
      }
    }
  }
  c.done();
  assert.equal(hashes.size, 3);
  assert.equal(r.reproducedOutsidePlugin, bashOK === 3 && dashFault === 3);
  assert.equal(r.status, "failed");
  return [
    {
      id: "S023",
      status: r.status,
      detail: corrected
        ? "独立 CLI 复验。脚本注明 Bash，3 种路径均激活并确认 GCC 目标。dash 3/3 在 ruyi-deactivate 处报 Bad function name，不依赖插件。"
        : "初次独立 CLI 记录 6 项失败。Bash 3 项观察器误读 RUYI_ACTIVATE_SCRIPT，无法据此判定激活。dash 3 项报告 Bad function name。",
    },
  ];
}

type Log = ReturnType<typeof commands>;
function download(event: any, root: string, t: Target) {
  const msgs = parse(event.stderr);
  const request = msgs.find((m) => m.ty === "downloadrequest-v1");
  const dest = root + "/home/.cache/ruyi/distfiles/" + t.file;
  assert.equal(request.dest_path, dest);
  assert.ok(
    request.req_id &&
      request.url.startsWith("https://") &&
      request.url.endsWith("/" + t.file),
  );
  const progress = msgs.filter(
    (m) => m.ty === "downloadprogress-v1" && m.req_id === request.req_id,
  );
  const last = progress.at(-1);
  assert.ok(
    last.done === true &&
      last.error === null &&
      last.progress_bytes === t.bytes,
  );
  return dest;
}
function preheat(d: Evidence, prefix: string, root: string, t: Target) {
  const feed = commands(d.lines(prefix + "seed.jsonl"), root);
  assert.deepEqual(pinned(parse(feed.next(list(t.name)).stdout), "wlink"), t);
  const file = download(feed.next(install(t, true)), root, t);
  feed.done();
  return { file, archive: archive(t) };
}

function query(
  c: Log,
  t: Target,
  state: any,
  installed: boolean,
  size?: number | null,
) {
  const rows = parse(c.next(list(t.name)).stdout);
  assert.deepEqual(pinned(rows, t.name), t);
  const versions = rows.find(
    (r) =>
      r.ty === "pkglistoutput-v1" &&
      r.category === t.category &&
      r.name === t.name,
  ).vers;
  assert.ok(versions.every((v: any) => typeof v.is_installed === "boolean"));
  const actual = versions
    .filter((v: any) => v.is_installed)
    .map((v: any) => v.semver);
  assert.deepEqual(actual, installed ? [t.version] : []);
  assert.deepEqual(state.installed, actual);
  assert.equal(state.executable, installed);
  if (size === undefined) {
    assert.deepEqual(state.target, t);
    return;
  }
  const v = versions.find((v: any) => v.semver === t.version);
  const files = v.pm.distfiles.map((f: any) => ({
    name: f.name,
    expected: f.size,
    actual: f.name === t.file ? size : null,
  }));
  const all = files.every((f: any) => f.actual === f.expected);
  assert.deepEqual(state.files, files);
  assert.deepEqual(
    [state.downloaded, state.hostPresent, state.allPresent, v.is_downloaded],
    [all, size === t.bytes, all, all],
  );
}

function sized(file: any, max = 64 * 1024 * 1024) {
  assert.ok(
    Number.isSafeInteger(file.size) && file.size > 0 && file.size <= max,
  );
  assert.match(file.sha, sha);
}
function truncated(before: any, actual: any) {
  sized(before);
  sized(actual);
  assert.ok(actual.size < before.size && actual.sha !== before.sha);
}
function killed(raw: any, root: string, t: Target, a: any) {
  const { stdout, stderr, ...record } = raw;
  assert.deepEqual(record, a.attempt);
  assert.deepEqual(
    [record.binary, record.args, record.exit, record.signal],
    [root + "/bin/ruyi", install(t), null, "SIGKILL"],
  );
  const s = record.sample;
  assert.ok(
    record.start < s.at &&
      s.at <= record.end &&
      Number.isSafeInteger(record.pid) &&
      record.pid > 1,
  );
  const m = /^(\d+) \(ruyi\) [RSD] (\d+) (\d+) (\d+)$/.exec(s.proc);
  assert.ok(
    m &&
      +m[2] > 1 &&
      +m[2] !== record.pid &&
      [m[1], m[3], m[4]].every((n) => +n === record.pid),
  );
  const log = parse(stderr);
  const i = log.findIndex(
    (x) => x.ty === "downloadrequest-v1" && x.req_id === s.request,
  );
  assert.ok(i >= 0);
  assert.equal(
    log[i].dest_path,
    root + "/X002-4/home/.cache/ruyi/distfiles/" + t.file,
  );
  assert.ok(
    log
      .slice(i + 1)
      .some(
        (x) =>
          x.progress_bytes === s.bytes && cacheSample(x, s.request, t, s.disk),
      ),
  );
  assert.ok(!log.some((x) => x.req_id === s.request && x.done === true));
  assert.ok(a.truncated.size >= s.disk);
}
function storage(d: Evidence, r: any): Row[] {
  assert.deepEqual(
    [r.status, r.cleaned, r.reason, r.seedError],
    ["passed", true, "", ""],
  );
  const folder = posix.basename(r.out) + "/";
  assert.match(folder, /^proof-[a-zA-Z0-9]{6}\/$/);
  assert.deepEqual(
    [r.seed, r.setup],
    [folder + "seed.jsonl", folder + "setup.jsonl"],
  );
  assert.ok(d.bytes("results.json").equals(d.bytes(folder + "results.json")));
  const { root, c: setup, rows } = cli(d, r, folder);
  setup.done();
  preheat(d, folder, root, pinned(rows, "wlink"));
  const ids = ["X002-1", "X002-2", "X002-3", "X002-4"];
  assert.deepEqual(
    r.rows.map((v: any) => v.id),
    ids,
  );
  return r.rows.map(({ id, log, status, reason, actual: a }: any): Row => {
    assert.deepEqual(
      [log, status, reason],
      [folder + id + ".jsonl", "passed", ""],
    );
    const dir = root + "/" + id;
    const original = d.lines(log),
      c = commands(original, dir, root + "/bin/ruyi");
    const t = pinned(
      rows,
      id === "X002-4" ? "qemu-user-riscv-upstream" : "wlink",
    );
    assert.deepEqual(a.target, t);
    query(c, t, a.before, false, null);
    assert.deepEqual(a.before.partial, []);
    assert.ok(
      original.every(
        (l) =>
          Date.parse(a.started) <= l.start &&
          l.start <= l.end &&
          l.end <= Date.parse(a.ended),
      ),
    );
    if (id === "X002-2") {
      truncated(a.pristine, a.truncated);
      const failure = c.next(list(t.name), 1);
      assert.match(failure.stderr, /TOMLDecodeError: Unterminated string/);
      assert.deepEqual(a.attempt, {
        pid: failure.pid,
        exit: failure.exit,
        diagnostic: true,
      });
      assert.deepEqual(a.pristine, a.restored);
      query(c, t, a.after, false, null);
      assert.deepEqual(a.retry, { pid: original.at(-1).pid, exit: 0 });
      assert.deepEqual(a.before, a.after);
      c.done();
      return {
        id,
        status,
        detail:
          "截断官方 TOML 清单副本后查询返回解码错误。恢复原始字节与 SHA-256 后，查询结果与故障前一致。",
      };
    }
    let detail = "";
    if (id === "X002-1") {
      assert.deepEqual(a.pristine, archive(t));
      const fail = c.next(install(t), 1);
      assert.deepEqual(
        [a.attempt.exit, a.attempt.pid, a.attempt.trace],
        [fail.exit, fail.pid, "X002-1-limit.log"],
      );
      assert.match(
        a.attempt.script,
        /\/usr\/bin\/prlimit --fsize=65536:65536 -- \/usr\/bin\/tar/,
      );
      const kernel = quotaTrace(
        d.text(folder + "X002-1-limit.log"),
        dir + "/home/.local/share/ruyi/binaries/x86_64",
      );
      assert.deepEqual(a.limit, kernel);
      query(c, t, a.interrupted, false, t.bytes);
      detail =
        "系统 tar 写入触发 64 KiB 文件上限 EFBIG，解除限制后安装通过。此项未模拟磁盘写满。";
    } else {
      truncated(archive(t), a.truncated);
      if (id === "X002-3") {
        assert.deepEqual(a.pristine, archive(t));
        assert.deepEqual(
          [a.attempt.original, a.attempt.remaining],
          [t.bytes, a.truncated.size],
        );
        assert.equal(a.truncated.size, Math.floor(t.bytes / 2));
        detail =
          "截断缓存归档至 " +
          a.truncated.size +
          " 字节，重新下载、摘要校验与安装通过。";
      } else {
        killed(c.take(), root, t, a);
        detail =
          "下载中 SIGKILL，残留 " +
          a.truncated.size +
          "/" +
          t.bytes +
          " 字节。重新下载与安装通过，";
      }
      query(c, t, a.interrupted, false, a.truncated.size);
      const retry = c.next(install(t, true));
      assert.deepEqual(a.fetch, {
        pid: retry.pid,
        exit: retry.exit,
        download: true,
      });
      download(retry, dir, t);
      query(c, t, a.afterFetch, false, t.bytes);
      if (id === "X002-4") assert.notEqual(a.attempt.pid, retry.pid);
    }
    const success = c.next(install(t));
    assert.deepEqual(a.retry, { pid: success.pid, exit: 0 });
    query(c, t, a.after, true, t.bytes);
    c.done();
    assert.ok(
      recovered(
        t,
        a.verified,
        a.after.installed,
        a.after.executable && a.x64 === true,
      ),
    );
    sized(a.executable);
    const left = a.interrupted.partial as string[];
    assert.deepEqual(a.after.partial, left);
    if (a.afterFetch) assert.deepEqual(a.afterFetch.partial, left);
    if (id === "X002-4") {
      assert.equal(left.length, 1);
      assert.match(left[0], /^\.ruyi-tmp[\w-]+$/);
      detail += "重试后仍有 " + left[0] + " 目录。实验结束时已清理隔离区。";
    } else assert.deepEqual(left, []);
    return { id, status, detail };
  });
}

function space(d: Evidence, r: any): Row[] {
  const { root, c, repo, rows } = cli(d, r);
  const t = pinned(rows, "wlink"),
    a = r.actual;
  const { binary, mount, unit } = layout(root);
  const pkg = "wlink-" + t.version,
    exe = mount + "/" + pkg + "/bin/wlink";
  assert.deepEqual([r.scope, r.cleaned], ["lab", true]);
  assert.deepEqual(parse(c.next(repoArgs).stdout), [repo]);
  assert.deepEqual(repo, a.repository);
  assert.deepEqual(preheat(d, "", root, t), a.seed);
  query(c, t, a.before, false);
  assert.equal(a.before.exe, exe);
  const row = (detail: string, status = "blocked") => {
    assert.equal(r.status, status);
    return [{ id: "X003", status, detail }];
  };
  if (!a.preflight) {
    c.done();
    assert.deepEqual(a.before.entries, [pkg]);
    assert.match(r.reason, /预热只能下载，不能完成安装/);
    assert.ok(
      !a.original &&
        !a.launch &&
        !a.limited &&
        !a.fault &&
        !a.retry &&
        !a.after,
    );
    return row(
      "预热留下版本目录，无已安装标志或目标程序，隔离检查在启动单元前阻塞。未触发 ENOSPC。",
    );
  }
  assert.deepEqual(a.preflight, warming(root));
  assert.deepEqual(a.before.entries, []);
  const inspect = c.take();
  c.done();
  assert.deepEqual(
    [
      inspect.file,
      inspect.cwd,
      inspect.exit,
      inspect.signal,
      inspect.args.slice(0, 3),
      inspect.args.at(-1),
    ],
    ["/usr/bin/python3", root, 0, null, ["-I", "-B", "-c"], a.seed.file],
  );
  assert.match(inspect.args[3], /tar\.extractfile\(m\)/);
  assert.deepEqual(JSON.parse(inspect.stdout), a.expected);
  sized(a.expected, 16 * 1024 * 1024);
  assert.ok(a.expected.size > capacity);
  const h = a.original;
  assert.equal(h.root, root);
  assert.deepEqual(h, a.restored);
  assert.match(h.ns, /^mnt:\[\d+\]$/);
  const logs = d.lines("launch.jsonl");
  assert.equal(logs.length, 1);
  const launcher = logs[0];
  const args = service(
    root,
    h.uid,
    h.gid,
    launcher.args.at(-3),
    launcher.args.at(-2),
  );
  const legacy = r.run === "51955939700";
  const cmd = commands(logs, root);
  cmd.next(
    legacy ? args.filter((x) => x !== "--property=MountFlags=private") : args,
    a.launch.exit,
    "/usr/bin/sudo",
  );
  assert.equal(launcher.pid, a.launch.pid);
  assert.ok(launcher.stderr.includes(unit));
  const u = d.json("unit.json");
  assert.deepEqual(a.limited, u);
  if (legacy) {
    assert.deepEqual(u, {
      error: "Error: 临时文件系统类型、隔离或安全标志不符",
    });
    assert.ok(launcher.stderr.includes("临时文件系统类型、隔离或安全标志不符"));
    assert.ok(a.launch.exit !== 0 && !a.fault && !a.retry && !a.after);
    assert.match(r.reason, /私有单元未完成隔离校验/);
    return row(
      "隔离预热完成，私有单元未通过挂载类型或安全标志校验。未执行受限安装，未触发 ENOSPC。",
    );
  }
  assert.deepEqual([a.launch.exit, u.complete, u.error], [0, true, undefined]);
  for (const v of [u.initial, u.atInstall, u.atQuery, u.final]) {
    // The receipt retains the kernel mountinfo line. Extract actual owner,
    // group, mode and capacity from it, independent of the unit process uid.
    const parts = String(v.mountinfo).split(" - ");
    assert.equal(parts.length, 2);
    const options = parts[1].split(" ")[2].split(",");
    const one = (name: string) => {
      const values = options.filter((x) => x.startsWith(name + "="));
      assert.equal(values.length, 1);
      return values[0].slice(name.length + 1);
    };
    assert.equal(one("size"), capacity / 1024 + "k");
    assert.equal(one("mode"), v.mode.toString(8));
    assert.equal(parts[0].split(" ")[2], "0:" + v.dev);
    const checked = checkMount(h, {
      ...v,
      owner: Number(one("uid")),
      group: Number(one("gid")),
      status: v.privileges.join("\n"),
    });
    assert.deepEqual(checked, v);
    assert.deepEqual(
      [v.dev, v.ns, v.ino],
      [u.initial.dev, u.initial.ns, u.initial.ino],
    );
  }
  assert.equal(u.initial.free, capacity);
  const records = d.lines("limited.jsonl");
  assert.ok(
    records.every((x) => x.start >= launcher.start && x.end <= launcher.end),
  );
  assert.ok(records.every((x, i) => !i || records[i - 1].end <= x.start));
  const limited = commands(records, root);
  query(limited, t, u.before, false);
  assert.deepEqual(u.before, a.before);
  const trace = limited.next(
    [
      "-f",
      "-qq",
      "-ttt",
      "-s",
      "0",
      "-yy",
      "-e",
      "trace=execve,write,writev,pwrite64,pwritev",
      "-o",
      root + "/kernel.strace",
      "--",
      binary,
      ...install(t),
    ],
    u.attempt.exit,
    "/usr/bin/strace",
  );
  assert.equal(trace.pid, u.attempt.pid);
  assert.deepEqual(a.fault, spaceTrace(root, d.text("kernel.strace")));
  const at = Number(a.fault.line.trim().split(/\s+/)[1]) * 1000;
  assert.ok(trace.start <= at && at <= trace.end + 1);
  query(limited, t, u.after, false);
  limited.done();
  assert.equal(u.after.exe, exe);
  rejectPhantom(u.attempt.exit, u.after);
  const recovery = commands(d.lines("recovery.jsonl"), root);
  const retry = recovery.next(install(t));
  assert.deepEqual(a.retry, { exit: 0, pid: retry.pid });
  assert.ok(launcher.end <= retry.start);
  query(recovery, t, a.after, true);
  recovery.done();
  assert.deepEqual(
    [a.after.exe, a.after.entries, a.x64, a.canExecute],
    [exe, [pkg], true, true],
  );
  for (const check of [a.archive, u.archive, u.finalArchive, a.finalArchive])
    assert.deepEqual(check, archive(t));
  assert.deepEqual(a.file, a.expected);
  assert.equal(r.reason, "");
  return row(
    "真实 Ruyi CLI 在私有 128 KiB tmpfs 安装 wlink，内核报告 ENOSPC。单元内确认无错误安装标志，恢复空间后同配置重试通过，二进制摘要相符。",
    "passed",
  );
}

function requested(run: string, kind: LabKind) {
  assert.match(run, /^[1-9]\d{7,15}$/);
  assert.ok(Object.hasOwn(folders, kind), "未知实验类型");
}
export function verifyLab(
  ctx: any,
  kind: LabKind,
  files: ReadonlyMap<string, Buffer>,
) {
  requested(ctx.run, kind);
  assert.deepEqual([ctx.workflow, ctx.repository], ["p3-replay", repository]);
  assert.match(ctx.commit, /^[a-f0-9]{40}$/);
  assert.match(
    ctx.title,
    new RegExp("^P3 verify lab " + kind + " [a-f0-9]{16}-" + ctx.commit + "$"),
  );
  const d = new Evidence(files, folders[kind]);
  const r = d.json("results.json");
  assert.deepEqual(
    [r.run, r.id, r.commit, r.platform, r.arch],
    [ctx.run, kind, ctx.commit, "linux", "x64"],
  );
  const rows = {
    S018: notice,
    S023: shell,
    S053: updateHost,
    X002: storage,
    X003: space,
  }[kind](d, r);
  assert.equal(
    ctx.conclusion,
    rows.every((item) => item.status === "passed") ? "success" : "failure",
  );
  return {
    run: String(ctx.run),
    kind,
    commit: String(ctx.commit),
    conclusion: String(ctx.conclusion),
    files: files.size,
    sha256: d.seal(),
    rows,
  };
}

export async function labProof(run: string, kind: LabKind, offline = true) {
  requested(run, kind);
  const root = join("reports", "p3-actions", run);
  if (offline) {
    regular(root, true);
    regular(join(root, "context.json"), false);
  }
  const { ctx, fetch } = await fetchRun(run, "p3-replay", offline);
  const artifact = "p3-lab-" + kind;
  await fetch(artifact);
  return verifyLab(ctx, kind, snapshot(join(root, artifact)));
}
