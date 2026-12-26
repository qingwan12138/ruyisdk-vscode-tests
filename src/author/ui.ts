import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { By, InputBox, Key } from "vscode-extension-tester";
import { browser, cfg, pane, action, expand, visible, stable } from "../pages";
import { query } from "../news";
import { readPackageIndex } from "./index";
import { expected, judge, matchText, type Stage } from "./judge";
import { drive, type Assertion } from "./sandbox";
import type { SearchView } from "./contract";
import { checkSource, filename, header } from "./guard";
import { execFileSync } from "node:child_process";
import { hash } from "../target";
const quick = ".quick-input-widget";
export async function authored(a: any) {
  const d = browser.driver;
  const code = fs.readFileSync(filename, "utf8");
  assert.ok(code.startsWith(header));
  const audit = checkSource(code.slice(header.length));
  const compiled = join(__dirname, "../generated/s042.js");
  if (
    audit.businessHash !== process.env.P3_BUSINESS ||
    audit.codeHash !== process.env.P3_SOURCE ||
    hash(compiled) !== process.env.P3_JS_HASH
  )
    throw Error("候选或编译结果变化");
  const revision = () =>
    execFileSync(
      "git",
      [
        "-C",
        join(process.env.XDG_CACHE_HOME!, "ruyi", "repos", "ruyisdk"),
        "rev-parse",
        "HEAD",
      ],
      { encoding: "utf8", timeout: 8000 },
    ).trim();
  a.indexRevision = revision();
  const { raw, packages: index } = readPackageIndex(query);
  assert.equal(a.indexRevision, revision(), "测试期间软件源提交发生变化");
  fs.writeFileSync(
    join(cfg.out, "cli-index.json"),
    JSON.stringify(raw, null, 2),
  );
  const reference = expected(index);
  fs.writeFileSync(
    join(cfg.out, "real-index.json"),
    JSON.stringify(index, null, 2),
  );
  a.reference = reference;
  const states = (a.observed = {} as Record<Stage, SearchView>);
  const assertions: Assertion[] = (a.assertions = []);
  a.actions = [];
  a.timing = [];
  a.hashes = {
    source: audit.codeHash,
    logic: audit.businessHash,
    assertions: audit.assertionHash,
    compiled: hash(compiled),
  };
  let box: InputBox | undefined;
  // Record even transient messages while other categories are loading.
  await d.executeScript((root: HTMLElement) => {
    const events: { text: string; ms: number }[] = [];
    const record = (text?: string | null) => {
      if (text && text !== events.at(-1)?.text && events.length < 256)
        events.push({ text: text.slice(0, 180), ms: performance.now() });
    };
    const observer = new MutationObserver((ms) => {
      for (const m of ms) {
        if (
          m.type === "characterData" &&
          m.target.parentElement?.closest(".message")
        )
          record(m.oldValue);
        if (m.type === "childList")
          for (const node of Array.from(m.removedNodes))
            if (node.textContent?.includes("Searching '"))
              record(node.textContent);
      }
      record(
        root.querySelector<HTMLElement>(
          ".tree-explorer-viewlet-tree-view > .message",
        )?.innerText,
      );
    });
    observer.observe(root, {
      characterData: true,
      characterDataOldValue: true,
      childList: true,
      subtree: true,
    });
    (window as any).__p3Search = { events, observer };
  }, pane);
  try {
    await drive(
      compiled,
      audit.assertions.length,
      async (op, args) => {
        a.actions.push([op, ...args]);
        a.timing.push(Date.now());
        if (op === "index") return index;
        if (op === "click") {
          await action(args[0]);
          if (args[0] === "Search Packages") box = await InputBox.create(10000);
        } else if (op === "fill") {
          const root = await visible(quick);
          const inputs = await root.findElements(By.css("input"));
          const available = [];
          for (const i of inputs)
            if ((await i.isDisplayed()) && (await i.isEnabled()))
              available.push({
                tag: await i.getTagName(),
                type: (await i.getAttribute("type")) || "",
                role: (await i.getAttribute("role")) || "",
                className: (await i.getAttribute("class")) || "",
              });
          const targets = await root.findElements(By.css(args[0]));
          const matches = [];
          for (const input of targets)
            if ((await input.isDisplayed()) && (await input.isEnabled()))
              matches.push(input);
          if (available.length === 1 && matches.length !== 1) {
            a.locatorFailure = {
              failed: args[0],
              visible: available,
              step: "fill",
            };
            throw Error(
              "P3_LOCATOR_MISS 已显示可编辑输入框，候选定位器未唯一匹配",
            );
          }
          if (matches.length !== 1) throw Error("搜索框未就绪或候选定位不唯一");
          await matches[0].sendKeys(Key.chord(Key.CONTROL, "a"), args[1]);
          const value = await matches[0].getAttribute("value");
          if (value !== args[1])
            throw Error("原始输入没有完整到达 Quick Input");
          (a.typed ??= []).push(value);
        } else if (op === "confirm") {
          if (!box) throw Error("缺少输入会话");
          await box.confirm();
          box = undefined;
        } else if (op === "expand") await expand(args[0]);
        else if (op === "observe") {
          const stage = args[0] as Stage;
          const snapshot = await stable(() => true);
          const rows = (level: number) =>
            snapshot.rows.filter((_, i) => snapshot.levels[i] === level).sort();
          const messages = await d.executeScript<
            { text: string; ms: number }[]
          >("return window.__p3Search.events");
          if (!messages || messages.length >= 256)
            throw Error("消息观测记录缺失或溢出");
          a.messages = messages;
          const falseEmpty = messages.some(({ text }) =>
            text.includes(
              "Searching '" + matchText.trim() + "': No results found.",
            ),
          );
          const state = (states[stage] = {
            roots: rows(1),
            children: rows(2),
            message: snapshot.message,
            falseEmpty,
          });
          fs.writeFileSync(
            join(cfg.out, stage + ".png"),
            await d.takeScreenshot(),
            "base64",
          );
          return state;
        }
        return null;
      },
      assertions,
    );
    if (!a.messages?.length && states.match?.message)
      throw Error("未取得可核验的异步搜索消息");
    assert.equal(a.indexRevision, revision(), "测试期间软件源提交发生变化");
    judge(index, states);
    if (!assertions.every((x) => x.matches))
      throw Error("独立业务判定通过但模型断言不一致，保留脚本错误供审核");
    a.judged = true;
  } finally {
    await d
      .executeScript(
        "window.__p3Search?.observer.disconnect(); delete window.__p3Search;",
      )
      .catch(() => undefined);
    fs.writeFileSync(
      join(cfg.out, "observations.json"),
      JSON.stringify(a, null, 2),
    );
  }
}
