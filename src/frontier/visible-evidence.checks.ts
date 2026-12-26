import assert from "node:assert/strict";
import test from "node:test";
import {
  verifyPasted,
  hostCommand,
  verifyVersionView,
} from "./visible-evidence";
test("S016 requires each multilingual selection in a separate edit buffer after paste", () => {
  const x = {
    selected: "新闻\nsample",
    clipboard: "新闻\nsample",
    pasted: "新闻\nsample",
    destination: "Untitled-1",
    blank: true,
  };
  verifyPasted(x);
  for (const bad of [
    { pasted: "新闻" },
    { clipboard: "新闻" },
    { destination: "README.md" },
    { blank: false },
    { pasted: x.pasted + "\n" },
    { selected: "" },
  ])
    assert.throws(() => verifyPasted({ ...x, ...bad }));
});
test("S001 binds both visible version fields to actual output and the same host executable", () => {
  const code = "/tmp/p0-qZ7RF7/vscode/VSCode-linux-x64/code";
  assert.equal(
    hostCommand(code, code.replace(/code$/, "bin/code")),
    code.replace(/code$/, "bin/code") + " --version",
  );
  for (const file of [
    "/tmp/p0-111111/bin/code",
    "/tmp/code;echo",
    "bin/code",
    "../bin/code",
    "/tmp/.x/../bin/code",
    code + "\n",
  ])
    assert.throws(() => hostCommand(code, file));
  const v = {
    host: "1.88.0",
    revision: "a".repeat(40),
    version: "0.1.9-beta.1",
    badge: "v0.1.9-beta.1",
    name: "RuyiSDK",
    terminal: "$ code --version\n1.88.0\n" + "a".repeat(40) + "\nx64\n$",
  };
  verifyVersionView(v);
  for (const bad of [
    { name: "RuyiSDK Utils" },
    { revision: "b".repeat(40) },
    { badge: "0.1.8" },
    { host: "1.88.1" },
    { terminal: "1.88.0" },
    { terminal: "1.88.0\n" + "a".repeat(40) + "\narm64\n" },
    { terminal: v.terminal.replace("1.88.0", "1.88.01") },
  ])
    assert.throws(() => verifyVersionView({ ...v, ...bad }));
});
