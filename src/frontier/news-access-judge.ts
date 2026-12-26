import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { need } from "../reach/judge";

export const watchSlots = [
  "A",
  "A.en_US",
  "A.zh_CN",
  "B",
  "B.en_US",
  "B.zh_CN",
];
export type Pin = { slot: string; dev: string; ino: string };
export type AccessEvent = {
  seq: number;
  at: number;
  kind: "ready" | "translation" | "stop" | "open" | "access" | "error";
  slot?: string;
  via?: "file" | "directory";
  pins?: Pin[];
  reason?: string;
};
export type AccessRecord = {
  active: "A" | "B";
  ord: number;
  pins: Pin[];
  events: AccessEvent[];
  exit: number | null;
  signal: string | null;
  clean: boolean;
  englishAt: number;
  chineseAt: number;
  commands: ReturnType<typeof newsCommands>;
};

// Only expose the operation and validated origin flags. In particular, never
// copy an unknown CLI argument or an absolute file name to the observer log.
export function newsCommands(
  rows: any[],
  binary: string,
  from: number,
  until: number,
) {
  return rows
    .map((r) => {
      need(
        Number.isFinite(r.started) &&
          Number.isFinite(r.elapsed) &&
          r.elapsed >= 0 &&
          Array.isArray(r.args),
        "旧版跟踪记录缺少 CLI 调用时间或参数",
      );
      const list = isDeepStrictEqual(r.args, ["--porcelain", "news", "list"]);
      const read =
        r.args.length === 3 &&
        r.args[0] === "news" &&
        r.args[1] === "read" &&
        /^\d+$/.test(r.args[2]);
      return {
        from: r.started * 1000,
        until: (r.started + r.elapsed) * 1000,
        kind: list ? "news list" : read ? "news read" : "other",
        ordinal: read ? Number(r.args[2]) : null,
        fromCode: typeof r.parent === "string" && r.parent.endsWith("/code"),
        real: r.binary === binary && r.outage === false,
        exit: r.exit,
      };
    })
    .filter((r) => r.from <= until && r.until >= from)
    .sort((a, b) => a.from - b.from);
}

export function accessSummary(events: AccessEvent[], active: string) {
  const split = events.findIndex((e) => e.kind === "translation");
  const other = active === "A" ? "B" : "A";
  const elsewhere = events.filter((e) => e.slot?.startsWith(other + "."));
  const en = events.filter(
    (e) =>
      e.kind === "access" &&
      e.slot === active + ".en_US" &&
      e.via === "file" &&
      e.seq < split,
  );
  const zh = events.filter(
    (e) =>
      e.kind === "access" &&
      e.slot === active + ".zh_CN" &&
      e.via === "file" &&
      e.seq > split,
  );
  return {
    active,
    armed: events[0]?.at,
    translation: events[split]?.at,
    stopped: events.at(-1)?.at,
    englishReads: en.length,
    translationReads: zh.length,
    firstEn: en[0]?.at,
    firstZh: zh[0]?.at,
    otherReads: elsewhere.filter((e) => e.kind === "access").length,
    otherOpens: elsewhere.filter((e) => e.kind === "open").length,
  };
}

export function verifyAccess(p: AccessRecord) {
  const { events: e, pins, commands } = p;
  need(
    p.clean && p.exit === 0 && p.signal === null,
    "新闻观察器异常结束或输出不完整",
  );
  need(
    isDeepStrictEqual(
      pins.map((n) => n.slot),
      watchSlots,
    ) &&
      new Set(pins.map((n) => n.dev + ":" + n.ino)).size === pins.length &&
      pins.every((n) => /^\d+$/.test(n.dev) && /^[1-9]\d*$/.test(n.ino)) &&
      isDeepStrictEqual(e[0]?.pins, pins) &&
      isDeepStrictEqual(e.at(-1)?.pins, pins),
    "目录或标记文件的设备和 inode 不一致",
  );
  need(
    isDeepStrictEqual(
      e.filter((r) => !["open", "access"].includes(r.kind)).map((r) => r.kind),
      ["ready", "translation", "stop"],
    ) &&
      e.every(
        (r, i) =>
          r.seq === i &&
          Number.isSafeInteger(r.at) &&
          r.at > 0 &&
          (!i || r.at >= e[i - 1].at),
      ) &&
      e
        .filter((r) => ["open", "access"].includes(r.kind))
        .every(
          (r) =>
            (r.via === "file" && /^[AB]\.(en_US|zh_CN)$/.test(r.slot ?? "")) ||
            (r.via === "directory" &&
              /^[AB]\.(en_US|zh_CN|other)$/.test(r.slot ?? "")),
        ),
    "文件访问记录丢失、顺序异常或含未知事件",
  );
  const s = accessSummary(e, p.active);
  assert.equal(
    s.otherReads,
    0,
    "新闻读取期间观察到另一侧目录的文章读取，inotify 不能单独确定读取进程",
  );
  need(!s.otherOpens, "观察到其他缓存的文章打开，无法确认没有发生读取");
  need(
    s.armed <= p.englishAt &&
      p.englishAt <= s.translation &&
      s.translation <= p.chineseAt &&
      p.chineseAt <= s.stopped! &&
      s.englishReads &&
      s.translationReads &&
      s.firstEn <= p.englishAt &&
      s.firstZh <= p.chineseAt,
    "未在相应正文出现前观察到同一目录的英中文件访问",
  );
  const done = commands.filter(
    (c) =>
      c.from >= s.armed &&
      c.fromCode &&
      c.real &&
      c.exit === 0 &&
      c.until <= s.translation,
  );
  const listed = done.find((c) => c.kind === "news list");
  need(
    listed &&
      done.some(
        (c) =>
          c.kind === "news read" &&
          c.ordinal === p.ord &&
          c.from >= listed.from,
      ),
    "缺少当前窗口内来自 VS Code 的真实 CLI 查询和同一新闻阅读记录",
  );
  need(
    !commands.some((c) => c.from <= s.stopped! && c.until >= s.translation),
    "中文切换期间另有跟踪到的 Ruyi 命令，无法区分 CLI 和界面读取",
  );
}
