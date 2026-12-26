import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { sha, checkText } from "../planner/input";
import { matchText, missText } from "./judge";

export const filename = "src/generated/s042.ts";
export const header =
  'import type { SearchDriver } from "../author/contract";\n';
export const locators = [
  "input",
  "input[role=combobox]",
  "input[type=text]",
  "input[type=search]",
  "input[role=searchbox]",
  ".monaco-inputbox input",
];
// Every UI observation is checked again by the separate judge. A test cannot declare success.
export const flow = [
  ["index"],
  ["observe", "start"],
  ["click", "Search Packages"],
  ["fill", "*", matchText],
  ["confirm"],
  ["observe", "match"],
  ["expand", "emulator"],
  ["observe", "expanded"],
  ["click", "Search Packages"],
  ["fill", "*", missText],
  ["confirm"],
  ["observe", "absent"],
  ["click", "Clear Package Search"],
  ["observe", "restored"],
];
const allowedFields = new Set([
  "name",
  "category",
  "message",
  "children",
  "roots",
  "falseEmpty",
]);
const functions = new Set(["map", "filter", "sort", "includes", "toLowerCase"]);
function must(condition: unknown): asserts condition {
  if (!condition) throw Error("候选超出允许语法或冻结的 S042 测试边界");
}
export function checkSource(code: string) {
  checkText(code);
  must(
    Buffer.byteLength(code) < 8000 &&
      /^[\x20-\x7e\n]+$/.test(code) &&
      !/(\\|\/|\x60|@|#)/.test(code),
  );
  const file = ts.createSourceFile(
    "s042.ts",
    code,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS,
  );
  const fn = file.statements[0];
  must(
    !(file as any).parseDiagnostics.length &&
      file.statements.length === 1 &&
      ts.isFunctionDeclaration(fn) &&
      fn.body &&
      fn.body.statements.length <= 48,
  );
  must(
    code.slice(0, fn.body.getStart(file)).trim() ===
      "export async function scenario(t: SearchDriver): Promise<void>",
  );
  const seen = new Set<string>();
  const assertions: string[] = [],
    ops: string[][] = [],
    changes: { from: number; to: number; locator: string }[] = [];
  const observed = new Set<string>();
  const local = (n: ts.BindingName) => {
    must(
      ts.isIdentifier(n) &&
        /^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(n.text) &&
        ![
          "t",
          "process",
          "globalThis",
          "require",
          "exports",
          "module",
          "constructor",
          "eval",
          "Function",
          "arguments",
        ].includes(n.text) &&
        !seen.has(n.text),
    );
    return n.text;
  };
  function pure(node: ts.Expression, depth = 0): void {
    must(depth < 14);
    const child = (n: ts.Expression) => pure(n, depth + 1);
    if (ts.isStringLiteral(node)) {
      must(node.text.length <= 124);
      return;
    }
    if (
      node.kind === ts.SyntaxKind.TrueKeyword ||
      node.kind === ts.SyntaxKind.FalseKeyword
    )
      return;
    if (ts.isIdentifier(node)) {
      must(seen.has(node.text));
      return;
    }
    if (ts.isArrayLiteralExpression(node)) {
      must(node.elements.length <= 12);
      node.elements.forEach(child);
      return;
    }
    if (ts.isParenthesizedExpression(node)) {
      child(node.expression);
      return;
    }
    if (ts.isPropertyAccessExpression(node)) {
      must(!node.questionDotToken && allowedFields.has(node.name.text));
      child(node.expression);
      return;
    }
    if (ts.isBinaryExpression(node)) {
      must(
        [
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          ts.SyntaxKind.AmpersandAmpersandToken,
          ts.SyntaxKind.BarBarToken,
        ].includes(node.operatorToken.kind),
      );
      child(node.left);
      child(node.right);
      return;
    }
    must(
      ts.isCallExpression(node) &&
        !node.questionDotToken &&
        !node.typeArguments &&
        ts.isPropertyAccessExpression(node.expression) &&
        !node.expression.questionDotToken,
    );
    const method = node.expression.name.text;
    must(functions.has(method));
    child(node.expression.expression);
    if (method === "map" || method === "filter") {
      const f = node.arguments[0];
      must(
        node.arguments.length === 1 &&
          ts.isArrowFunction(f) &&
          !f.modifiers &&
          !f.typeParameters &&
          !f.type &&
          f.parameters.length === 1 &&
          !f.parameters[0].initializer &&
          !f.parameters[0].type &&
          !f.parameters[0].dotDotDotToken &&
          !ts.isBlock(f.body),
      );
      const arg = local(f.parameters[0].name);
      seen.add(arg);
      child(f.body);
      seen.delete(arg);
    } else if (method === "includes") {
      must(node.arguments.length === 1);
      child(node.arguments[0]);
    } else must(node.arguments.length === 0);
  }
  for (const stmt of fn.body.statements) {
    let ex: ts.Expression,
      declare = "";
    if (ts.isVariableStatement(stmt)) {
      must(
        !stmt.modifiers &&
          stmt.declarationList.flags & ts.NodeFlags.Const &&
          stmt.declarationList.declarations.length === 1,
      );
      const decl = stmt.declarationList.declarations[0];
      must(decl.initializer && !decl.type && !decl.exclamationToken);
      declare = local(decl.name);
      ex = decl.initializer;
    } else {
      must(ts.isExpressionStatement(stmt));
      ex = stmt.expression;
    }
    if (ts.isAwaitExpression(ex) || !declare) {
      const wait = ts.isAwaitExpression(ex);
      const call = ts.isAwaitExpression(ex) ? ex.expression : ex;
      must(
        ts.isCallExpression(call) &&
          !call.typeArguments &&
          !call.questionDotToken &&
          ts.isPropertyAccessExpression(call.expression) &&
          !call.expression.questionDotToken &&
          ts.isIdentifier(call.expression.expression) &&
          call.expression.expression.text === "t",
      );
      const method = call.expression.name.text;
      if (method === "equal") {
        must(!wait && !declare && call.arguments.length === 2);
        for (const x of call.arguments) pure(x);
        const actual = call.arguments[0];
        must(
          ts.isPropertyAccessExpression(actual) &&
            ts.isIdentifier(actual.expression) &&
            observed.has(actual.expression.text),
        );
        assertions.push(stmt.getText(file));
      } else {
        must(
          wait && !!declare === (method === "observe" || method === "index"),
        );
        if (method === "observe") observed.add(declare);
        const op = [method];
        for (const [i, x] of call.arguments.entries()) {
          must(ts.isStringLiteral(x));
          if (method === "fill" && i === 0) {
            must(locators.includes(x.text));
            changes.push({
              from: x.getStart(file),
              to: x.end,
              locator: x.text,
            });
            op.push("*");
          } else op.push(x.text);
        }
        ops.push(op);
      }
    } else pure(ex);
    if (declare) seen.add(declare);
  }
  assert.deepEqual(ops, flow, "输入、顺序或证据要求变化");
  must(
    assertions.length >= 10 &&
      new Set(assertions).size === assertions.length &&
      observed.size === 5 &&
      code.includes(".filter(") &&
      code.includes(".map("),
  );
  function rewritten(s: string) {
    return changes
      .slice()
      .reverse()
      .reduce(
        (src, token) => src.slice(0, token.from) + s + src.slice(token.to),
        code,
      );
  }
  return {
    codeHash: sha(code),
    businessHash: sha(rewritten('"FROZEN-LOCATOR"')),
    assertionHash: sha(JSON.stringify(assertions)),
    assertions,
    locators: changes.map((x) => x.locator),
    rewritten,
  };
}
export function freeze(original: string, repaired: string) {
  const a = checkSource(original),
    b = checkSource(repaired);
  assert.equal(a.businessHash, b.businessHash, "拒绝修改定位器以外的源码");
  assert.equal(a.assertionHash, b.assertionHash, "拒绝变更断言");
  assert.notDeepEqual(a.locators, b.locators, "修复没有变化");
  return b;
}
export function induce(original: string) {
  const a = checkSource(original);
  const broken = a.rewritten('"input[role=searchbox]"');
  freeze(original, broken);
  return broken;
}
export function compileSource(code: string) {
  const audit = checkSource(code);
  const dir = fs.mkdtempSync(join(tmpdir(), "p3-typecheck-"));
  try {
    const file = join(dir, "case.ts");
    fs.copyFileSync("src/author/contract.ts", join(dir, "contract.ts"));
    fs.writeFileSync(
      file,
      header.replace("../author/contract", "./contract") + code,
    );
    const p = ts.createProgram([file], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true,
      types: [],
      lib: ["lib.es2022.d.ts"],
      skipLibCheck: true,
      noEmit: true,
      noImplicitReturns: true,
      noUnusedLocals: true,
    });
    const errors = ts.getPreEmitDiagnostics(p);
    if (errors.length)
      throw Error(
        "候选独立类型检查失败 TS" +
          errors[0].code +
          " " +
          ts.flattenDiagnosticMessageText(errors[0].messageText, " "),
      );
    return audit;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
