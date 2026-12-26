import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as vscode from "vscode";
import { host } from "../explore/protocol";
import { clipboardTrial } from "./content";
import { entries, type MarkerTrial } from "./content-host-judge";
import { workbench } from "./content-host-view";

export async function run() {
  const {
    S018_LOCALE: locale,
    S018_OUT: out,
    S018_SESSION: session,
    S018_PORT: port,
    S018_PROFILE: profile,
    S018_START: start,
  } = process.env;
  if (
    !out ||
    !profile ||
    (start !== "1" && start !== "2") ||
    (locale !== "en" && locale !== "zh-cn") ||
    !session ||
    !/^[0-9a-f]{12}$/.test(session)
  )
    throw Error("缺少临时宿主标识");
  const language = vscode.env.language.toLowerCase(),
    version = vscode.version;
  const rows: MarkerTrial[] = [],
    failures: string[] = [];
  let restartForLanguage = false;
  const save = () =>
    writeFileSync(
      join(out, locale + "-start-" + start + ".json"),
      JSON.stringify(
        {
          session,
          locale,
          language,
          version,
          start,
          restartForLanguage,
          rows,
          failures,
        },
        null,
        2,
      ),
    );
  save();
  // A newly installed language pack may first be registered during this
  // launch. Record the real English first start, before any clipboard event.
  if (
    version === host &&
    locale === "zh-cn" &&
    language === "en" &&
    start === "1"
  ) {
    const end = Date.now() + 32000;
    while (Date.now() < end) {
      try {
        const packs = JSON.parse(
          readFileSync(join(profile, "languagepacks.json"), "utf8"),
        );
        if (packs["zh-cn"]) {
          restartForLanguage = true;
          save();
          console.log(
            "S018 initial host en, zh-cn package registered, no business action attempted",
          );
          return;
        }
      } catch {
        /* VS Code may still be writing the cache. */
      }
      await delay(350);
    }
  }
  if (language !== locale || version !== host)
    throw Error("实际宿主语言或版本不符 " + language + " " + version);
  const view = await workbench(out, Number(port));
  const status = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    10000,
  );
  try {
    for (const entry of entries) {
      const marker = "S018 " + locale + " " + entry + " " + session;
      try {
        status.text = marker;
        status.show();
        await vscode.commands.executeCommand("notifications.clearAll");
        await delay(520);
        const name = locale + "-" + entry;
        const before = await view.capture(name + "-before.png", marker, false);
        const sent: string[] = [];
        let after: MarkerTrial["after"] | undefined;
        let relayError = false;
        const trial = await clipboardTrial(entry, locale, {
          notify(message) {
            sent.push(message);
            // The extension API promise resolves on dismissal, not on display.
            void vscode.window.showErrorMessage(message).then(undefined, () => {
              relayError = true;
            });
          },
          async beforeRetry() {
            after = await view.capture(name + "-error.png", marker, true);
          },
        });
        if (!after || relayError) throw Error("未能转呈通知或读取转呈后的宿主");
        rows.push({
          locale,
          entry,
          marker,
          language,
          version,
          trial,
          sent,
          before,
          after,
        });
      } catch (err) {
        failures.push(
          locale +
            " " +
            entry +
            " " +
            (err instanceof Error ? err.message : "取证失败"),
        );
      }
      save();
    }
  } finally {
    status.dispose();
    view.close();
    save();
  }
}
