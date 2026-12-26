import test from "node:test";
import assert from "node:assert/strict";
import { Blocked } from "../results";
import {
  commands,
  contexts,
  inspectPalette,
  paletteFaults,
  menuFaults,
  repoFaults,
  type Palette,
} from "./menu-judge";

function sample(control: boolean, locale: "zh-cn" | "en") {
  const titles = commands(locale);
  return Object.fromEntries(
    contexts.map((k) => [
      k,
      titles.map((title, i) => ({
        title,
        text:
          control || i >= 6
            ? title
            : locale === "en"
              ? "No matching commands"
              : "没有匹配的命令",
      })),
    ]),
  ) as Palette;
}
test("S007 requires six independent localized negatives and two global positives in each context", () => {
  for (const locale of ["en", "zh-cn"] as const) {
    const target = sample(false, locale),
      base = sample(true, locale);
    assert.deepEqual(paletteFaults(target, locale, false), []);
    assert.deepEqual(paletteFaults(base, locale, true), []);
    assert.equal(paletteFaults(base, locale, false).length, 24);
    assert.equal(paletteFaults(target, locale, true).length, 24);
    for (const k of contexts) {
      target[k][3] = base[k][3];
      target[k][6].text = "No matching commands";
    }
    assert.equal(paletteFaults(target, locale, false).length, 8);
  }
});
test("S007 rejects empty, fuzzy, missing, duplicate or mismatched language evidence", () => {
  const title = commands("en")[1];
  for (const s of ["", title + " Other", "No results pending", "Git: " + title])
    assert.equal(inspectPalette(title, s), undefined);
  assert.equal(inspectPalette(title, "No matching commands"), false);
  assert.equal(
    inspectPalette(title, title + "\nNo matching commands"),
    undefined,
  );
  assert.equal(inspectPalette(title, title), true);
  assert.equal(
    inspectPalette(title, "RuyiSDK: Create a New Venv", false),
    undefined,
  );
  assert.equal(
    inspectPalette(title, "RuyiSDK: Create a New Venv", true),
    false,
  );
  const a = sample(false, "en");
  assert.throws(() => paletteFaults(a, "zh-cn", false), Blocked);
  a.venv.pop();
  assert.throws(() => paletteFaults(a, "en", false), Blocked);
  a.venv.push(a.venv[0]);
  assert.throws(() => paletteFaults(a, "en", false), Blocked);
});
test("S008 requires state-specific repository operations and zero changes after cancellation", () => {
  const choices = ["Set Priority", "Remove", "Disable"];
  assert.deepEqual(
    repoFaults({
      active: true,
      choices,
      priorityCancelled: true,
      unchanged: true,
    }),
    [],
  );
  assert.deepEqual(
    repoFaults({
      active: false,
      choices: ["Remove", "Set Priority", "Enable"],
      priorityCancelled: true,
      unchanged: true,
    }),
    [],
  );
  for (const bad of [
    choices.slice(1),
    choices.slice(0, 2),
    ["Set Priority", "Disable"],
    choices.concat("Enable"),
  ])
    assert.ok(
      repoFaults({
        active: true,
        choices: bad,
        priorityCancelled: true,
        unchanged: true,
      }).length,
    );
  assert.ok(
    repoFaults({
      active: false,
      choices,
      priorityCancelled: false,
      unchanged: false,
    }).length >= 3,
  );
});
test("S008 clipboard must identify the exact CLI package including category and version", () => {
  const ok = {
    pkg: "emulator/qemu",
    version: "1.0.1",
    clipboard: "emulator/qemu(1.0.1)",
    copied: true,
    cancel: true,
    unchanged: true,
    seed: true,
    mutations: [],
  };
  assert.deepEqual(menuFaults(ok), []);
  for (const change of [
    { clipboard: "qemu(1.0.1)" },
    { clipboard: "emulator/qemu(1.0.2)" },
    { copied: false },
    { cancel: false },
    { seed: false },
    { unchanged: false },
    { mutations: [["repo", "enable", "testlocal"]] },
  ])
    assert.ok(menuFaults({ ...ok, ...change }).length);
});
