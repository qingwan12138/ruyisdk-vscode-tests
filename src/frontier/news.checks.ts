import test from "node:test";
import assert from "node:assert/strict";
import {
  checkClipboard,
  checkRounds,
  newsRoot,
  articleCandidates,
  verifyMarkedContent,
} from "./news-judge";
import { Blocked } from "../results";

test("S019 defaults have no override and S020 only accepts independent absolute cache homes", () => {
  assert.equal(
    newsRoot("S019", "linux", "/case/home", undefined),
    "/case/home/.cache",
  );
  assert.equal(
    newsRoot("S019", "darwin", "/case/home", undefined),
    "/case/home/Library/Caches",
  );
  assert.throws(
    () => newsRoot("S019", "linux", "/case/home", "/case/home/.cache"),
    Blocked,
  );
  assert.equal(
    newsRoot("S020", "linux", "/case/home", "/case/home/news-A"),
    "/case/home/news-A",
  );
  for (const wrong of [
    undefined,
    "",
    "../news-A",
    "/case/elsewhere",
    "/case/home/news-B/../unexpected",
  ])
    assert.throws(
      () => newsRoot("S020", "linux", "/case/home", wrong),
      Blocked,
    );
});
test("use real bilingual article IDs, rejecting invalid or ambiguous items and absent locales", () => {
  const item = {
    ty: "newsitem-v1",
    id: "release-2026",
    ord: 8,
    langs: [{ lang: "en_US" }, { lang: "zh_CN" }],
  };
  assert.deepEqual(articleCandidates([item]), [{ id: item.id, ord: item.ord }]);
  for (const rows of [
    [{ ...item, id: "../oops" }],
    [{ ...item, langs: [{ lang: "en_US" }] }],
    [item, item],
    [],
  ])
    assert.throws(() => articleCandidates(rows), Blocked);
});
test("cache proof binds body selection to its language, source text and this profile only", () => {
  const input = {
    locale: "zh_CN" as const,
    marker: "profile-zh",
    probe: "profile-zh",
    words: ["真实正文对应已缓存文件"],
    forbidden: ["profile-en", "old-profile"],
  };
  const visible =
    "这是新闻实际中文内容，真实正文对应已缓存文件。祝您顺利。\nprofile-zh";
  verifyMarkedContent(visible, input);
  for (const wrong of [
    visible + " old-profile",
    visible + " profile-en",
    visible.replace("profile-zh", ""),
    "无关".repeat(20) + "profile-zh",
    "profile-zh",
  ])
    assert.throws(
      () => verifyMarkedContent(wrong, input),
      assert.AssertionError,
    );
});
test("a fresh code selection and exact clipboard bytes are required on each language switch", () => {
  const sample = {
    expected: "first\nsecond",
    selected: "first\nsecond",
    trusted: true,
    menu: "Copy",
    clipboard: "first\nsecond",
  };
  checkClipboard(sample);
  for (const changed of [
    { trusted: false },
    { menu: "" },
    { clipboard: "first" },
    { selected: "first" },
    { expected: "first" },
  ])
    assert.throws(
      () => checkClipboard({ ...sample, ...changed }),
      assert.AssertionError,
    );
});
test("S020 requires separate sessions and caches, with a read after each fresh start", () => {
  const A = {
    session: "x",
    cache: "news-A",
    id: "article-one",
    isolated: true,
    loaded: ["en_US", "zh_CN"],
    command: true,
  };
  const B = { ...A, session: "y", cache: "news-B", id: "article-two" };
  checkRounds("S020", [A, B]);
  for (const change of [
    { session: "x" },
    { cache: "news-A" },
    { id: A.id },
    { isolated: false },
    { command: false },
    { loaded: ["en_US"] },
  ])
    assert.throws(
      () => checkRounds("S020", [A, { ...B, ...change }]),
      assert.AssertionError,
    );
  assert.throws(() => checkRounds("S020", [A]), assert.AssertionError);
});
