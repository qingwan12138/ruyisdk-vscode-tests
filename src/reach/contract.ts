import assert from "node:assert/strict";
import { z } from "zod";

export const subjects = ["S035", "S038", "S061"] as const;
export type subject = (typeof subjects)[number];
export const contract = {
  S035: {
    actions: [
      "selectPackage",
      "holdVersion",
      "install",
      "pendingVersion",
      "cancel",
      "releaseVersion",
      "observeStop",
      "retry",
      "observeRetry",
      "verify",
    ],
    checks: "取消后不再启动安装、不写入，通知关闭，同版本可重试",
  },
  S038: {
    actions: [
      "selectPackage",
      "holdInstall",
      "install",
      "observeBusy",
      "repeatIfEnabled",
      "releaseInstall",
      "observeFinish",
      "refreshAndCheck",
      "verify",
    ],
    checks: "安装中可辨识，同一版本不重复发起写操作，刷新后终态正确",
  },
  S061: {
    actions: [
      "observeOld",
      "holdScan",
      "openFirst",
      "publishInstalled",
      "openSecond",
      "readNew",
      "releaseScan",
      "readLate",
      "confirmLatest",
      "verify",
    ],
    checks: "后返回的旧检查不能让已满足的更新建议重新出现",
  },
};
export function focus(
  mode: string,
  o: {
    case?: string;
    backend: string;
    version?: string;
    module?: string;
    commit?: string;
    vsix?: string;
    "ruyi-version"?: string;
  },
  conflict: boolean,
) {
  if (!o.case?.startsWith("P3-VERIFY-")) return;
  const id = z.enum(subjects).parse(o.case.slice("P3-VERIFY-".length));
  if (
    mode !== "ui" ||
    conflict ||
    o.module ||
    o.commit ||
    o.vsix ||
    o.backend !== "real" ||
    (o.version !== "0.1.9-beta.1" &&
      !(id === "S038" && o.version === "0.1.8")) ||
    o["ruyi-version"] !== (id === "S061" ? "0.54.0" : "0.55.0")
  )
    throw Error("仅接受已审核的真实后端、官方 VSIX 和独立用例");
  return {
    id: o.case,
    steps: contract[id].actions,
    checks: contract[id].checks,
    key: id,
  };
}
// Closed grammar. Never import, transpile to executable JavaScript, or eval
// untrusted source. Only validated operation names reach the UI adapter.
export function decode(id: subject, body: string) {
  return decodeUI(id, body, contract[id].actions);
}
export function decodeUI(
  id: string,
  body: string,
  required: readonly string[],
) {
  assert.match(
    id,
    /^(?:S035|S038|S061|I312|I313|S007|S008|S037|S051|S053|S074)$/,
  );
  const head = "export async function " + id + "(ui: Driver): Promise<void>";
  const text = body.trim();
  assert.ok(text.startsWith(head) && text.length < 1800);
  const rest = text.slice(head.length).trim();
  assert.ok(rest.startsWith("{") && rest.endsWith("}"));
  let input = rest.slice(1, -1).trim();
  const ops: string[] = [];
  while (input) {
    const match = /^await ui\.([A-Za-z]+)\(\);/.exec(input);
    if (!match) throw Error("未授权的测试代码");
    ops.push(match[1]);
    input = input.slice(match[0].length).trim();
  }
  assert.deepEqual(
    ops.filter((x) => x !== "capture"),
    required,
  );
  assert.ok(ops.length > required.length && ops.length <= required.length + 6);
  assert.ok(
    ops[0] !== "capture" &&
      ops.at(-1) === "verify" &&
      !ops.some((s, i) => s === "capture" && ops[i - 1] === "capture"),
  );
  return ops;
}
export const scenario = z.strictObject({
  id: z.enum(subjects),
  typescript: z.string().min(90).max(1800),
  hypothesis: z.string().min(5).max(500),
  counterexample: z.string().min(5).max(500),
  limitation: z.string().min(5).max(500),
});
export const proposal = z.strictObject({ tests: z.array(scenario).length(3) });
export function lower(raw: unknown) {
  const { tests } = proposal.parse(raw);
  assert.deepEqual(tests.map((t) => t.id).sort(), subjects);
  return tests.map((t) => ({ ...t, ops: decode(t.id, t.typescript) }));
}
