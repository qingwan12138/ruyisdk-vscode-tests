import fs from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { networkInterfaces } from "node:os";
import { join, relative, resolve } from "node:path";
import { need } from "../reach/judge";
import { stableDigest } from "../reach/environment";
import { hash } from "../target";
import { manifest } from "./index-fault-judge";
import { localDirectory } from "./venv-files";
import { pinned, type Target } from "./storage-judge";
import {
  counter,
  durationMs,
  route,
  routedManifest,
  transfer,
} from "./duration-data-http";

const digest = (payload: Buffer) =>
  createHash("sha256").update(payload).digest("hex");
const prepared = (root: string) => join(root, "duration");
const dist = (root: string, t: Target) =>
  join(root, "home/.cache/ruyi/distfiles", t.file);
const archive = (root: string) => join(prepared(root), "official.archive");
const proof = "S039-prefetch.jsonl";

function owned(file: string) {
  const entry = fs.lstatSync(file);
  need(
    entry.isFile() &&
      entry.uid === process.getuid?.() &&
      entry.nlink === 1 &&
      fs.realpathSync(file) === file,
    "只允许当前任务的非链接独立文件",
  );
  return entry;
}
function isolated(root: string, binary: string, out: string) {
  need(
    process.platform === "linux" &&
      process.arch === "x64" &&
      process.getuid?.() &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      binary === join(root, "bin/ruyi") &&
      /^p1-ui-[A-Za-z0-9]{6}$/.test(relative(resolve("reports"), out)),
    "S039 需要 Linux x64 上独立的 Actions UI 运行目录和普通用户",
  );
  localDirectory(root);
  localDirectory(out);
  for (const [env, folder] of Object.entries({
    HOME: "",
    XDG_CACHE_HOME: ".cache",
    XDG_DATA_HOME: ".local/share",
    XDG_STATE_HOME: ".local/state",
    XDG_CONFIG_HOME: ".config",
    TMPDIR: "tmp",
  }))
    need(
      process.env[env] === localDirectory(join(root, "home", folder)),
      "S039 目录没有正确隔离 " + env,
    );
  owned(binary);
  need(hash(binary) === stableDigest, "S039 要求官方 Ruyi 0.55.0 Linux x86_64");
}
function cold(root: string, t: Target) {
  for (const path of [
    dist(root, t),
    join(
      root,
      "home/.local/share/ruyi/binaries/x86_64",
      t.name + "-" + t.version,
    ),
  ]) {
    let current = root;
    for (const name of relative(root, path).split("/")) {
      current = join(current, name);
      if (!fs.lstatSync(current, { throwIfNoEntry: false })) break;
      need(current !== path, "正式下载缓存或安装目录中已存在目标 " + name);
      localDirectory(current);
    }
  }
}
function source(root: string, t: Target) {
  const index = localDirectory(join(root, "home/.cache/ruyi/repos/ruyisdk"));
  const file = manifest(root, t.version);
  const path = relative(index, file);
  const git = (...args: string[]) =>
    execFileSync("git", ["--no-replace-objects", "-C", index, ...args], {
      timeout: 10_000,
      stdio: "pipe",
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        GIT_TERMINAL_PROMPT: "0",
        GIT_NO_LAZY_FETCH: "1",
      },
    });
  const revision = git("rev-parse", "HEAD").toString().trim();
  need(/^[0-9a-f]{40}$/.test(revision), "无法确认真实包索引的提交");
  const original = git("cat-file", "blob", revision + ":" + path);
  const stat = owned(file);
  need(
    stat.size === original.length &&
      original.length < 128 * 1024 &&
      fs.readFileSync(file).equals(original),
    "隔离清单与原始 Git 对象不一致",
  );
  return { file, path, revision, original, stat };
}
function rawRows(s: string) {
  return s
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export function prepareDuration(root: string, binary: string, out: string) {
  need(process.env.GITHUB_ACTIONS === "true", "S039 只在隔离 Actions 上预取");
  isolated(root, binary, out);
  const pool = prepared(root);
  fs.mkdirSync(pool, { mode: 0o700 });
  const data = join(pool, "data"),
    state = join(pool, "state");
  fs.mkdirSync(data);
  fs.mkdirSync(state);
  const log = join(out, proof);
  fs.writeFileSync(log, "", { flag: "wx" });
  function run(args: string[]) {
    const started = Date.now();
    const r = spawnSync(binary, args, {
      cwd: pool,
      encoding: "utf8",
      timeout: 150_000,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, XDG_DATA_HOME: data, XDG_STATE_HOME: state },
    });
    fs.appendFileSync(
      log,
      JSON.stringify({
        started,
        ended: Date.now(),
        binary,
        args,
        pid: r.pid,
        stdout: r.stdout,
        stderr: r.stderr,
        exit: r.status,
        error: r.error?.message,
        signal: r.signal,
        data,
        state,
        cache: process.env.XDG_CACHE_HOME,
      }) + "\n",
    );
    need(
      !r.error && r.status === 0 && !r.signal,
      "S039 官方 CLI 准备失败，详见 " + proof,
    );
    return r.stdout;
  }
  const repos = rawRows(run(["--porcelain", "repo", "list"])).filter(
    (r) => r.ty === "repoentry-v1",
  );
  need(
    repos.length === 1 &&
      repos[0].active === true &&
      repos[0].id === "ruyisdk" &&
      !repos[0].local_path &&
      !repos[0].is_system &&
      repos[0].remote === "https://github.com/ruyisdk/packages-index.git",
    "仅允许预热后的唯一官方软件源",
  );
  const rows = rawRows(
    run(["--porcelain", "list", "--name-contains", "wlink"]),
  );
  const target = pinned(rows, "wlink");
  const versions = rows.find(
    (r) =>
      r.ty === "pkglistoutput-v1" &&
      r.name === target.name &&
      r.category === target.category,
  ).vers;
  need(
    versions.every((v: any) => v.is_installed === false),
    "预取前出现已安装的 wlink",
  );
  const src = source(root, target);
  // Validate the exact host, digest and manifest format before any fetch or write.
  routedManifest(src.original, target, 12345);
  cold(root, target);
  run(["--porcelain", "install", "--fetch-only", target.spec]);
  const from = dist(root, target);
  const descriptor = owned(from);
  const archiveSha256 = hash(from);
  need(
    descriptor.size === target.bytes &&
      archiveSha256 === target.sha &&
      !fs.lstatSync(archive(root), { throwIfNoEntry: false }),
    "预取的真实归档不符合官方清单或暂存目录非空",
  );
  // This file did not exist before the single fetch-only call. Move it outside
  // the active cache. Never remove an existing user's download or installation.
  fs.renameSync(from, archive(root));
  const moved = owned(archive(root));
  need(
    moved.ino === descriptor.ino &&
      moved.dev === descriptor.dev &&
      hash(archive(root)) === archiveSha256,
    "暂存归档的文件身份或校验值发生变化",
  );
  cold(root, target);
  const setup = {
    target,
    revision: src.revision,
    manifestSha256: digest(src.original),
    archiveSha256,
    binarySha256: stableDigest,
    durationMs,
    proof,
  };
  fs.appendFileSync(
    log,
    JSON.stringify({ setup, cold: true, at: Date.now() }) + "\n",
  );
  return setup;
}

