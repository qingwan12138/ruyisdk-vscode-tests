import fs from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isolate } from "../ruyi";
import { need } from "../reach/judge";
import { hash, type Tools } from "../target";
import { bounded, pinned, type Target } from "./storage-judge";
import { owned, runner } from "./storage-process";
import { checkMount, cliSHA, layout, type Host } from "./space-judge";

export function clean(root: string) {
  layout(root);
  for (const k of Object.keys(process.env)) delete process.env[k];
  Object.assign(process.env, {
    PATH: "/usr/bin:/bin",
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    RUYI_OVERRIDE_FETCHER: "requests",
  });
  isolate(root);
}
export const ns = () => fs.readlinkSync("/proc/self/ns/mnt");
export function directory(path: string) {
  const s = fs.lstatSync(path);
  need(
    s.isDirectory() &&
      s.uid === process.getuid?.() &&
      fs.realpathSync(path) === path,
    "真实目录归属或路径不符 " + path,
  );
  return s;
}
export function host(root: string) {
  const { home, mount } = layout(root);
  const st = directory(mount);
  const uid = process.getuid?.(),
    gid = process.getgid?.();
  need(
    uid && gid && uid === process.geteuid?.() && gid === process.getegid?.(),
    "需要普通用户身份",
  );
  return {
    root,
    uid,
    gid,
    dev: st.dev,
    ino: st.ino,
    homeIno: directory(home).ino,
    rootIno: directory(root).ino,
    ns: ns(),
  };
}

function guard(h: Host, evidence: Record<string, any>) {
  const { mount } = layout(h.root);
  const current = host(h.root);
  need(
    current.rootIno === h.rootIno && current.homeIno === h.homeIno,
    "本次 HOME 或临时目录被替换",
  );
  const s = directory(mount),
    statfs = fs.statfsSync(mount);
  const view = {
    ...current,
    owner: s.uid,
    group: s.gid,
    mode: s.mode & 0o7777,
    type: statfs.type,
    bytes: statfs.blocks * statfs.bsize,
    free: statfs.bavail * statfs.bsize,
    status: fs.readFileSync("/proc/self/status", "utf8"),
    cgroup: fs.readFileSync("/proc/self/cgroup", "utf8"),
    mountinfo: fs.readFileSync("/proc/self/mountinfo", "utf8"),
  };
  try {
    return checkMount(h, view);
  } catch (err) {
    // Retain only this test's mount line and the least privilege checks, never
    // an unrelated mount, the whole process status or the environment.
    evidence.rejected = {
      ns: view.ns,
      dev: view.dev,
      uid: view.uid,
      gid: view.gid,
      owner: view.owner,
      group: view.group,
      mode: view.mode,
      type: view.type,
      bytes: view.bytes,
      free: view.free,
      lines: view.mountinfo
        .split("\n")
        .filter((line) => line.split(" ")[4] === mount),
      privileges: view.status
        .split("\n")
        .filter((line) => /^(NoNewPrivs|CapEff):/.test(line)),
    };
    throw err;
  }
}

export function snapshot(root: string, file: string) {
  return { size: owned(root, file).size, sha: hash(file) };
}
export function verify(root: string, t: Target) {
  const { binary, home } = layout(root);
  need(
    process.env.HOME === home && owned(root, binary) && hash(binary) === cliSHA,
    "真实 CLI 或 HOME 不匹配",
  );
  need(
    t.name === "wlink" &&
      t.category === "board-util" &&
      /^[\w.+-]+$/.test(t.file),
    "只允许已预热的 wlink",
  );
  const file = bounded(root, join(home, ".cache/ruyi/distfiles", t.file));
  const a = snapshot(root, file);
  need(a.sha === t.sha && a.size === t.bytes, "缓存归档与索引不一致");
  return a;
}
export const parse = (s: string) =>
  s
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
export function query(root: string, run: Tools["run"], expected?: Target) {
  const { binary, mount } = layout(root);
  const rows = parse(
    run(binary, ["--porcelain", "list", "--name-contains", "wlink"], root)
      .stdout,
  );
  const t = pinned(rows, "wlink");
  need(!expected || isDeepStrictEqual(t, expected), "同一配置下包身份变化");
  const versions = rows.find(
    (r) =>
      r.ty === "pkglistoutput-v1" &&
      r.name === t.name &&
      r.category === t.category,
  ).vers;
  need(
    versions.every((v: any) => typeof v.is_installed === "boolean"),
    "真实安装标记不完整",
  );
  const installed: string[] = versions
    .filter((v: any) => v.is_installed)
    .map((v: any) => v.semver);
  const exe = bounded(root, join(mount, "wlink-" + t.version, "bin/wlink"));
  directory(mount);
  return {
    target: t,
    installed,
    entries: fs.readdirSync(mount),
    exe,
    executable: !!fs.lstatSync(exe, { throwIfNoEntry: false }),
  };
}

export function inside() {
  const root = process.cwd();
  const { binary, mount } = layout(root);
  const params = join(root, "params.json");
  owned(root, params);
  const { original, target }: { original: Host; target: Target } = JSON.parse(
    fs.readFileSync(params, "utf8"),
  );
  need(original.root === root, "临时目录不匹配");
  const evidence: Record<string, any> = {};
  const check = () => {
    const view = guard(original, evidence);
    if (evidence.initial)
      need(
        ["dev", "ns", "ino"].every(
          (key) => view[key as keyof typeof view] === evidence.initial[key],
        ),
        "受限单元挂载发生变化",
      );
    return view;
  };
  const save = () =>
    fs.writeFileSync(
      join(root, "unit.json"),
      JSON.stringify(evidence, null, 2) + "\n",
    );
  try {
    evidence.initial = check();
    save();
    need(
      evidence.initial.free === evidence.initial.bytes &&
        !fs.readdirSync(mount).length,
      "试验目录必须空白且容量未占用",
    );
    clean(root);
    const run = runner(join(root, "limited.jsonl"));
    evidence.archive = verify(root, target);
    check();
    evidence.before = query(root, run, target);
    need(
      !evidence.before.entries.length &&
        !evidence.before.executable &&
        !evidence.before.installed.length,
      "受限单元初始已有软件包",
    );
    verify(root, target);
    evidence.atInstall = check();
    save();
    const r = run(
      "/usr/bin/strace",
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
        join(root, "kernel.strace"),
        "--",
        binary,
        "--porcelain",
        "install",
        target.spec,
      ],
      root,
      false,
    );
    evidence.attempt = { exit: r.status, pid: r.pid };
    evidence.atQuery = check();
    save();
    evidence.after = query(root, run, target);
    evidence.final = check();
    evidence.finalArchive = verify(root, target);
    evidence.complete = true;
  } catch (e) {
    evidence.error = String(e);
    throw e;
  } finally {
    save();
  }
}
