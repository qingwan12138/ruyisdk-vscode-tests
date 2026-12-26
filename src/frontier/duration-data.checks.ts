import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { performance } from "node:perf_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import { prepareDuration, withDuration } from "./duration-data";
import { counter, route, routedManifest, transfer } from "./duration-data-http";
import type { Target } from "./storage-judge";
import { Blocked } from "../results";

const target: Target = {
  category: "board-util",
  name: "wlink",
  version: "0.1.2-ruyi.20260501",
  bytes: 883939,
  file: "wlink-0.1.2-ruyi.20260501.x86_64.tar.gz",
  sha: "eba3c81cd44cc443d1518b8be6f9323127ee6b0fd2f2f6d0e488052bde144901",
  spec: "board-util/wlink(==0.1.2-ruyi.20260501)",
  tool: "wlink",
};
const name = 'name = "' + target.file + '"';
const original = [
  'format = "v1"',
  "",
  "[[distfiles]]",
  'name = "different.tgz"',
  "size = 12",
  "",
  "[[distfiles]]",
  name,
  "size = 883939",
  "",
  "[distfiles.checksums]",
  'sha256 = "' + target.sha + '"',
  'sha512 = "untouched"',
  "",
  "[[binary]]",
  'host = "x86_64"',
  'distfiles = ["' + target.file + '"]',
  "",
].join("\n");
const port = 43210;
const url = "http://127.0.0.1:43210/" + target.file;
test("S039 changes only two fields of one canonical distribution", () => {
  const b = Buffer.from(original);
  const updated = routedManifest(b, target, port);
  assert.equal(route(target, port), url);
  assert.equal(
    updated.toString(),
    original.replace(
      name,
      name + '\nrestrict = ["mirror"]\nurls = ["' + url + '"]',
    ),
  );
  assert.equal(b.toString(), original);
  for (const raw of [
    original.replace(name, name + '\nurls = ["https://example.invalid"]'),
    original.replace('host = "x86_64"', 'host = "aarch64"'),
    original.replace("size = 883939", "size = 883940"),
    original.replace(target.sha, "b".repeat(64)),
    original.replace(
      'distfiles = ["' + target.file + '"]',
      'distfiles = ["other"]',
    ),
    original + original,
  ])
    assert.throws(
      () => routedManifest(Buffer.from(raw), target, port),
      Blocked,
    );
  for (const value of [0, 80, 65536, 1234.5])
    assert.throws(() => route(target, value), Blocked);
  for (const file of ["../wlink", "other", target.file + "?cache=1"])
    assert.throws(() => route({ ...target, file }, port), Blocked);
});

test("S039 refuses nonisolated staging or serving before any file access", async () => {
  assert.throws(() => prepareDuration(".", "ruyi", "."), Blocked);
  await assert.rejects(
    withDuration(".", {} as any, ".", {}, async () => {
      assert.fail("callback cannot run outside the private environment");
    }),
    Blocked,
  );
});

// The transport unit tests have no network, process, or business assertion.
// A fake clock drives actual response callbacks with known, non-official bytes.
const input = Buffer.alloc(target.bytes);
for (let i = 0; i < input.length; i++) input[i] = i % 251;
const request = {
  method: "GET",
  socket: { remoteAddress: "127.0.0.1" },
  headers: { host: "127.0.0.1:" + port },
  url: "/" + target.file,
};
class Response extends EventEmitter {
  destroyed = false;
  code = 0;
  chunks: Buffer[] = [];
  writeHead(code: number) {
    this.code = code;
  }
  flushHeaders() {}
  write(b: Buffer, callback: () => void) {
    this.chunks.push(b);
    callback();
  }
  destroy() {
    this.destroyed = true;
    this.emit("close");
  }
  end() {
    this.emit("finish");
    this.emit("close");
  }
}
function simulation(context: TestContext) {
  const base = 1_800_000_000_000;
  context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: base });
  context.mock.method(performance, "now", () => Date.now() - base);
  const m = counter(target);
  const entries: object[] = [];
  m.url = url;
  const submit = (data = request) => {
    const response = new Response();
    transfer(
      data as IncomingMessage,
      response as unknown as ServerResponse,
      input,
      m,
      (row) => entries.push(row),
    );
    return response;
  };
  const advance = (seconds: number) => {
    for (let i = 0; i < seconds * 2; i++) context.mock.timers.tick(500);
  };
  return { m, submit, advance, entries, base };
}
test("S039 denies non-loopback clients, non-GET, cross-host, range and duplicate downloads", (t) => {
  const { m, submit } = simulation(t);
  for (const bad of [
    { ...request, socket: { remoteAddress: "192.0.2.1" } },
    { ...request, method: "HEAD" },
    { ...request, method: "POST" },
    { ...request, url: "/other" },
    { ...request, url: request.url + "?x" },
    { ...request, headers: { host: "localhost" } },
    { ...request, headers: { ...request.headers, range: "bytes=0-" } },
  ]) {
    const r = submit(bad);
    assert.equal(r.code, 404);
    assert.deepEqual(r.chunks, []);
  }
  assert.equal(m.requests, 0);
  assert.equal(m.started, undefined);
  const r = submit();
  assert.equal(r.code, 200);
  assert.equal(submit().code, 404);
  assert.equal(m.requests, 1);
  r.destroy();
});
test("S039 never sends all bytes before 345 s and records each write", (t) => {
  const { m, submit, advance, base } = simulation(t);
  const r = submit();
  assert.equal(m.sent, 0);
  assert.equal(m.started, base);
  advance(299);
  const before = m.sent;
  assert.ok(before > 0 && before < target.bytes);
  advance(45);
  assert.ok(m.sent > before && m.sent < target.bytes);
  assert.equal(m.finished, undefined);
  advance(1);
  assert.equal(m.sent, input.length);
  assert.deepEqual(Buffer.concat(r.chunks), input);
  assert.equal(m.samples.length, 690);
  assert.equal(m.finished, base + 345000);
  assert.equal(m.aborted, undefined);
  for (let i = 1; i < m.samples.length; i++) {
    assert.equal(m.samples[i].at - m.samples[i - 1].at, 500);
    assert.ok(m.samples[i].sent > m.samples[i - 1].sent);
  }
});
test("S039 stops after a peer closes at 311 s", (t) => {
  const { m, submit, advance, base } = simulation(t);
  const r = submit();
  advance(311);
  const before = m.sent;
  r.destroy();
  advance(60);
  assert.ok(before > 0 && before < input.length);
  assert.equal(m.sent, before);
  assert.equal(m.aborted, base + 311000);
  assert.equal(m.finished, undefined);
});
test("S039 records client reset without confusing it with a local write failure", (t) => {
  const { m, submit, advance, base } = simulation(t);
  const r = submit();
  advance(311);
  r.emit("error", Object.assign(Error("reset"), { code: "ECONNRESET" }));
  assert.equal(m.aborted, base + 311000);
  assert.equal(m.peerError, "ECONNRESET");
  assert.equal(m.finished, undefined);
});
test("S039 local failure does not count as a peer abort", (t) => {
  const { m, submit } = simulation(t);
  submit().emit("error", Error("write failed"));
  assert.equal(m.error, "write failed");
  assert.equal(m.aborted, undefined);
  assert.equal(m.finished, undefined);
});
test("S039 harness shutdown cannot masquerade as a UI cancellation", (t) => {
  const { m, submit, advance } = simulation(t);
  const r = submit();
  advance(311);
  m.teardown = Date.now();
  r.destroy();
  assert.equal(m.aborted, undefined);
  assert.equal(m.finished, undefined);
});
