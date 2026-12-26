import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { basename, join, relative } from "node:path";
import { Blocked } from "../results";
import {
  articleCandidates,
  languages,
  newsRoot,
  normalized,
  type Locale,
  type Story,
} from "./news-judge";

export type NewsRound = Story & {
  cache: string;
  listFile: string;
  listHash: string;
  files: NewsFile[];
};
type NewsFile = {
  locale: Locale;
  path: string;
  before: string;
  after: string;
  marker: string;
  probe: string;
  words: string[];
};
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function requireSetup(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Blocked(reason);
}
function inside(file: string) {
  const st = fs.lstatSync(file);
  requireSetup(
    st.isFile() &&
      st.nlink === 1 &&
      st.size < 1_048_576 &&
      fs.realpathSync(file) === file,
    "原文必须为隔离缓存内的独立普通文件",
  );
  return st;
}
function wordsOf(markdown: string) {
  const source = markdown.replace(
    /^\s*---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/,
    "",
  );
  // Choose witnesses from the CLI's article before any local instrumentation.
  const words = source
    .split(/\r?\n/)
    .map(normalized)
    .filter((w) => w.length >= 12)
    .slice(0, 12)
    .map((w) => w.slice(0, 12));
  requireSetup(words.length, "缓存正文过短，不能与屏幕内容交叉核对");
  return words;
}
function markFile(
  home: string,
  folder: string,
  story: Story,
  locale: Locale,
  forSelection: boolean,
): NewsFile {
  const path = join(folder, story.id + "." + locale + ".md");
  const stat = inside(path);
  const before = fs.readFileSync(path, "utf8");
  const words = wordsOf(before);
  const marker = "P3" + randomUUID().replaceAll("-", "").slice(0, 16);
  const probe = forSelection
    ? marker +
      "\n" +
      (locale === "en_US" ? "current article" : "当前新闻") +
      " " +
      marker.slice(2, 10)
    : marker;
  const extra = forSelection
    ? ["", "", "~~~text", probe, "~~~", ""].join("\n")
    : "\n\n" + probe + "\n";
  const fd = fs.openSync(
    path,
    fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW | fs.constants.O_APPEND,
  );
  try {
    const actual = fs.fstatSync(fd);
    requireSetup(
      stat.dev === actual.dev && stat.ino === actual.ino && actual.nlink === 1,
      "缓存原文已替换",
    );
    fs.writeFileSync(fd, extra);
  } finally {
    fs.closeSync(fd);
  }
  const after = fs.readFileSync(path, "utf8");
  requireSetup(after === before + extra, "标记未完整写入临时新闻副本");
  return {
    locale,
    path: relative(home, path),
    before: digest(before),
    after: digest(after),
    marker,
    probe,
    words,
  };
}
export function checkFile(home: string, f: NewsFile) {
  const path = join(home, f.path);
  requireSetup(
    !f.path.split("/").includes("..") && path.startsWith(home + "/"),
    "缓存验证路径无效",
  );
  inside(path);
  requireSetup(
    digest(fs.readFileSync(path, "utf8")) === f.after,
    "临时新闻副本在读取前后发生变化",
  );
}
export function panelCache(profile: string) {
  return join(
    profile,
    "User",
    "globalStorage",
    "ruyisdk.ruyisdk-vscode-extension",
    "news-cache.json",
  );
}
export async function newsSetup(
  id: string,
  { workspace, profile, binary, dir, out }: Record<string, string>,
) {
  const home = join(dir, "home");
  requireSetup(
    /^p0-[\w-]+$/.test(basename(dir)) &&
      fs.realpathSync(home) === home &&
      home === process.env.HOME &&
      workspace === join(dir, "workspace"),
    "整项测试须在独立临时 HOME 中运行",
  );
  requireSetup(
    !fs.existsSync(panelCache(profile)) &&
      !fs.existsSync(panelCache(join(dir, "settings"))) &&
      !fs.existsSync(join(home, ".vscode", "ruyi-news-cache.json")),
    "扩展自己的旧新闻缓存未隔离",
  );
  const rounds: NewsRound[] = [];
  for (const index of id === "S020" ? [0, 1] : [0]) {
    const override =
      index === 0 ? process.env.XDG_CACHE_HOME : join(home, "news-B");
    const cache = newsRoot(id, process.platform, home, override);
    const env = { ...process.env, XDG_CACHE_HOME: override };
    if (index) {
      // Populate B using the same official Ruyi, not a copy or link to A.
      fs.mkdirSync(cache);
      try {
        execFileSync(binary, ["update"], {
          env,
          cwd: dir,
          timeout: 180000,
          stdio: "pipe",
          maxBuffer: 16_777_216,
        });
      } catch {
        throw new Blocked("第二个隔离缓存无法完成真实 Ruyi 索引更新");
      }
    }
    const list = execFileSync(binary, ["--porcelain", "news", "list"], {
      env,
      cwd: dir,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: 16_777_216,
    });
    const listFile = "news-" + (index + 1) + ".jsonl";
    fs.writeFileSync(join(out, listFile), list, { flag: "wx" });
    const stories = articleCandidates(
      list
        .split(/\r?\n/)
        .filter(Boolean)
        .map((s) => JSON.parse(s)),
    );
    const folder = join(cache, "ruyi", "repos", "ruyisdk", "news");
    const story = stories.find(
      (story) =>
        !rounds.some((r) => r.id === story.id) &&
        languages.every((locale) =>
          fs.existsSync(join(folder, story.id + "." + locale + ".md")),
        ),
    );
    requireSetup(
      story,
      "真实 CLI 没有在 " + relative(home, folder) + " 生成可区分的双语文章",
    );
    const files = languages.map((l) =>
      markFile(home, folder, story, l, id === "S016"),
    );
    rounds.push({
      ...story,
      cache: relative(home, cache),
      listFile,
      listHash: digest(list),
      files,
    });
  }
  return { emptyAtStartup: true, source: "ruyi --porcelain news list", rounds };
}
