import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkEmpty,
  checkRecording,
  checkLifecycle,
  type Reply,
} from "./proof";
import { prompts, wizardLanguage } from "./contract";

test("S065 language scope is explicit; translated controls cannot silently fall back", () => {
  assert.equal(wizardLanguage("P3-S065"), "en");
  assert.equal(wizardLanguage("P3-S065", "zh-cn"), "zh-cn");
  assert.equal(wizardLanguage("P3-S066", "zh-cn"), "zh-cn");
  for (const id of [undefined, "P3-S067", "S065", "PKG-271"])
    assert.throws(() => wizardLanguage(id, "zh-cn"));
  assert.throws(() => wizardLanguage("P3-S065", "zh"));
});

for (const lang of ["en", "zh-cn"] as const)
  test(
    "S065 requires both failures, no transient writes and a visible recovered picker " +
      lang,
    () => {
      const p = prompts[lang];
      const frames = [p.profile, "", p.profile, "", p.profile, p.tools].map(
        (prompt, at) => ({
          at,
          prompt,
          messages: at === 1 || at === 3 ? [p.none] : [],
        }),
      );
      const trace = ["empty", "foreign", "recovered"].flatMap((kind, i) => [
        {
          kind,
          code: 0,
          args: ["entity", "profile-v1"],
          reply: "generic",
          at: 2 * i,
        },
        {
          kind,
          at: 2 * i + 1,
          code: 0,
          args: ["--category-is", "toolchain"],
          reply:
            i === 0
              ? ""
              : i === 1
                ? '{"vers":[{"remarks":["no-binary-for-current-host"]}]}'
                : "eligible",
        },
      ]);
      const writes = { before: [], after: [], events: [] };
      checkEmpty(lang, frames, trace, writes);
      assert.throws(() =>
        checkEmpty(
          lang,
          frames.map((f, i) => (i === 3 ? { ...f, messages: [] } : f)),
          trace,
          writes,
        ),
      );
      assert.throws(() => checkEmpty(lang, frames.slice(0, -1), trace, writes));
      assert.throws(() => checkEmpty(lang, frames, trace.slice(1), writes));
      assert.throws(() =>
        checkEmpty(lang, frames, trace, {
          ...writes,
          events: [{ kind: "rename" }],
        }),
      );
      assert.throws(() =>
        checkEmpty(lang, frames, trace, { ...writes, after: ["venv"] }),
      );
      assert.throws(() =>
        checkEmpty(
          lang,
          [frames[0], frames[5], ...frames.slice(1)],
          trace,
          writes,
        ),
      );
      assert.throws(() =>
        checkEmpty(
          lang,
          frames,
          [...trace, { ...trace[0], args: ["venv"] }],
          writes,
        ),
      );
    },
  );

test("S067 requires decoded frames spanning all seven selection states in sequence", () => {
  const video = {
    start: 1000,
    stop: 7000,
    frames: 36,
    seconds: 6,
    width: 1440,
    height: 1000,
    sha256: "c".repeat(64),
  };
  const steps = [
    "before",
    "first",
    "two",
    "upgrade",
    "filter",
    "switch-back",
    "restore",
  ].map((stage, i) => ({ stage, at: 1500 + 800 * i }));
  checkRecording(video, steps);
  for (const bad of [
    { seconds: 4 },
    { frames: 1 },
    { start: 1800 },
    { stop: 5000 },
    { frames: NaN },
    { width: 1280 },
    { frames: 35.5 },
    { sha256: "" },
  ])
    assert.throws(() => checkRecording({ ...video, ...bad }, steps));
  assert.throws(() => checkRecording(video, steps.slice(1)));
  assert.throws(() => checkRecording(video, [...steps].reverse()));
});

test("S073 needs real visible closure, inactive tree, retry success and delayed selection in order", () => {
  const frames = [
    "Creating venv: Initializing...",
    "Failed to create venv",
    "",
    "Venv created successfully.",
  ].map((v, i) => ({
    at: [1200, 2200, 3300, 4100][i],
    messages: [v],
    prompt: "",
  }));
  const trace: Reply[] = [
    {
      kind: "S073",
      args: ["venv", "./p3-first"],
      code: 1,
      reply: "error",
      at: 2000,
    },
    {
      kind: "retry-create",
      args: ["venv", "./p3-next"],
      code: 0,
      reply: "ok",
      at: 4000,
    },
  ];
  const before = { rows: [], active: "No Active Venv", at: 1 };
  const state = {
    before,
    afterFailure: { ...before, at: 3 },
    inbox: ["Failed to create venv"],
    retryAt: 3100,
    selectStart: 4700,
    selectedAt: 4750,
    selectEnd: 4800,
  };
  assert.equal(checkLifecycle(frames, trace, state).delayMs, 200);
  for (const bad of [
    { selectStart: 2100 },
    { selectedAt: 4900 },
    { inbox: [] },
    { inbox: ["Failed to create venv", "Creating venv: Initializing..."] },
    { retryAt: 1000 },
    { afterFailure: { ...before, at: 3, active: "p3-first" } },
    { afterFailure: { ...before, at: 3, rows: ["p3-first"] } },
  ])
    assert.throws(() => checkLifecycle(frames, trace, { ...state, ...bad }));
  assert.throws(() => checkLifecycle(frames.slice(1), trace, state));
  assert.throws(() => checkLifecycle(frames.slice(0, 3), trace, state));
  assert.throws(() =>
    checkLifecycle(
      frames.map((f, i) =>
        i === 1
          ? { ...f, messages: [...f.messages, "Venv created successfully."] }
          : f,
      ),
      trace,
      state,
    ),
  );
  assert.throws(() =>
    checkLifecycle(
      frames.map((f, i) =>
        i < 3 ? { ...f, messages: [...f.messages, "Creating venv"] } : f,
      ),
      trace,
      state,
    ),
  );
  assert.throws(() => checkLifecycle(frames, [trace[0]], state));
});
