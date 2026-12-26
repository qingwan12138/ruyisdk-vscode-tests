import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { need } from "../reach/judge";
import { Blocked } from "../results";
import { languages } from "./news-judge";
import type { NewsRound } from "./news-setup";
import { observer } from "./news-access-observer";
import {
  accessSummary,
  newsCommands,
  verifyAccess,
  watchSlots,
  type AccessEvent,
} from "./news-access-judge";

type Setup = {
  workspace: string;
  binary: string;
  calls: string;
  out: string;
  backend: string;
  version: string;
  ruyiVersion: string;
};
const digest = (s: Buffer | string) =>
  createHash("sha256").update(s).digest("hex");

// Read the marked files only outside the observation window. The worker
// receives relative names and identities only, never article contents.
function identify(home: string, rounds: NewsRound[]) {
  const items = watchSlots.map((slot) => {
    const [side, locale] = slot.split(".");
    const r = rounds[side === "A" ? 0 : 1];
    need(
      r.cache === "news-" + side &&
        /^[\w][\w.-]{0,179}$/.test(r.id) &&
        isDeepStrictEqual(
          r.files.map((f) => f.locale),
          languages,
        ),
      "S020 目录或语言顺序不符",
    );
    const path = join(
      r.cache,
      "ruyi/repos/ruyisdk/news",
      ...(locale ? [r.id + "." + locale + ".md"] : []),
    );
    const abs = join(home, path);
    need(
      fs.existsSync(abs) && fs.realpathSync(abs) === abs,
      "新闻监视对象不存在或被替换",
    );
    const stat = fs.lstatSync(abs, { bigint: true });
    need(
      stat.uid === BigInt(process.getuid!()) &&
        (locale
          ? stat.isFile() && stat.nlink === 1n && stat.size < 1048576n
          : stat.isDirectory()),
      "新闻监视对象不是独立且属于本次工作的文件或目录",
    );
    const pin = { slot, dev: String(stat.dev), ino: String(stat.ino) };
    const meta = { slot, path, pin };
    if (!locale) return meta;
    const f = r.files.find((x) => x.locale === locale);
    need(
      f?.path === path && /^P3[a-f0-9]{16}$/.test(f.marker),
      "新闻标记与路径不对应",
    );
    const raw = fs.readFileSync(abs);
    need(
      digest(raw) === f.after && raw.includes(f.marker),
      "指定缓存的标记文章内容不符",
    );
    return { ...meta, markerSha: digest(f.marker), articleSha: f.after };
  });
  const marks = items.flatMap((x) => ("markerSha" in x ? [x.markerSha] : []));
  need(
    new Set(marks).size === 4 &&
      new Set(items.map((x) => x.pin.dev + ":" + x.pin.ino)).size ===
        items.length,
    "新闻标记、目录或文件身份不独立",
  );
  return items;
}

