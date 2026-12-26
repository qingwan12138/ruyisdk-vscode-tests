import assert from "node:assert/strict";
import { approved, type Example } from "../accept/expand";
import { source } from "./reference";
import { load } from "./fixtures";
import type { ExtraTest } from "./setup";
import type { Trial } from "./records";

type Translate = (key: string, ...args: string[]) => string;
type View = {
  query: string;
  message: string;
  categories: string[];
  descriptions: string[];
  names: string[];
};
type CaseData = Trial["evidence"];
export function validateTree(view: View, expected: View) {
  for (const key of [
    "query",
    "message",
    "categories",
    "descriptions",
    "names",
  ] as const)
    assert.deepEqual(
      view[key],
      expected[key],
      "状态不符 " +
        key +
        " · " +
        JSON.stringify(view[key]) +
        " / " +
        JSON.stringify(expected[key]),
    );
}
const mixed = (s: string) => s[0].toUpperCase() + s.slice(1);
const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
const fail = { code: 1, stdout: "", stderr: "index temporarily unavailable" };
function build(
  sample: Example,
  e: CaseData,
  t: Translate,
  native: boolean,
  lang = "en",
) {
  const api = native
    ? require("vscode")
    : {
        TreeItem: class {
          constructor(public label: string) {}
        },
        EventEmitter: class {
          event = () => {};
          fire() {}
        },
        ThemeIcon: class {},
        TreeItemCollapsibleState: { Collapsed: 1 },
      };
  const vscode = {
    TreeItem: api.TreeItem,
    EventEmitter: api.EventEmitter,
    ThemeIcon: api.ThemeIcon,
    TreeItemCollapsibleState: api.TreeItemCollapsibleState,
    env: { language: lang },
    l10n: { t },
  };
  const calls: string[] = [],
    messages: string[] = [],
    log: string[] = [];
  Object.assign(e, { sample, calls, messages, log });
  const logger = { error: (...xs: unknown[]) => log.push(xs.join(" ")) };
  const { category, oldName, newName } = sample;
  const expected = (
    query: string,
    names: string[],
    message?: string,
  ): View => ({
    query,
    names,
    message:
      message ??
      (!query
        ? ""
        : "Searching '" +
          query +
          "'" +
          (names.length ? "" : ": No results found.")),
    categories: names.length ? [category] : [],
    descriptions: names.length
      ? [names.length === 1 ? "1 package" : names.length + " packages"]
      : [],
  });
  // Read the exact list accepted by this upstream version, independently
  // test results against the two reviewed sample categories.
  const table = /const PACKAGE_CATEGORIES = \[([\s\S]+?)\] as const/.exec(
    source("src/ruyi/index.ts"),
  );
  if (!table) throw Error("未取得上游分类表");
  const allowed = Array.from(table[1].matchAll(/'([\w-]+)'/g), (m) => m[1]);
  assert.ok(allowed.includes(category));
  const row = (name: string, n = 1, installed = 0) =>
    JSON.stringify({
      name,
      ty: "pkglistoutput-v1",
      category,
      vers: Array.from({ length: n }, (_, i) => ({
        semver: i + 1 + ".0.0",
        remarks: i === n - 1 ? ["latest"] : [],
        is_installed: i < installed,
      })),
    });
  const response = { value: ok(row(oldName)) };
  const sdk = {
    __esModule: true,
    PACKAGE_CATEGORIES: allowed,
    default: {
      list: async () => {
        calls.push(response.value.stderr || response.value.stdout);
        return response.value;
      },
    },
  };
  const service = load("packages/package.service", {
    "../ruyi": sdk,
    "../common/logger": { logger },
    "../common/helpers": {
      parseNDJSON: (s: string) =>
        s
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
    },
  });
  const provider = load("packages/package-tree.provider", {
    vscode,
    "./package.service": service,
    "../common/format.helper": {},
    "../common/logger.js": { logger },
  });
  const upstream = new service.PackageService();
  const treePort = {
    get message() {
      return messages.at(-1) ?? "";
    },
    set message(value: string) {
      messages.push(value);
    },
  };
  const tree = new provider.PackagesTreeProvider(upstream);
  tree.setTreeView(treePort);
  const inspect = async (tag: string): Promise<View> => {
    const nodes = Array.from(await tree.getChildren()) as any[];
    const children = await Promise.all(
      nodes.map(async (r) => Array.from(await tree.getChildren(r)) as any[]),
    );
    const data = {
      query: tree.getSearchQuery(),
      message: treePort.message,
      categories: nodes.map((c) => c.category),
      descriptions: nodes.map((c) => c.description),
      names: children.flat().map((p) => p.label),
    };
    e[tag] = {
      ...data,
      loaded: upstream.hasLoadedPackages(),
      labels: nodes.map((c) => c.label),
      counts: children.flat().map((p) => p.description),
    };
    return data;
  };
  const update = async (data: typeof fail) => {
    response.value = data;
    await tree.shallowRefresh();
  };
  return {
    inspect,
    tree,
    update,
    row,
    response,
    upstream,
    expected,
    oldName,
    newName,
  };
}
export const searchPlan = { S043: 6, S044: 6, S046: 4 };
export async function searchChecks(
  run: ExtraTest,
  en: Translate,
  native: boolean,
) {
  const dict: Record<string, string> = JSON.parse(
    source("l10n/bundle.l10n.zh-cn.json"),
  );
  for (const sample of approved().samples) {
    const { oldName, newName, category, match, miss } = sample;
    for (const variant of ["首次查询失败", "成功但为空", "从缓存刷新失败"])
      await run("S043", category + " " + variant, async (e) => {
        const h = build(sample, e, en, native);
        if (variant === "从缓存刷新失败") {
          await h.update(ok(h.row(newName)));
          validateTree(await h.inspect("initial"), h.expected("", [newName]));
        }
        const empty = variant === "成功但为空";
        await h.update(empty ? ok("") : fail);
        h.tree.setSearchQuery(mixed(match));
        const error = await h.inspect("searched");
        await h.update(ok(h.row(oldName)));
        validateTree(
          await h.inspect("recovered"),
          h.expected(mixed(match), [oldName]),
        );
        assert.ok(
          empty
            ? e.log.length === 0
            : e.log.some((m: string) => m.includes(fail.stderr)),
        );
        validateTree(
          error,
          h.expected(
            mixed(match),
            [],
            empty ? undefined : "Failed to load packages.",
          ),
        );
      });
    for (const action of ["最新搜索", "清空", "刷新后重新查询"])
      await run("S044", category + " " + action, async (e) => {
        const h = build(sample, e, en, native);
        validateTree(await h.inspect("before"), h.expected("", [oldName]));
        // Only delay delivery at the provider/service boundary. Do not claim the
        // real CLI can overlap these calls; it serializes some index loads.
        const get = h.upstream.getPackages.bind(h.upstream);
        let release!: () => void, started!: () => void;
        const pending = new Promise<void>((r) => (release = r)),
          begin = new Promise<void>((r) => (started = r));
        let held = false;
        h.upstream.getPackages = async (force: boolean) => {
          const result = await get(force);
          if (!held && !force) {
            held = true;
            started();
            await pending;
          }
          return result;
        };
        const late = action === "刷新后重新查询" ? mixed(newName) : miss;
        h.tree.setSearchQuery(late);
        const old = h.tree.getChildren();
        await begin;
        h.tree.setSearchQuery(mixed(match));
        validateTree(
          await h.inspect("latest"),
          h.expected(mixed(match), [oldName]),
        );
        if (action !== "最新搜索") h.tree.clearSearch();
        if (action === "刷新后重新查询") await h.update(ok(h.row(newName)));
        const current =
          action === "最新搜索"
            ? h.expected(mixed(match), [oldName])
            : h.expected("", [action === "清空" ? oldName : newName]);
        validateTree(await h.inspect("beforeRelease"), current);
        release();
        e.lateReturn = Array.from(await old, (x: any) => x.category);
        validateTree(await h.inspect("afterRelease"), current);
        if (action === "刷新后重新查询") {
          h.tree.setSearchQuery(late);
          const again = await h.inspect("afterNewQuery");
          validateTree(again, h.expected(late, [newName]));
        }
      });
    for (const lang of ["en", "zh"])
      await run("S046", category + " " + lang, async (e) => {
        const t = (s: string, ...args: string[]) =>
          en(lang === "zh" ? (dict[s] ?? s) : s, ...args);
        const h = build(sample, e, t, native, lang);
        await h.update(ok(""));
        const none = await h.inspect("none");
        assert.deepEqual(none.names, []);
        assert.deepEqual(none.categories, []);
        const expected = (n: number) =>
          lang === "zh"
            ? n + " 个软件包"
            : n + " package" + (n === 1 ? "" : "s");
        await h.update(ok([h.row(oldName, 1), h.row(newName, 3)].join("\n")));
        const both = await h.inspect("both");
        assert.deepEqual(both.descriptions, [expected(2)]);
        assert.deepEqual([...both.names].sort(), [newName, oldName].sort());
        assert.equal(
          e.both.counts[both.names.indexOf(oldName)],
          lang === "zh" ? "（1 个版本）" : "(1 version)",
        );
        assert.equal(
          e.both.counts[both.names.indexOf(newName)],
          lang === "zh" ? "（3 个版本）" : "(3 versions)",
        );
        h.tree.setSearchQuery(match);
        const hit = await h.inspect("single");
        assert.deepEqual(hit.descriptions, [expected(1)]);
        assert.deepEqual(hit.names, [oldName]);
        await h.update(ok(h.row(oldName, 3, 1)));
        await h.inspect("changed");
        assert.deepEqual(e.changed.counts, [
          lang === "zh" ? "（已安装 1/3）" : "(1/3 installed)",
        ]);
      });
  }
}
