import assert from "node:assert/strict";
import { posix } from "node:path";
import { Blocked } from "../results";

export const languages = ["en_US", "zh_CN"] as const;
export type Locale = (typeof languages)[number];
export type Story = { id: string; ord: number };
export function articleCandidates(rows: any[]): Story[] {
  const choices = rows
    .filter(
      (r) =>
        r?.ty === "newsitem-v1" &&
        typeof r.id === "string" &&
        /^[\w][\w.-]{0,179}$/.test(r.id) &&
        Number.isSafeInteger(r.ord) &&
        r.ord > 0 &&
        Array.isArray(r.langs) &&
        languages.every(
          (l) => r.langs.filter((s: any) => s.lang === l).length === 1,
        ),
    )
    .map(({ id, ord }) => ({ id, ord }));
  if (
    !choices.length ||
    ["ord", "id"].some(
      (k) =>
        new Set(choices.map((v) => v[k as keyof Story])).size !==
        choices.length,
    )
  )
    throw new Blocked("真实 CLI 缺少不歧义的英文和简体中文双语新闻");
  return choices;
}
export function newsRoot(
  id: string,
  platform: string,
  home: string,
  override: string | undefined,
) {
  if (!["darwin", "linux"].includes(platform) || !posix.isAbsolute(home))
    throw new Blocked("本原例仅支持隔离 Linux 或 macOS 用户目录");
  if (id === "S019") {
    if (override !== undefined)
      throw new Blocked("平台默认缓存用例不允许设置 XDG_CACHE_HOME");
    return posix.join(
      home,
      platform === "darwin" ? "Library/Caches" : ".cache",
    );
  }
  if (
    id === "S020" &&
    override &&
    ["news-A", "news-B"].some((p) => override === posix.join(home, p))
  )
    return override;
  if (id === "S016" && override === posix.join(home, ".cache")) return override;
  throw new Blocked("新闻缓存不在批准的独立绝对目录下");
}
export function normalized(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}
export function verifyMarkedContent(
  actual: string,
  p: {
    locale: Locale;
    marker: string;
    probe: string;
    words: string[];
    forbidden: string[];
  },
) {
  assert.ok(
    actual.includes(p.marker),
    "正文缺少本目录和当前语言特有的取证标志",
  );
  assert.ok(
    !p.forbidden.some((s) => actual.includes(s)),
    "正文串用了其他目录或语言的缓存",
  );
  const original = actual.replace(p.probe, "").trim();
  assert.ok(
    original.length > 20 &&
      p.words.some((s) => s.length >= 8 && normalized(original).includes(s)),
    "正文与 CLI 缓存原文不符",
  );
  if (p.locale === "zh_CN") assert.match(original, /[\u4e00-\u9fff]/);
}
export function checkClipboard(o: {
  expected: string;
  selected: string;
  trusted: boolean;
  menu: string;
  clipboard: string;
}) {
  assert.ok(o.trusted, "未观察到真实右键操作");
  assert.equal(o.menu, "Copy");
  assert.ok(
    o.expected.includes("\n") && o.selected.includes(o.expected),
    "当前语言的多行代码未完整选中",
  );
  assert.equal(o.clipboard, o.selected, "剪贴板与当前完整选区不一致");
}
export function checkRounds(
  id: string,
  rounds: {
    session: string;
    cache: string;
    id: string;
    loaded: string[];
    isolated: boolean;
    command: boolean;
  }[],
) {
  assert.equal(rounds.length, id === "S020" ? 2 : 1);
  for (const key of ["session", "cache", "id"] as const) {
    assert.ok(rounds.every((r) => r[key]));
    assert.equal(
      new Set(rounds.map((r) => r[key])).size,
      rounds.length,
      key + " 未切换",
    );
  }
  for (const r of rounds) {
    assert.deepEqual(r.loaded, [...languages]);
    assert.equal(r.isolated, true, "扩展存储未隔离");
    assert.equal(r.command, true, "缺少插件发起的真实新闻查询记录");
  }
}