function launch(home: string, items: ReturnType<typeof identify>) {
  const events: AccessEvent[] = [];
  let fault = "",
    requested = false,
    closed = false;
  const child = spawn("/usr/bin/python3", ["-I", "-S", "-u", "-c", observer], {
    cwd: home,
    env: { LANG: "C.UTF-8", PATH: "/usr/bin:/bin" },
    stdio: "pipe",
  });
  const ended = new Promise<{
    exit: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve) => {
    child.on("error", () => {
      fault ||= "spawn";
    });
    child.once("exit", () => {
      if (!requested) fault ||= "unexpected-exit";
    });
    child.once("close", (exit, signal) => {
      closed = true;
      resolve({ exit, signal });
    });
  });
  child.stdin.on("error", () => {
    fault ||= "observer-input";
  });
  child.stderr.on("data", () => {
    fault ||= "observer-stderr";
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on("line", (line) => {
    try {
      const r: AccessEvent = JSON.parse(line);
      if (events.length >= 65536 || r.seq !== events.length) {
        fault ||= "event-loss";
        return;
      }
      events.push(r);
      if (r.kind === "error") fault ||= r.reason ?? "observer-error";
      if (r.kind === "stop" && !requested) fault ||= "unexpected-stop";
    } catch {
      fault ||= "malformed";
    }
  });
  const healthy = () =>
    need(!closed && !fault, "新闻观察器不可用：" + (fault || "early-exit"));
  async function waitFor(kind: "ready" | "translation") {
    const start = Date.now();
    while (Date.now() - start < 10000) {
      healthy();
      const item = events.find((x) => x.kind === kind);
      if (item) return item;
      await sleep(25);
    }
    throw new Blocked("新闻观察器没有确认阶段 " + kind);
  }
  return {
    events,
    healthy,
    async start() {
      child.stdin.write(
        JSON.stringify(
          items.map(({ slot, path, pin }) => ({ slot, path, pin })),
        ) + "\n",
      );
      return waitFor("ready");
    },
    async translation() {
      healthy();
      child.stdin.write("translation\n");
      return waitFor("translation");
    },
    async close() {
      requested = true;
      child.stdin.end("stop\n");
      const timer = setTimeout(() => {
        if (!closed) {
          fault ||= "stop-timeout";
          child.kill("SIGKILL");
        }
      }, 8000);
      try {
        const result = await ended;
        return { ...result, clean: !fault, problem: fault || undefined };
      } finally {
        clearTimeout(timer);
        lines.close();
      }
    },
  };
}

// Call after checkFile/listHash and before openNews. Call beforeLocale just
// before switching languages, then finish in finally before any checkFile.
export async function watchNewsAccess(
  cfg: Setup,
  all: NewsRound[],
  current: any,
) {
  const root = dirname(cfg.workspace),
    home = join(root, "home");
  need(
    process.platform === "linux" &&
      process.getuid?.() &&
      /^\/tmp\/p0-[a-zA-Z0-9]{6}$/.test(root) &&
      cfg.workspace === join(root, "workspace") &&
      home === process.env.HOME &&
      fs.realpathSync(home) === home &&
      cfg.calls === join(root, "trace/calls.jsonl") &&
      cfg.binary === join(root, "bin/ruyi") &&
      cfg.version === "0.1.9-beta.1" &&
      cfg.ruyiVersion === "0.55.0" &&
      cfg.backend === "real" &&
      all.length === 2 &&
      all[0].id !== all[1].id &&
      all.some(
        (r) =>
          r.cache === current.cache &&
          r.id === current.id &&
          r.ord === current.ord,
      ) &&
      process.env.XDG_CACHE_HOME === join(home, current.cache),
    "S020 需要本次 Linux 普通用户的真实独立缓存",
  );
  const active = current.cache === "news-A" ? "A" : "B";
  const items = identify(home, all);
  const pins = items.map((x) => x.pin);
  const file = "S020-access-" + active + ".jsonl";
  const proof = (current.access = {
    active,
    file,
    ordinal: current.ord,
    pins,
    documents: items.flatMap((x) =>
      "markerSha" in x
        ? [{ slot: x.slot, markerSha: x.markerSha, articleSha: x.articleSha }]
        : [],
    ),
    scope:
      "仅监视打开新闻到双语正文取证完成的两侧直接 .md 文件，不含启动、收尾文件校验及宿主间空档。访问次数为内核事件数。",
    attribution:
      "inotify 无读取进程 PID。初始读取含 CLI 的 news list/read；中文切换另查已完成的跟踪命令是否重叠。不能单凭文件事件认定扩展进程或排除所有其他读取者。",
    watcherSha: digest(observer),
  } as any);
  const child = launch(home, items);
  const commands = (until: number) => {
    const rows = fs
      .readFileSync(cfg.calls, "utf8")
      .split("\n")
      .slice(0, -1)
      .filter(Boolean)
      .map((s) => JSON.parse(s));
    return newsCommands(rows, cfg.binary, child.events[0]?.at ?? 0, until);
  };
  async function finish() {
    const end = await child.close();
    Object.assign(proof, end);
    const events = child.events;
    const contents = events.map((r) => JSON.stringify(r) + "\n").join("");
    fs.writeFileSync(join(cfg.out, file), contents, { flag: "wx" });
    proof.logSha = digest(contents);
    proof.count = events.length;
    proof.summary = accessSummary(events, active);
    // Wait for the normal wrapper to flush short completed commands. It logs
    // at process completion, so this is not a syscall/PID attribution claim.
    await sleep(800);
    proof.commands = commands(events.at(-1)?.at ?? Date.now());
    proof.unchanged = isDeepStrictEqual(identify(home, all), items);
    need(proof.unchanged, "文件监测结束后设备、inode 或标记发生变化");
    const [en, zh] = current.body ?? [];
    need(
      current.command === true &&
        en?.locale === "en_US" &&
        zh?.locale === "zh_CN" &&
        en.markerPresent &&
        zh.markerPresent,
      "未完成同轮新闻页面与命令证据",
    );
    verifyAccess({
      active,
      ord: current.ord,
      pins,
      events,
      ...end,
      commands: proof.commands,
      englishAt: en.at,
      chineseAt: zh.at,
    });
    proof.verified = true;
  }
  async function close() {
    proof.verified = false;
    try {
      await finish();
    } catch (e) {
      proof.problem ??=
        e instanceof Blocked
          ? "incomplete"
          : e instanceof assert.AssertionError
            ? "cross-read"
            : "capture";
      // UI may already have thrown (e.g. mixed article text). Keep that first
      // failure. checkRounds independently requires command===true to pass.
      if (current.command === true) throw e;
    }
  }
  try {
    const ready = await child.start();
    need(isDeepStrictEqual(ready.pins, pins), "观察器未绑定全部目录和标记文件");
  } catch (e) {
    await close();
    throw e;
  }
  return {
    async beforeLocale(locale: string) {
      if (locale !== "zh_CN") return;
      const since = Date.now();
      while (Date.now() - since < 20000) {
        child.healthy();
        const now = Date.now(),
          rows = commands(now);
        if (
          rows.some((c) => c.kind === "news list") &&
          rows.some(
            (c) => c.kind === "news read" && c.ordinal === current.ord,
          ) &&
          rows.every((c) => now - c.until > 500)
        ) {
          await child.translation();
          return;
        }
        await sleep(80);
      }
      throw new Blocked("中文切换前未获得完整且稳定的 CLI 新闻调用时间");
    },
    finish: close,
  };
}
