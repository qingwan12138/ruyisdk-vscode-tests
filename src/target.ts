import { Open } from "unzipper";
import { join, resolve } from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { SpawnSyncReturns } from "node:child_process";
export const control = "9c1d909e3d5778e2ffeeb2a57b0cc0c148aaeef7";
const upstream = "ruyisdk/ruyisdk-vscode-extension";
export const id = "ruyisdk.ruyisdk-vscode-extension";
const stableDigest =
  "4b2b7882481d00e4147d67fc675f6b82349f67d7481ae214f402a439ea95d223";
export const hash = (f: string) =>
  createHash("sha256").update(fs.readFileSync(f)).digest("hex");
export const tag = /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?$/;
export type Tools = {
  dir: string;
  cache: string;
  run: (
    file: string,
    args: string[],
    cwd?: string,
    check?: boolean,
  ) => SpawnSyncReturns<string>;
  fetch: (url: string, file: string, digest?: string) => void;
};
export type Source = { version?: string; commit?: string; vsix?: string };
export function validate(o: Source, baseline = false) {
  if (
    [o.version, o.commit, o.vsix].filter((x) => x !== undefined).length > 1 ||
    o.vsix === "" ||
    (o.commit !== undefined && !/^[a-f0-9]{40}$/.test(o.commit)) ||
    (o.version !== undefined && o.version !== "latest" && !tag.test(o.version))
  )
    throw Error("请选择一个版本、VSIX 或完整提交 SHA");
  if (baseline && o.version !== "0.1.8" && o.commit !== control)
    throw Error("历史对照只支持固定的两个目标");
}
export function metadata(repo: string, version: string, { run }: Tools) {
  assert.ok(version === "latest" || tag.test(version));
  const route =
    "repos/" +
    repo +
    "/releases/" +
    (version === "latest" ? "latest" : "tags/" + version);
  const gh = process.env.RUYI_TEST_GH;
  const item = JSON.parse(
    gh
      ? run(gh, ["api", route]).stdout
      : run("curl", [
          "-fsSL",
          "--retry",
          "3",
          "--max-time",
          "60",
          "https://api.github.com/" + route,
        ]).stdout,
  );
  assert.ok(
    !item.draft &&
      tag.test(item.tag_name) &&
      (version === "latest" ? !item.prerelease : item.tag_name === version),
  );
  return item;
}
export async function prepare(o: Source, t: Tools) {
  const { dir, cache, fetch, run } = t;
  let vsix: string,
    source: string,
    expected: string | undefined,
    prerelease: boolean | undefined;
  if (o.vsix) {
    source = "local:" + resolve(o.vsix);
    vsix = join(dir, "local.vsix");
    fs.copyFileSync(resolve(o.vsix), vsix);
  } else if (o.commit) {
    const sha = o.commit;
    source = sha;
    vsix = join(cache, sha + ".vsix");
    const archive = join(cache, sha + ".tar.gz");
    fetch(
      "https://codeload.github.com/" + upstream + "/tar.gz/" + sha,
      archive,
      sha === control
        ? "576d6c28c54f478819c79bfb58006260d8eaf98900385bdd11f2781cf4d61d4f"
        : undefined,
    );
    const src = join(dir, "src");
    fs.mkdirSync(src);
    run("tar", ["-xzf", archive, "--strip-components=1", "-C", src]);
    expected = JSON.parse(
      fs.readFileSync(join(src, "package.json"), "utf8"),
    ).version;
    if (sha === control) assert.equal(expected, "0.1.8-beta.1");
    if (!fs.existsSync(vsix + ".sha256")) {
      const npm = process.platform === "win32" ? "npm.cmd" : "npm";
      run(npm, ["ci", "--no-audit", "--no-fund"], src);
      run(npm, ["run", "package", "--", "--out", vsix], src);
      fs.writeFileSync(vsix + ".sha256", hash(vsix));
    }
    assert.equal(hash(vsix), fs.readFileSync(vsix + ".sha256", "utf8"));
  } else {
    const request = o.version ?? "latest";
    const meta =
      request === "0.1.8" ? undefined : metadata(upstream, request, t);
    const version = meta?.tag_name ?? request;
    prerelease = meta?.prerelease ?? false;
    expected = version;
    const name = "ruyisdk-vscode-extension-" + version + ".vsix";
    const asset = meta?.assets.find((a: any) => a.name === name);
    const digest = meta ? asset?.digest : "sha256:" + stableDigest;
    assert.match(digest, /^sha256:[a-f0-9]{64}$/);
    if (version === "0.1.8") assert.equal(digest, "sha256:" + stableDigest);
    source =
      "https://github.com/" +
      upstream +
      "/releases/download/" +
      version +
      "/" +
      name;
    vsix = join(cache, name);
    fetch(source, vsix, digest.slice(7));
  }
  const manifest = (await Open.file(vsix)).files.find(
    (f) => f.path === "extension/package.json",
  );
  assert.ok(manifest, "缺少 VSIX manifest");
  const p = JSON.parse((await manifest.buffer()).toString());
  assert.equal((p.publisher + "." + p.name).toLowerCase(), id);
  assert.match(p.version, tag);
  if (expected) assert.equal(p.version, expected);
  return {
    vsix,
    info: { version: p.version, source, prerelease, sha256: hash(vsix) },
  };
}