type Setup = ReturnType<typeof prepareDuration>;
type Mirror = ReturnType<typeof counter> & {
  revision: string;
  manifest: string;
  manifestSha256: string;
  activeSha256?: string;
  restoredSha256?: string;
  restoredAt?: number;
  restored?: boolean;
};

function rewrite(fd: number, bytes: Buffer) {
  let offset = 0;
  while (offset < bytes.length) {
    const n = fs.writeSync(fd, bytes, offset, bytes.length - offset, offset);
    need(n > 0, "覆写本次索引文件中断");
    offset += n;
  }
  fs.ftruncateSync(fd, bytes.length);
  fs.fsyncSync(fd);
}

async function withManifest(
  root: string,
  out: string,
  t: Target,
  src: ReturnType<typeof source>,
  m: Mirror,
  port: number,
  body: (url: string) => Promise<void>,
) {
  const { file, original, stat } = src;
  const active = routedManifest(original, t, port);
  fs.writeFileSync(join(out, "S039-official.toml"), original, { flag: "wx" });
  fs.writeFileSync(join(out, "S039-routed.toml"), active, { flag: "wx" });
  const fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW);
  const same = () =>
    [fs.fstatSync(fd), owned(file)].every(
      (s) => s.dev === stat.dev && s.ino === stat.ino && s.nlink === 1,
    );
  try {
    need(same() && fs.readFileSync(fd).equals(original), "原始索引文件已变动");
    try {
      rewrite(fd, active);
      m.activeSha256 = hash(file);
      need(same() && m.activeSha256 === digest(active), "无法验证限速地址写入");
      await body(m.url);
    } finally {
      // Restore the exact bytes on the already checked descriptor even if an
      // assertion fails, a timeout is raised, or the user cancels the transfer.
      rewrite(fd, original);
      m.restoredSha256 = hash(file);
      m.restoredAt = Date.now();
      m.restored =
        same() &&
        m.restoredSha256 === m.manifestSha256 &&
        source(root, t).revision === m.revision;
      need(m.restored, "S039 的官方索引清单未完整恢复");
    }
  } finally {
    fs.closeSync(fd);
  }
}

