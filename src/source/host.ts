import { fixtures } from "./fixtures";
import { host } from "../explore/protocol";
import fs from "node:fs";
import { gapTests } from "./gaps";
export async function run() {
  const vscode = require("vscode");
  if (vscode.version !== host || vscode.env.language !== "en")
    throw Error(
      "错误的测试宿主或语言 " + vscode.version + " " + vscode.env.language,
    );
  const result = await (process.env.P3_GAP_TESTS === "1" ? gapTests : fixtures)(
    (key, ...args) => vscode.l10n.t(key, ...args),
    vscode.version,
  );
  fs.writeFileSync(process.env.P3_FIXTURE_OUTPUT!, JSON.stringify(result), {
    flag: "wx",
  });
}
