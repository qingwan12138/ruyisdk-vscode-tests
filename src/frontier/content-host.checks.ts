import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { visibleNotices } from "./content-host-view";
import { host } from "../explore/protocol";
import {
  judgeNotice,
  inspectBatch,
  entries,
  languages,
  type MarkerTrial,
} from "./content-host-judge";

test("S018 renderer observer excludes hidden, clipped, occluded and offscreen notices", () => {
  const label = (innerText: string, offset = 0) => ({
    innerText,
    checkVisibility: () => true,
    contains: () => true,
    scrollWidth: 64,
    clientWidth: 64,
    scrollHeight: 18,
    clientHeight: 18,
    getBoundingClientRect: () => ({
      left: offset,
      top: 0,
      right: offset + 64,
      bottom: 18,
      width: 64,
      height: 18,
    }),
  });
  const document = {
    elementFromPoint: () => ({}),
    querySelectorAll: (sel: string) =>
      sel === ".statusbar-item .statusbar-item-label"
        ? [label("branch"), label("S018 en news abc123")]
        : [
            { ...label("hidden"), checkVisibility: () => false },
            { ...label("clipped"), scrollWidth: 98 },
            { ...label("covered"), contains: () => false },
            label("offscreen", 950),
            label("only visible toast"),
          ],
  };
  const observed = runInNewContext("(" + visibleNotices.toString() + ")()", {
    document,
    innerWidth: 1000,
    innerHeight: 700,
  });
  assert.equal(observed.marker, "S018 en news abc123");
  assert.deepEqual([...observed.messages], ["only visible toast"]);
});

const rows: MarkerTrial[] = languages.flatMap((locale, l) =>
  entries.map((entry, i) => {
    const message =
      locale === "en"
        ? "Failed to copy text: EACCES fixture clipboard"
        : "复制文本失败：EACCES fixture clipboard";
    const proof = {
      panel: {
        board: "ruyiBoardDocs",
        home: "ruyiHome",
        news: "ruyiNewsReader",
      }[entry],
      script: "e".repeat(64),
    };
    const marker = "S018 " + locale + " " + entry;
    const snap = (n: number, messages: string[]) => ({
      marker,
      file: locale + "-" + entry + "-" + n + ".png",
      sha256: (l * 6 + i * 2 + n).toString(16).repeat(64),
      messages,
    });
    return {
      locale,
      entry,
      marker,
      language: locale,
      version: host,
      trial: {
        entry,
        locale,
        saved: "original",
        restored: "second",
        firstErrors: 1,
        writes: ["first", "second"],
        menus: [true, true],
        errors: [message],
        proof,
      },
      sent: [message],
      before: snap(0, []),
      after: snap(1, [message]),
    };
  }),
);

test("S018 real-host relay needs six independent localized records and never reuses a prior screenshot", () => {
  assert.equal(inspectBatch(rows).status, "passed");
  for (const changed of [
    rows.slice(1),
    [...rows.slice(1), rows[1]],
    [...rows, rows[0]],
    rows.map((row, i) =>
      i
        ? row
        : { ...row, after: { ...row.after, sha256: rows[2].after.sha256 } },
    ),
  ]) {
    assert.notEqual(inspectBatch(changed).status, "passed");
  }
});

test("S018 requires exact visible toast on the requested host, with unaltered forwarding after a clean baseline", () => {
  const r = rows[0];
  const message = r.sent[0];
  for (const change of [
    { language: "zh-cn" },
    { version: "1.99.0" },
    { entry: "news" as const },
    { sent: ["rewritten"] },
    { before: { ...r.before, messages: [message] } },
    { after: { ...r.after, marker: "another trial" } },
    { after: { ...r.after, messages: [] } },
    { after: { ...r.after, messages: [message, message] } },
    { after: { ...r.after, messages: ["EACCES fixture clipboard"] } },
    { after: { ...r.after, messages: rows[3].sent } },
    { after: { ...r.after, sha256: r.before.sha256 } },
    { trial: { ...r.trial, proof: { ...r.trial.proof, panel: "wrong" } } },
  ])
    assert.equal(judgeNotice({ ...r, ...change }).status, "blocked");
  assert.equal(
    judgeNotice({ ...r, trial: { ...r.trial, restored: "first" } }).status,
    "failed",
  );
  assert.equal(
    judgeNotice({
      ...r,
      trial: { ...r.trial, errors: ["EACCES"] },
      sent: ["EACCES"],
    }).status,
    "failed",
  );
});
