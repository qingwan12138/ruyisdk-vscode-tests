import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import vm from "node:vm";
import { sha } from "../planner/input";
import { source, revisions } from "../source/reference";
import { load } from "../source/fixtures";
import {
  menuFaults,
  recoveryFaults,
  windowFaults,
  routeFaults,
  invalidEvents,
} from "./content-judge";

type Entry = "board" | "home" | "news";
type Language = "en" | "zh-cn";
type Message = Record<string, unknown>;
const paths = {
  board: "board-docs/board-docs-webview.provider",
  home: "home/home-webview.provider",
  news: "news/news-webview.provider",
};
const panelIDs = {
  board: "ruyiBoardDocs",
  home: "ruyiHome",
  news: "ruyiNewsReader",
};

// Run only the pinned Webview providers and their own inline event listeners.
// No iframe is loaded, and both clipboard writes and assistant opens are spies.
async function fixture(
  entry: Entry,
  locale: Language = "en",
  denyFirst = false,
  notify?: (message: string) => void,
) {
  const bundle =
    "l10n/bundle.l10n" + (locale === "en" ? "" : ".zh-cn") + ".json";
  const l10n = createRequire(
    resolve(__dirname, "../../tools/source-check/package.json"),
  )("@vscode/l10n");
  l10n.config({ contents: JSON.parse(source(bundle)) });
  const writes: string[] = [],
    helpers: string[] = [],
    errors: string[] = [];
  let clipboard = "original";
  const panels = new Map<
    string,
    { html: string; receive?: (msg: Message) => void | Promise<void> }
  >();
  const vscode = {
    l10n,
    ViewColumn: { One: 1 },
    Uri: { joinPath: (...args: string[]) => args.join("/") },
    env: {
      language: locale,
      clipboard: {
        writeText: async (text: string) => {
          writes.push(text);
          if (denyFirst && writes.length === 1)
            throw Error("EACCES fixture clipboard");
          clipboard = text;
        },
      },
    },
    window: {
      showErrorMessage: (msg: string) => {
        errors.push(msg);
        notify?.(msg);
      },
      createWebviewPanel: (type: string) => {
        const webview = {
          html: "",
          cspSource: "fixture",
          asWebviewUri: (s: string) => s,
          onDidReceiveMessage: (fn: (msg: Message) => void | Promise<void>) => {
            Object.assign(webview, { receive: fn });
          },
        };
        panels.set(type, webview);
        return { webview, onDidDispose: () => {} };
      },
    },
  };
  const ctx = {
    extension: { id: "fixture" },
    extensionUri: "fixture",
    subscriptions: [],
  };
  const modules = ["src/" + paths[entry] + ".ts", bundle];
  if (entry === "board") {
    const board = load(
      paths.board,
      {
        vscode,
        "../common/helpers": { isNetworkAvailable: async () => true },
        "./board-docs-copilot.provider": {
          openInCopilot: (uri: string) => helpers.push(uri),
        },
      },
      { Error },
    );
    await board.showBoardDocsPanel(ctx);
  } else if (entry === "home") {
    load(paths.home, { vscode }, { Error }).showHomePanel(ctx);
  } else {
    // The news reader is normally registered by the card panel's read action.
    modules.push("src/news/news-reader.view.ts");
    const cards = { getCardsHtml: () => "cards", escapeHtml: (s: string) => s };
    const reader = load("news/news-reader.view", {
      vscode,
      "./news-cards.view": cards,
      crypto: { randomUUID: () => "fixture" },
    });
    const { NewsWebviewProvider } = load(
      paths.news,
      { vscode, "./news-cards.view": cards, "./news-reader.view": reader },
      { Error },
    );
    const provider = new NewsWebviewProvider(ctx, {
      list: async () => [{ no: 1, title: "sample" }],
      readDefault: async () => ({
        defaultLocale: "en_US",
        content: "first second",
        availableLocales: ["en_US"],
      }),
    });
    await provider.showCards();
    panels.get("ruyiNewsCards")!.receive!({ type: "read", no: 1 });
    await new Promise<void>((r) => setImmediate(r));
  }
  const panel = panels.get(panelIDs[entry]);
  if (!panel?.receive) throw Error("未能注册 " + entry + " 复制通道");
  const scripts = [
    ...panel.html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.includes("acquireVsCodeApi"));
  if (scripts.length !== 1) throw Error("无法确认唯一的内联脚本");
  const sourceProof = {
    blobs: Object.fromEntries(modules.map((file) => [file, sha(source(file))])),
    script: sha(scripts[0]),
    panel: panelIDs[entry],
  };
  const board = entry === "board";
  const nodes = new Map(
    [...panel.html.matchAll(/\bid="([^"]+)"/g)].map((m) => [m[1], element()]),
  );
  const menu = nodes.get(board ? "context-menu" : "contextMenu");
  const copy = nodes.get(board ? "copy-selection" : "copySelection");
  if (!menu || !copy) throw Error("标记中缺少上下文菜单组件");
  const frame = nodes.get("board-docs-iframe"),
    unrelated = {};
  const content = nodes.get("content") ?? element();
  let selection = "";
  const pending: Promise<void>[] = [];
  const window = {
    ...element(),
    innerWidth: 864,
    innerHeight: 480,
    getSelection: () => ({ anchorNode: content, toString: () => selection }),
    markdownit: () => ({ render: (s: string) => s }),
  };
  const document = {
    ...element(),
    body: content,
    getElementById: (id: string) => nodes.get(id),
    querySelectorAll: () => [],
  };
  const channel = {
    postMessage: (message: Message) => {
      pending.push(Promise.resolve(panel.receive!(message)));
    },
  };
  new vm.Script(scripts[0], {
    filename: paths[entry] + ".inline.js",
  }).runInNewContext(
    {
      document,
      window,
      acquireVsCodeApi: () => channel,
    },
    { timeout: 1200, contextCodeGeneration: { strings: false, wasm: false } },
  );
  async function message(data: Message, other = false) {
    window.emit("message", {
      data,
      source: other ? unrelated : frame?.contentWindow,
      origin: other ? "fixture:other" : "fixture:document",
    });
    await Promise.all(pending.splice(0));
  }
  async function select(text: string, other = false) {
    if (board)
      await message(
        { type: "contextmenu", selection: text, x: 58, y: 18 },
        other,
      );
    else {
      selection = text;
      document.emit("contextmenu", {
        preventDefault: () => {},
        clientX: 58,
        clientY: 18,
        target: content,
      });
    }
    return menu!.hidden === false;
  }
  async function click() {
    if (menu!.hidden !== false) return;
    copy!.emit("click", {});
    await Promise.all(pending.splice(0));
  }
  return {
    message,
    select,
    click,
    writes,
    helpers,
    errors,
    sourceProof,
    menu,
    read: () => clipboard,
  };
}

