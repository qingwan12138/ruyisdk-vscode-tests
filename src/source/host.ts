import { fixtures } from "./fixtures";
import { host } from "../explore/protocol";
import fs from "node:fs";
import { gapTests } from "./gaps";
export async function run() {
  try {
    await execute();
  } catch (error) {
    fs.writeFileSync(
      process.env.P3_FIXTURE_OUTPUT! + ".error",
      String(error).slice(0, 1000),
      { flag: "wx" },
    );
    throw error;
  }
}
async function execute() {
  const vscode = require("vscode");
  if (vscode.version !== host || vscode.env.language !== "en")
    throw Error(
      "错误的测试宿主或语言 " + vscode.version + " " + vscode.env.language,
    );
  const result = await (
    ["1", "2"].includes(process.env.P3_GAP_TESTS ?? "") ? gapTests : fixtures
  )(
    (key, ...args) => vscode.l10n.t(key, ...args),
    vscode.version,
    process.env.P3_GAP_TESTS === "2",
  );
  fs.writeFileSync(process.env.P3_FIXTURE_OUTPUT!, JSON.stringify(result), {
    flag: "wx",
  });
}
