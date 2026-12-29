import fs from "node:fs";
import { browser } from "../pages";
import type { WizardFrame } from "./proof";

// Observe rendered controls only. Do not drive the UI from page JavaScript.
// Store changes, including intermediate prompts that close between WebDriver calls.
declare global {
  interface Window {
    p3WizardFrames?: {
      rows: WizardFrame[];
      frame: number;
      selectedAt?: number;
      bulkKeys: number[];
      detach: () => void;
    };
  }
}

export async function observeWizard() {
  await browser.driver.executeScript(function () {
    if (window.p3WizardFrames) throw Error("wizard observer already running");
    function selection(e: MouseEvent) {
      if (!e.isTrusted || !(e.target instanceof Element)) return;
      const button = e.target.closest<HTMLElement>(".monaco-button");
      if (
        button?.innerText.trim() === "View Details" &&
        button.closest(".notifications-center")
      )
        state.selectedAt ??= Date.now();
    }
    function bulk(e: KeyboardEvent) {
      if (
        e.isTrusted &&
        e.key === " " &&
        e.target instanceof Element &&
        e.target.closest(
          ".quick-input-widget .quick-input-header > .monaco-checkbox",
        )
      )
        state.bulkKeys.push(Date.now());
    }
    const state: NonNullable<Window["p3WizardFrames"]> = {
      rows: [],
      frame: 0,
      bulkKeys: [],
      detach: () => {
        document.removeEventListener("click", selection, true);
        document.removeEventListener("keydown", bulk, true);
      },
    };
    document.addEventListener("click", selection, true);
    document.addEventListener("keydown", bulk, true);
    window.p3WizardFrames = state;
    const visible = (el: HTMLElement) =>
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      el.getBoundingClientRect().height > 0;
    let prior = "";
    function sample() {
      const prompt =
        Array.from(
          document.querySelectorAll<HTMLInputElement>(
            ".quick-input-widget input[placeholder]",
          ),
        ).find(visible)?.placeholder || "";
      const messages = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".notifications-toasts .notification-list-item-message",
        ),
      )
        .filter(visible)
        .map((el) => el.innerText.trim());
      const signature = JSON.stringify([prompt, messages]);
      if (prior !== signature) {
        state.rows.push({ at: Date.now(), prompt, messages });
        prior = signature;
      }
      state.frame = requestAnimationFrame(sample);
    }
    sample();
  });
  return async (): Promise<WizardFrame[]> =>
    browser.driver.executeScript(function () {
      const state = window.p3WizardFrames;
      if (!state) throw Error("wizard observation lost");
      cancelAnimationFrame(state.frame);
      state.detach();
      delete window.p3WizardFrames;
      return state.rows;
    });
}

// Each fixture starts in an empty workspace. Watching its root catches even a
// short-lived venv directory that no longer exists in the final snapshot.
export function watchEmptyWorkspace(path: string) {
  const before = fs.readdirSync(path);
  if (before.length) throw Error("受控工作区启动前非空");
  const events: { at: number; kind: string; file: string | null }[] = [];
  let problem: Error | undefined;
  const watcher = fs.watch(path, (kind, file) => {
    events.push({ at: Date.now(), kind, file });
  });
  watcher.on("error", (e) => {
    problem = e;
  });
  return () => {
    watcher.close();
    if (problem) throw problem;
    return { before, events, after: fs.readdirSync(path) };
  };
}
