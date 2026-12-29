import assert from "node:assert/strict";
import { test } from "node:test";
import { checkExits, checkProfiles } from "./options";
import { prompts } from "./contract";

const trace = (kind: string, n: number) =>
  Array.from({ length: n * 2 }, (_, i) => ({
    kind,
    at: i * 10,
    code: 0,
    args: [i % 2 ? "toolchain" : "profile-v1"],
    reply:
      i % 2
        ? "tools"
        : ["generic", "standard"]
            .map((id, i) =>
              JSON.stringify({
                data: {
                  "profile-v1": {
                    id,
                    display_name: id,
                    needed_toolchain_quirks: i ? ["A", "B"] : ["A", "B", "C"],
                  },
                },
              }),
            )
            .join("\n"),
  }));
const choices = (installed: string, flags: boolean[]) =>
  flags.map((checked, i) => ({
    checked,
    name:
      ["gnuv2.0.0", "gnuv1.0.0", "llvmv7.0.0", "clangv9.0.0"][i] +
      " Legacy " +
      installed,
  }));
for (const lang of ["en", "zh-cn"] as const)
  test("S066 requires same two profiles and actual switch · " + lang, () => {
    const p = prompts[lang];
    const rows = [
      "generic (needs quirks: A, B, C)",
      "standard (needs quirks: A, B)",
    ];
    const steps = [
      { stage: "generic", at: 5, data: { selected: "generic", rows } },
      { stage: "mismatch", at: 15, data: { text: p.mismatch } },
      { stage: "standard", at: 25, data: { selected: "standard", rows } },
      {
        stage: "available",
        at: 35,
        data: choices(p.installed, [false, false, false]),
      },
    ];
    const frames = [p.profile, "", p.profile, p.tools, ""].map((prompt, i) => ({
      at: 5 + 10 * i,
      prompt,
      messages: i === 1 ? [p.mismatch] : [],
    }));
    const calls = trace("S066", 2);
    checkProfiles(lang, steps, calls, frames);
    for (const bad of [0, 1]) {
      const altered = structuredClone(calls);
      altered[bad + 2].reply += " ";
      assert.throws(() => checkProfiles(lang, steps, altered, frames));
    }
    assert.throws(() =>
      checkProfiles(lang, steps, calls, [
        ...frames,
        { at: 56, prompt: "", messages: [p.none] },
      ]),
    );
    const wrong = structuredClone(steps);
    wrong[2].data = { selected: "generic", rows };
    assert.throws(() => checkProfiles(lang, wrong, calls, frames));
    wrong[2] = steps[2];
    wrong[1].data = { text: p.none };
    assert.throws(() => checkProfiles(lang, wrong, calls, frames));
  });

test("S068 permits either GNU on select-all, requires both other tools and clean reopening", () => {
  const p = prompts.en,
    calls = trace("S068", 3);
  const frames = Array(3)
    .fill([p.profile, p.tools, ""])
    .flat()
    .map((prompt, at) => ({ at, prompt, messages: [] }));
  const steps = [
    "before",
    "mouse",
    "reopen",
    "keyboard",
    "cleared",
    "final",
  ].map((stage, i) => ({
    stage,
    at: i * 10,
    data: choices(
      "Installed",
      i === 1
        ? [true, false, true, true]
        : i === 3
          ? [false, true, true, true]
          : [false, false, false, false],
    ),
  }));
  checkExits(steps, calls, frames, [24]);
  for (const key of [[], [1], [25, 26], [31]])
    assert.throws(() => checkExits(steps, calls, frames, key));
  for (const [step, k] of [
    [0, 1],
    [1, 1],
    [1, 3],
    [2, 1],
    [3, 2],
    [4, 0],
    [5, 3],
  ]) {
    const mutated = structuredClone(steps);
    mutated[step].data[k].checked = !mutated[step].data[k].checked;
    assert.throws(() => checkExits(mutated, calls, frames, [24]));
  }
  assert.throws(() => checkExits(steps, calls, frames.slice(3), [24]));
  assert.throws(() => checkExits(steps, [...calls, calls[1]], frames, [24]));
});
