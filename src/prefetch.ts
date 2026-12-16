// Only this Actions step receives GH_TOKEN. Never pass it to the extension or build.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { join } from "node:path";
import { tag, pinned } from "./target";
const { MODE, TARGET, VERSION, RUYI, BACKEND } = process.env;
const mode = MODE === "matrix" ? TARGET?.split("-").at(-1) : MODE;
function cache(repo: string, version: string) {
  if (version !== "latest" && !tag.test(version)) throw Error("无效发行版");
  const route =
    "repos/ruyisdk/" +
    repo +
    "/releases/" +
    (version === "latest" ? "latest" : "tags/" + version);
  const data = execFileSync("gh", ["api", route], {
    timeout: 60000,
    maxBuffer: 16777216,
  });
  const dir = join(".cache", "releases", repo);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(join(dir, version + ".json"), data);
  console.log("Authenticated GitHub metadata", route);
}
if (
  VERSION &&
  !["cli", "release", "control", "baseline", "curl", "upgrade"].includes(
    mode!,
  ) &&
  !pinned.has(VERSION) &&
  !/^[a-f0-9]{40}$/.test(VERSION)
)
  cache("ruyisdk-vscode-extension", VERSION);
if (
  (MODE === "matrix" ? TARGET?.startsWith("real-") : BACKEND === "real") &&
  RUYI &&
  RUYI !== "0.55.0"
)
  cache("ruyi", RUYI);
