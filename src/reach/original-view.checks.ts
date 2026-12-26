import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { renderOriginal, type OriginalCard } from "./original-view";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const digest = sha(png);
const pictures = new Map([[digest, png]]);
function card(changes: Partial<OriginalCard> = {}): OriginalCard {
  return {
    id: "I312",
    run: "10000001",
    commit: "a".repeat(40),
    version: "0.1.9-beta.1",
    ruyi: "0.55.0",
    vscode: "1.149.0",
    pkg: "qemu-system-riscv-upstream",
    status: "failed",
    cause: "仅知断言失败，原问题待核对",
    facts: [{ name: "传输字节", value: "1024 → 2048" }],
    faults: ["界面断言未满足"],
    hash: "b".repeat(64),
    files: { "cancel.png": digest, "raw.log": "c".repeat(64) },
    screens: [{ stage: "取消后", file: "cancel.png" }],
    ...changes,
  };
}

test("retains first failures, actual conditions and separate issue and Actions links", () => {
  const html = renderOriginal(
    [
      card(),
      card({
        status: "passed",
        faults: [],
        cause: "本轮符合预期",
        run: "10000002",
      }),
      card({
        id: "I313",
        status: "blocked",
        cause: "缺少传输证据",
        run: "10000003",
        faults: [],
      }),
    ],
    pictures,
  );
  assert.match(html, /取消安装被提示为“安装失败”/);
  assert.match(html, /0\.1\.9-beta\.1 安装过程中左侧包树不再显示“安装中”状态/);
  for (const number of [312, 313])
    assert.ok(
      html.includes(
        "https://github.com/ruyisdk/ruyisdk-vscode-extension/issues/" + number,
      ),
    );
  for (const run of ["10000001", "10000002", "10000003"])
    assert.ok(
      html.includes(
        "https://github.com/qingwan12138/ruyisdk-vscode-tests/actions/runs/" +
          run,
      ),
    );
  for (const text of [
    "1.134.0",
    "1.149.0",
    "0.55.0",
    "qemu-system-riscv-upstream",
    "传输字节",
    "1024 → 2048",
    "界面断言未满足",
    "缺少传输证据",
    "本轮符合预期",
    "仅知断言失败，原问题待核对",
    card().hash,
    card().commit,
    card().files["raw.log"],
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /确认复现|已命中上游/);
  assert.match(html, /<footer[\s\S]*#312[\s\S]*S035[\s\S]*#313[\s\S]*S038/);
  assert.equal(html.match(/<article\b/g)?.length, 3);
});

test("only referenced and digest-matched PNGs appear in the supplied stage order", () => {
  const proof = card({
    screens: [
      { stage: "下载开始", file: "absent.png" },
      { stage: "取消后", file: "cancel.png" },
    ],
  });
  const html = renderOriginal([proof], pictures);
  assert.ok(html.indexOf("下载开始") < html.indexOf("取消后"));
  assert.ok(html.includes("未收录"));
  assert.ok(html.includes("data:image/png;base64," + png.toString("base64")));
  assert.match(html, /<dialog\b/);
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(
    html,
    /unsafe-inline|<script[^>]*\bsrc=|<img[^>]*\bsrc="(?:https?:|file:)/,
  );
  for (const bytes of [
    Buffer.from("<svg onload='alert(1)'/>"),
    png.subarray(0, 16),
  ]) {
    const bad = card({ files: { "cancel.png": sha(bytes) } });
    const invalid = renderOriginal(
      [bad],
      new Map([[sha(bytes), bytes], ...pictures]),
    );
    assert.doesNotMatch(invalid, /data:image\//);
    assert.match(invalid, /未收录/);
  }
  assert.doesNotMatch(
    renderOriginal([proof], new Map([[digest, Buffer.concat([png, png])]])),
    /data:image\//,
  );
});

test("untrusted evidence never adds active markup, CSS selectors, links or program text", () => {
  const payload =
    '"><img src=x onerror=alert(1)></script><script>evil()</script>';
  const data = card({
    cause: payload,
    status: payload,
    version: payload,
    commit: payload,
    ruyi: payload,
    vscode: payload,
    pkg: payload,
    hash: payload,
    facts: [{ name: payload, value: payload }],
    faults: [payload],
    files: { [payload]: digest },
    screens: [{ file: payload, stage: payload }],
  });
  const html = renderOriginal([data], pictures);
  assert.ok(html.includes("&lt;img"));
  assert.doesNotMatch(html, /<img src=x|<script>evil|<style>evil/);
  for (const [, tag, body] of html.matchAll(
    /<(script|style)>([\s\S]*?)<\/\1>/g,
  )) {
    const key = createHash("sha256").update(body).digest("base64");
    assert.ok(html.includes(tag + "-src 'sha256-" + key + "'"));
    assert.ok(!body.includes("evil()"));
  }
  assert.throws(() =>
    renderOriginal([card({ run: '1" onclick="evil()' })], pictures),
  );
  assert.throws(() =>
    renderOriginal([card({ id: "S038" as OriginalCard["id"] })], pictures),
  );
  assert.throws(() =>
    renderOriginal(
      [card({ id: ["I312"] as unknown as OriginalCard["id"] })],
      pictures,
    ),
  );
});

test("no evidence never fabricates successful checks or another issue", () => {
  const data = card({
    id: "I313",
    status: "not-run",
    cause: "",
    facts: [],
    faults: [],
    screens: [],
    files: {},
    pkg: undefined,
  });
  const html = renderOriginal([data], pictures);
  assert.match(html, /未执行/);
  assert.doesNotMatch(html, /本次实测|实测记录/);
  assert.match(html, /受限 TypeScript 程序/);
  assert.match(html, /待核对/);
  assert.match(html, /未收录/);
  assert.doesNotMatch(html, /issues\/312|data:image\/|undefined|原问题已复现/);
  assert.match(renderOriginal([], pictures), /暂无复验记录/);
});

test("the evidence sequence translates the UI adapter's stages without losing original file references", () => {
  const html = renderOriginal(
    [
      card({
        id: "I313",
        screens: [
          { stage: "observeTransfer", file: "I313-1-observeTransfer.png" },
          { stage: "inspectRow", file: "I313-2-inspectRow.png" },
          { stage: "checkState", file: "I313-3-checkState.png" },
        ],
      }),
    ],
    new Map(),
  );
  for (const text of [
    "确认下载进度",
    "查看版本行",
    "核对终态",
    "I313-2-inspectRow.png",
  ])
    assert.ok(html.includes(text), text);
});