export async function withDuration(
  root: string,
  setup: Setup,
  out: string,
  a: any,
  body: (url: string) => Promise<void>,
) {
  const binary = join(root, "bin/ruyi");
  isolated(root, binary, out);
  need(
    process.env.TEST_RESOURCES === root &&
      Object.keys(networkInterfaces()).join() === "lo" &&
      setup?.durationMs === durationMs &&
      setup.binarySha256 === stableDigest,
    "S039 限速必须运行于本任务已隔离的回环网络中",
  );
  const t = setup.target;
  route(t, 12345);
  const src = source(root, t);
  const m: Mirror = (a.mirror = {
    ...counter(t),
    revision: src.revision,
    manifest: src.path,
    manifestSha256: digest(src.original),
  });
  need(
    src.revision === setup.revision &&
      m.manifestSha256 === setup.manifestSha256 &&
      owned(archive(root)).size === t.bytes,
    "与下载预取阶段的清单、提交或归档大小不符",
  );
  const payload = fs.readFileSync(archive(root));
  need(
    setup.archiveSha256 === t.sha && digest(payload) === t.sha,
    "预取归档已被替换或损坏",
  );
  cold(root, t);
  const timeline = join(out, m.timeline);
  fs.writeFileSync(timeline, "", { flag: "wx" });
  const record = (row: object) =>
    fs.appendFileSync(timeline, JSON.stringify(row) + "\n");
  const server = createServer((req, res) =>
    transfer(req, res, payload, m, record),
  );
  server.maxConnections = 4;
  server.headersTimeout = 10_000;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    need(
      addr && typeof addr !== "string" && addr.address === "127.0.0.1",
      "限速服务未监听在回环地址",
    );
    m.url = route(t, addr.port);
    record({
      event: "listen",
      at: Date.now(),
      url: m.url,
      sha256: t.sha,
      bytes: t.bytes,
      revision: src.revision,
    });
    await withManifest(root, out, t, src, m, addr.port, body);
    need(!m.error, "S039 回环写入异常 " + m.error);
  } finally {
    m.teardown = Date.now();
    if (server.listening) {
      const stop = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      await stop;
    }
    record({
      event: "stop",
      at: Date.now(),
      sent: m.sent,
      requests: m.requests,
      rejected: m.rejected,
      finished: m.finished,
      aborted: m.aborted,
      peerError: m.peerError,
      error: m.error,
      restored: m.restored,
      restoredSha256: m.restoredSha256,
    });
  }
}