// A deterministic event target for controlled selections, not a browser renderer.
function element() {
  const bus = new EventEmitter();
  const item = {
    addEventListener: bus.on.bind(bus),
    emit: bus.emit.bind(bus),
    style: {},
    hidden: true,
    offsetWidth: 40,
    offsetHeight: 22,
    contentWindow: {},
    classList: { add: () => {} },
    contains: (node: unknown): boolean => node === item,
  };
  return item;
}
// The real test-electron host can relay the received text before the retry.
// No relay is installed by the standalone controlled-source test.
export async function clipboardTrial(
  entry: Entry,
  locale: Language,
  relay?: { notify(message: string): void; beforeRetry(): Promise<void> },
) {
  const f = await fixture(entry, locale, true, relay?.notify);
  const menus = [await f.select("first")];
  await f.click();
  const saved = f.read(),
    firstErrors = f.errors.length;
  await relay?.beforeRetry();
  menus.push(await f.select("second"));
  await f.click();
  return {
    locale,
    entry,
    saved,
    restored: f.read(),
    firstErrors,
    writes: f.writes,
    errors: f.errors,
    menus,
    proof: f.sourceProof,
  };
}

export async function contentControl(id: string, a: any) {
  a.source = revisions.target;
  a.scope = "controlled-source-webview";
  a.ports = ["event-target", "clipboard", "assistant", "markdown"];
  a.samples = [];
  if (id === "S018") {
    const faults: string[] = [];
    for (const locale of ["en", "zh-cn"] as const)
      for (const entry of ["board", "home", "news"] as const) {
        const row = await clipboardTrial(entry, locale);
        a.samples.push(row);
        faults.push(...recoveryFaults(row));
      }
    a.faults = faults;
  } else {
    const f = await fixture("board");
    a.proof = f.sourceProof;
    if (id === "S010") {
      for (const [name, bad] of invalidEvents) {
        const opened = await f.select("document A");
        await f.message({ type: "contextmenu", ...bad });
        a.samples.push({
          name,
          opened,
          visible: !f.menu.hidden,
          writes: f.writes.length,
          transfers: f.helpers.length,
        });
      }
      a.faults = menuFaults(a.samples);
    } else if (id === "S011") {
      const before = await f.select("document A");
      const after = await f.select("different", true);
      await f.message({ type: "copilot", url: "fixture:other" }, true);
      await f.click();
      const row = {
        before,
        after,
        copied: f.writes,
        helpers: f.helpers,
        sourceOrder: ["fixture:document", "fixture:other", "fixture:other"],
      };
      a.samples.push(row);
      a.faults = windowFaults(row);
      a.limitation =
        "受控事件与记录替身，不证明外部页面在真实 Webview 中可触发。";
    } else if (id === "S012") {
      for (const [step, data] of [
        ["normal", { type: "copilot", url: "fixture:document" }],
        ["missing", { type: "copilot" }],
        ["not-text", { type: "copilot", url: 23 }],
        ["unknown", { type: "unknown", url: "fixture:document" }],
        ["copy", null],
      ] as const) {
        const start = f.writes.length,
          called = f.helpers.length;
        if (data) await f.message(data);
        else {
          await f.select("document A");
          await f.click();
        }
        a.samples.push({
          step,
          copied: f.writes.slice(start),
          helpers: f.helpers.slice(called),
        });
      }
      a.faults = routeFaults(a.samples);
    } else throw Error("未批准的受控内容编号");
    a.errors = f.errors;
    if (f.errors.length) a.faults.push("出现意外错误通知");
  }
  assert.deepEqual(a.faults, [], a.faults.join("；"));
}
