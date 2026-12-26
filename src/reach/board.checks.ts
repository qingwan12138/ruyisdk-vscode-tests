import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { buildBoard, checkBoard, type BoardData } from "./board";
import { findings } from "./report";

const input = resolve("docs/p3-6/reach/verified.json");
const original = () => JSON.parse(fs.readFileSync(input, "utf8")) as BoardData;

function setup(t: TestContext) {
  const dir = fs.mkdtempSync(join(tmpdir(), "p3-board-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "verified.json");
  const output = join(dir, "board.html");
  return {
    output,
    render(data: BoardData) {
      fs.writeFileSync(file, JSON.stringify(data));
      const stats = buildBoard(file, output);
      return { stats, html: fs.readFileSync(output, "utf8") };
    },
  };
}

function singleScan() {
  const data = original();
  const row = data.rows.find((r) => r.id === "S061" && r.status === "failed")!;
  data.rows = [row];
  data.batches = row.run + ":S061";
  data.conclusions = [];
  Object.assign(data.counts, {
    passed: 0,
    failed: 1,
    blocked: 0,
    "not-run": 0,
  });
  return data;
}

test("archive embeds only the nine reviewed images and retains every raw state", (t) => {
  const { output } = setup(t);
  const stats = buildBoard(input, output);
  assert.equal(stats.images, 9);
  assert.equal(stats.missing, 0);
  assert.equal(stats.omitted, 49);
  const html = fs.readFileSync(output, "utf8");
  assert.equal(html.match(/class="record"/g)?.length, 15);
  assert.equal(html.match(/data-state="blocked"/g)?.length, 5);
  assert.equal(html.match(/data-state="passed"/g)?.length, 2);
  assert.equal(html.match(/data-state="not-run"/g)?.length, 1);
  assert.match(html, /终态未判定的自然下载保留阻塞/);
  assert.match(html, /自然下载 · 跨提交/);
  assert.match(html, /后发进程报告校验失败并提示删除/);
  assert.doesNotMatch(html, /unsafe-inline|<script src=|<img[^>]+src="https?:/);
  const hashes = new Set(
    original().rows.flatMap((r) => Object.values(r.files)),
  );
  const matches = [
    ...html.matchAll(
      /id="img-([a-f0-9]{64})"><img alt="" src="data:image\/png;base64,([^"]+)"/g,
    ),
  ];
  assert.equal(matches.length, 9);
  for (const [, hash, bytes] of matches) {
    assert.ok(hashes.has(hash));
    assert.equal(
      createHash("sha256").update(Buffer.from(bytes, "base64")).digest("hex"),
      hash,
    );
  }
});

test("the standalone live pair has both terminal screenshots and no inherited results", (t) => {
  const { output } = setup(t);
  const stats = buildBoard(resolve("docs/p3-6/reach/probe.json"), output);
  assert.deepEqual(stats, {
    rows: 2,
    batches: 2,
    images: 3,
    missing: 0,
    omitted: 7,
  });
  const html = fs.readFileSync(output, "utf8");
  assert.ok(html.includes("51904586077") && html.includes("51904595562"));
  assert.doesNotMatch(html, /S035|S061|51899850750/);
  assert.match(html, /同提交/);
});

test("a single fresh S061 run cannot inherit the archived independent reproduction", (t) => {
  const data = singleScan();
  const { html, stats } = setup(t).render(data);
  assert.equal(stats.rows, 1);
  assert.equal(stats.batches, 1);
  assert.match(html, /证据不足以确认/);
  assert.doesNotMatch(html, /受控时序已复现|新旧对照确认回归|S035|S038/);
  data.conclusions = original().conclusions.filter((c) => c.id === "S061");
  assert.throws(() => checkBoard(data));
});

test("untrusted text is escaped and cannot add an executable script", (t) => {
  const data = singleScan();
  data.rows[0].summary =
    '</script><img src="https://example.invalid/" onerror="alert(1)">';
  const { html } = setup(t).render(data);
  assert.match(html, /&lt;\/script&gt;&lt;img/);
  assert.doesNotMatch(html, /<img src="https:/);
  assert.equal(html.match(/<script>/g)?.length, 1);
});

test("stale, duplicate, forged, and incomplete records fail closed", () => {
  for (const change of [
    (d: BoardData) => d.rows.push(d.rows[0]),
    (d: BoardData) => (d.rows[0].url = "javascript:alert(1)"),
    (d: BoardData) => (d.rows[0].run = "../outside"),
    (d: BoardData) => (d.rows[0].files["../outside.png"] = "1".repeat(64)),
    (d: BoardData) => (d.rows[0].files["S035-2-cancel.png"] = "a".repeat(64)),
    (d: BoardData) => (d.rows[0].sha256 = "0".repeat(64)),
    (d: BoardData) => d.counts.passed++,
    (d: BoardData) => delete d.rows[0].files["choices.jsonl"],
    (d: BoardData) => (d.rows[0].faults = []),
  ]) {
    const data = singleScan();
    change(data);
    assert.throws(() => checkBoard(data));
  }
});

test("unmatched PNG digests never produce clickable pictures or new passes", (t) => {
  const data = singleScan();
  for (const name of Object.keys(data.rows[0].files)) {
    if (name.endsWith(".png")) data.rows[0].files[name] = "a".repeat(64);
  }
  const { stats, html } = setup(t).render(data);
  assert.equal(stats.images, 0);
  assert.ok(stats.missing > 0);
  assert.doesNotMatch(
    html,
    /data:image\/png|data-state="passed"|<button[^>]+data-picture=/,
  );
  assert.match(html, /data-state="failed"/);
  assert.match(html, /缺图或校验失败 \d+ 处 · 仅保留摘要判定/);
});

// Synthesize a second comparison from the archived fixture so a clean checkout
// does not need fresh Actions artifacts. These rows exist only in this test.
function pairFixture() {
  const data = original();
  const beta = data.rows.find(
    (r) => r.id === "S038" && r.unpaused && r.status === "blocked",
  )!;
  const control = data.rows.find(
    (r) => r.id === "S038" && r.unpaused && r.status === "passed",
  )!;
  for (const [i, r] of [beta, control].entries()) {
    const number = "8000000" + (i + 1);
    r.url = r.url.replace(r.run, number);
    r.run = number;
    r.commit = "b".repeat(40);
  }
  beta.status = "failed";
  beta.cause = "真实界面断言失败";
  beta.faults = ["同版本重复进入真实安装进程"];
  beta.summary = "双进程，已检查终态";
  beta.installed = false;
  beta.collision = {
    checksumAttempt: 1,
    firstDone: 10,
    deleted: 11,
    secondDone: 12,
    bytes: 100,
  };
  data.rows = [beta, control];
  data.batches = data.rows.map((r) => r.run + ":S038").join(",");
  Object.assign(data.counts, {
    passed: 1,
    failed: 1,
    blocked: 0,
    "not-run": 0,
  });
  data.conclusions = findings(data.rows);
  return data;
}

test("S038 shows only the selected pair, and a different index invalidates the comparison", (t) => {
  const data = pairFixture();
  const { render } = setup(t);
  const { html } = render(data);
  assert.match(html, /自然下载 · 同提交 bbbbbbbbb/);
  assert.match(html, /先发进程报告校验失败并提示删除/);
  assert.doesNotMatch(html, /S035|S061|终态未判定的自然下载/);
  assert.equal(html.match(/class="record"/g)?.length, 2);
  data.rows[1].indexRowsSha256 = "f".repeat(64);
  assert.throws(() => checkBoard(data));
  data.conclusions = [];
  const second = render(data);
  assert.match(second.html, /证据不足以确认/);
  assert.doesNotMatch(second.html, /class="comparison"/);
});

test("S038 retains both live comparisons, their respective controls and raw states", (t) => {
  const extra = pairFixture();
  const data = original();
  data.batches += "," + extra.batches;
  data.rows.push(...extra.rows);
  data.counts.passed++;
  data.counts.failed++;
  data.conclusions = findings(data.rows);
  const { html, stats } = setup(t).render(data);
  assert.equal(stats.rows, 17);
  const pairs = html
    .split('<div class="comparison">')
    .slice(1)
    .map((s) => s.split("</div></div>")[0]);
  assert.equal(pairs.length, 3);
  assert.match(
    pairs[0],
    /自然下载 · 同提交 bbbbbbbbb.*?断言失败[\s\S]+?#r-80000002-S038[\s\S]+?#r-80000001-S038/,
  );
  assert.match(
    pairs[1],
    /自然下载 · 跨提交.*?阻塞[\s\S]+?#r-51900276595-S038[\s\S]+?#r-51899850750-S038/,
  );
  assert.match(pairs[2], /暂停进程 · 同提交/);
  assert.equal(html.match(/data-state="blocked"/g)?.length, 5);
});

test("a collision cannot reverse the checksum and missing-file order or claim a missing final state", () => {
  const data = pairFixture();
  const beta = data.rows[0];
  beta.collision!.checksumAttempt = undefined;
  assert.throws(() => checkBoard(data));
  beta.collision!.checksumAttempt = 1;
  delete beta.installed;
  assert.throws(() => checkBoard(data));
});
