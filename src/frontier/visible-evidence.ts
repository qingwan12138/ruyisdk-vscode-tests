import assert from "node:assert/strict";
import { posix } from "node:path";

export function verifyPasted(e: {
  selected: string;
  clipboard: string;
  pasted: string;
  destination: string;
  blank: boolean;
}) {
  assert.match(e.destination, /^Untitled-\d+$/);
  assert.ok(
    e.blank && e.selected.includes("\n"),
    "需要独立空白缓冲区和多行选区",
  );
  assert.equal(e.clipboard, e.selected, "粘贴前的剪贴板与实际选区不一致");
  assert.equal(e.pasted, e.selected, "粘贴后的编辑器内容与实际选区不一致");
}
export function hostCommand(code: string, cli: string) {
  assert.ok(
    /^\/[A-Za-z0-9._+/-]+\/code$/.test(code) &&
      posix.normalize(code) === code &&
      !code.includes("\n"),
  );
  assert.equal(cli, posix.join(posix.dirname(code), "bin", "code"));
  return cli + " --version";
}
export function verifyVersionView(e: {
  host: string;
  revision: string;
  version: string;
  badge: string;
  name: string;
  terminal: string;
}) {
  assert.equal(e.host, "1.88.0");
  assert.match(e.revision, /^[a-f0-9]{40}$/);
  assert.ok(["0.1.8", "0.1.9-beta.1"].includes(e.version));
  assert.equal(e.name, "RuyiSDK");
  assert.equal(e.badge, "v" + e.version);
  const lines = e.terminal.split(/\r?\n/).map((line) => line.trim());
  assert.ok(
    lines.some(
      (line, i) =>
        line === e.host &&
        lines[i + 1] === e.revision &&
        lines[i + 2] === "x64",
    ),
    "集成终端中缺少真实版本、提交和架构",
  );
}
