import { performance } from "node:perf_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import { need } from "../reach/judge";
import type { Target } from "./storage-judge";

// This endpoint serves exactly one verified archive. There is no proxy, file
// lookup, retry, alternate object, resumable download or synthetic CLI output.
export const durationMs = 345_000;
const intervalMs = 500;
const ticks = durationMs / intervalMs;
export function route(t: Target, port: number) {
  need(
    t.name === "wlink" &&
      t.category === "board-util" &&
      t.tool === "wlink" &&
      t.spec === "board-util/wlink(==" + t.version + ")" &&
      /^[0-9][\w.+-]+$/.test(t.version) &&
      t.file === "wlink-" + t.version + ".x86_64.tar.gz" &&
      Number.isSafeInteger(t.bytes) &&
      t.bytes > 65536 &&
      t.bytes <= 64 * 1024 * 1024 &&
      /^[a-f0-9]{64}$/.test(t.sha) &&
      Number.isSafeInteger(port) &&
      port > 1023 &&
      port <= 65535,
    "只允许已核验的 wlink Linux x86_64 归档和临时回环端口",
  );
  return "http://127.0.0.1:" + port + "/" + t.file;
}

// Accept only the known manifest layout. Do not serialize all TOML tables or
// alter a second architecture or an already customized distribution source.
export function routedManifest(original: Buffer, t: Target, port: number) {
  const url = route(t, port);
  const raw = original.toString("utf8");
  need(Buffer.from(raw).equals(original), "清单不是无损 UTF-8");
  const lines = raw.split("\n");
  const name = 'name = "' + t.file + '"';
  const nameAt = lines.indexOf(name);
  const hostAt = lines.indexOf('host = "x86_64"');
  need(
    nameAt > 0 &&
      lines.lastIndexOf(name) === nameAt &&
      lines[nameAt - 1] === "[[distfiles]]" &&
      lines[nameAt + 1] === "size = " + t.bytes &&
      lines[nameAt + 2] === "" &&
      lines[nameAt + 3] === "[distfiles.checksums]" &&
      lines[nameAt + 4] === 'sha256 = "' + t.sha + '"' &&
      hostAt > 0 &&
      lines.lastIndexOf(lines[hostAt]) === hostAt &&
      lines[hostAt - 1] === "[[binary]]" &&
      lines[hostAt + 1] === 'distfiles = ["' + t.file + '"]' &&
      !/^\s*(?:restrict|urls)\s*=/m.test(raw),
    "原始清单结构、主机与归档映射或校验信息不符",
  );
  lines.splice(
    nameAt + 1,
    0,
    'restrict = ["mirror"]',
    'urls = ["' + url + '"]',
  );
  return Buffer.from(lines.join("\n"));
}

export function counter(target: Target) {
  return {
    scope:
      "官方原始归档和真实 CLI，仅在独立回环内限速。发送字节以服务端写入回调为准，客户端进度须独立验证。",
    sha256: target.sha,
    file: target.file,
    total: target.bytes,
    durationMs,
    intervalMs,
    url: "",
    timeline: "S039-mirror.jsonl",
    requests: 0,
    rejected: 0,
    sent: 0,
    samples: [] as { at: number; sent: number }[],
    started: undefined as number | undefined,
    finished: undefined as number | undefined,
    aborted: undefined as number | undefined,
    closed: undefined as number | undefined,
    teardown: undefined as number | undefined,
    peerError: undefined as string | undefined,
    error: undefined as string | undefined,
  };
}
type Mirror = ReturnType<typeof counter>;

export function transfer(
  req: IncomingMessage,
  res: ServerResponse,
  payload: Buffer,
  m: Mirror,
  record: (entry: object) => void,
) {
  const url = new URL(m.url);
  if (
    req.socket.remoteAddress !== "127.0.0.1" ||
    req.method !== "GET" ||
    req.headers.host !== url.host ||
    req.url !== url.pathname ||
    req.headers.range !== undefined ||
    req.headers["transfer-encoding"] !== undefined ||
    Number(req.headers["content-length"] ?? 0) !== 0 ||
    m.requests !== 0 ||
    m.teardown !== undefined
  ) {
    m.rejected++;
    res.writeHead(404, { Connection: "close" });
    res.end();
    return;
  }
  m.requests++;
  const start = performance.now();
  let timer: NodeJS.Timeout | undefined;
  let step = 0;
  const fail = (error: Error) => {
    m.error ??= error.message;
    clearTimeout(timer);
    res.destroy();
  };
  const log = (event: string, at: number) => {
    try {
      record({ event, at, sent: m.sent });
    } catch (error) {
      fail(error as Error);
    }
  };
  // Killing the downloader can close the peer between write and callback.
  // The UI judge separately checks the click, process, partial bytes and times.
  const wireError = (err: NodeJS.ErrnoException) => {
    if (err.code !== "EPIPE" && err.code !== "ECONNRESET") return fail(err);
    m.peerError = err.code;
    log(err.code, Date.now());
    clearTimeout(timer);
    res.destroy();
  };
  res.on("error", wireError);
  res.once("finish", () => {
    if (m.sent !== m.total) return fail(Error("归档字节未全部发送"));
    m.finished = Date.now();
    log("finish", m.finished);
  });
  res.once("close", () => {
    clearTimeout(timer);
    m.closed = Date.now();
    if (!m.finished && !m.teardown && !m.error) m.aborted = m.closed;
    log(
      m.finished
        ? "close"
        : m.teardown
          ? "teardown"
          : m.error
            ? "error"
            : "client-abort",
      m.closed,
    );
  });
  m.started = Date.now();
  log("start", m.started);
  if (res.destroyed) return;
  res.writeHead(200, {
    "Content-Length": payload.length,
    "Content-Type": "application/octet-stream",
    "Cache-Control": "no-store",
    Connection: "close",
  });
  res.flushHeaders();
  // Wait for each write to flush before enqueuing the next. Monotonic deadlines
  // avoid timer drift; a slow event loop can extend the test but never accelerate it.
  const schedule = () => {
    const due = start + (step + 1) * intervalMs;
    timer = setTimeout(
      () => {
        if (res.destroyed || m.teardown) return;
        const end = Math.floor((payload.length * ++step) / ticks);
        res.write(payload.subarray(m.sent, end), (err) => {
          if (err) return wireError(err);
          m.sent = end;
          const at = Date.now();
          m.samples.push({ at, sent: end });
          log("data", at);
          if (res.destroyed || m.teardown) return;
          if (step === ticks) res.end();
          else schedule();
        });
      },
      Math.max(250, Math.ceil(due - performance.now())),
    );
  };
  schedule();
}
