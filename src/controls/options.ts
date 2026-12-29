import assert from "node:assert/strict";
import { prompts, visibleVersion } from "./contract";
import type { WizardFrame, Reply } from "./proof";

type Language = keyof typeof prompts;
type Step = { stage: string; at: number; data: any };
type Tool = { name: string; checked: boolean };

function sessions(
  lang: Language,
  id: "S066" | "S068",
  trace: Reply[],
  frames: WizardFrame[],
) {
  const pair = ["profiles", "toolchains"];
  const round = id === "S066" ? 2 : 3;
  assert.deepEqual(
    trace.map((r) => {
      assert.equal(r.kind, id);
      assert.equal(r.code, 0);
      if (r.args.includes("profile-v1")) return "profiles";
      if (r.args.includes("toolchain")) return "toolchains";
      return r.args.join(" ");
    }),
    Array(round).fill(pair).flat(),
    "每次只能分别查询一次配置和工具链，不能创建或安装",
  );
  for (let i = 2; i < trace.length; i++)
    assert.equal(
      trace[i].reply,
      trace[i % 2].reply,
      "两次打开向导的输入发生变化",
    );
  const states = frames.map((f) =>
    f.prompt.includes(prompts[lang].profile)
      ? "profile"
      : Object.values(prompts).some((p) => f.prompt.includes(p.tools))
        ? "tools"
        : "",
  );
  const changed = states.filter((s, i) => s && s !== states[i - 1]);
  assert.deepEqual(
    changed,
    id === "S066"
      ? ["profile", "profile", "tools"]
      : ["profile", "tools", "profile", "tools", "profile", "tools"],
  );
  assert.equal(states.at(-1), "", "选择器仍未关闭");
  return changed;
}

function selections(rows: Tool[], lang: Language, extended = false) {
  assert.ok(
    rows.every(
      (r) =>
        typeof r.checked === "boolean" &&
        r.name.includes(prompts[lang].installed),
    ),
  );
  const key = (r: Tool) => visibleVersion(r.name);
  const available = ["gnu@1.0.0", "gnu@2.0.0", "llvm@7.0.0"];
  if (extended) available.push("clang@9.0.0");
  assert.deepEqual(rows.map(key).sort(), available.sort());
  return rows
    .filter((r) => r.checked)
    .map(key)
    .sort();
}

export function checkProfiles(
  lang: Language,
  steps: Step[],
  trace: Reply[],
  frames: WizardFrame[],
) {
  const states = sessions(lang, "S066", trace, frames);
  assert.deepEqual(
    steps.map((s) => s.stage),
    ["generic", "mismatch", "standard", "available"],
  );
  const profiles = trace[0].reply.split("\n").map((line) => {
    const p = JSON.parse(line).data["profile-v1"];
    return [p.id, p.display_name, p.needed_toolchain_quirks];
  });
  assert.deepEqual(profiles, [
    ["generic", "generic", ["A", "B", "C"]],
    ["standard", "standard", ["A", "B"]],
  ]);
  const visible = ["generic(needsquirks:A,B,C)", "standard(needsquirks:A,B)"];
  for (const pos of [0, 2]) {
    const { selected, rows } = steps[pos].data;
    assert.equal(selected, steps[pos].stage);
    assert.deepEqual(
      rows.map((s: string) => s.replace(/\s/g, "")),
      visible,
    );
    assert.ok(
      trace[pos].at! <= steps[pos].at && steps[pos].at <= trace[pos + 1].at!,
    );
  }
  const message = steps[1].data.text;
  assert.equal(message, prompts[lang].mismatch);
  assert.ok(!frames.some((f) => f.messages.includes(prompts[lang].none)));
  assert.ok(
    frames.some(
      (f) =>
        f.messages.includes(message) &&
        f.at >= trace[1].at! &&
        f.at < trace[2].at!,
    ),
  );
  const offered = steps[3].data as Tool[];
  assert.deepEqual(selections(offered, lang), []);
  return {
    profiles,
    states,
    message,
    tools: offered.map((t) => visibleVersion(t.name)),
  };
}

export function checkBulk(rows: Tool[]) {
  const selected = selections(rows, "en", true);
  assert.equal(selected.length, 3);
  assert.deepEqual(
    selected.map((k) => k.split("@")[0]),
    ["clang", "gnu", "llvm"],
  );
  return selected;
}

export function checkExits(
  steps: Step[],
  trace: Reply[],
  frames: WizardFrame[],
  keys: number[],
) {
  const states = sessions("en", "S068", trace, frames);
  assert.deepEqual(
    steps.map((s) => s.stage),
    ["before", "mouse", "reopen", "keyboard", "cleared", "final"],
  );
  for (const pos of [0, 2, 4, 5])
    assert.deepEqual(selections(steps[pos].data, "en", true), []);
  assert.equal(keys.length, 1, "全选框必须收到一次可信空格键");
  assert.ok(steps[2].at <= keys[0] && keys[0] <= steps[3].at);
  return {
    states,
    mouse: checkBulk(steps[1].data),
    keyboard: checkBulk(steps[3].data),
    keys,
    creates: 0,
  };
}
