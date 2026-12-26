import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { browser, cfg } from "../pages";
import { need } from "../reach/judge";
import { envManifest, localDirectory } from "./venv-files";
import { checkRoots, type TreeView } from "./venv-judge";
import { compilerState, create, prepare, type Shot } from "./venv-wizard";
import { multiRoot, openTree, refresh, view } from "./venv";
import { linkReview, swapReview, verifyOrder } from "./roots-judge";

function observed(state: TreeView, dir: string) {
  const real = localDirectory(dir);
  const { dev, ino } = fs.lstatSync(real, { bigint: true });
  return {
    ...state,
    target: {
      real,
      inode: String(dev) + ":" + String(ino),
      manifest: envManifest(real),
    },
  };
}
async function empty(a: any) {
  const tree = await openTree();
  a.before = await view(tree);
  need(
    !a.before.rows.length && a.before.active === "No Active Venv",
    "未取得空工作区环境列表",
  );
  return tree;
}
async function links(root: string, a: any, shot: Shot) {
  a.scope =
    "S077 外部目录绝对路径创建，随后仅增加父目录链接，再通过链接复验原始创建。跨目录链接策略未确认。";
  const tree = await empty(a);
  const external = localDirectory(fs.mkdtempSync(join(root, "external-")));
  const control = join(external, "control"),
    link = join(cfg.workspace, "link");
  const target = join(external, "linked");
  a.link = { logical: link, real: external, before: fs.readdirSync(external) };
  need(
    !a.link.before.length && !fs.lstatSync(link, { throwIfNoEntry: false }),
    "目录或链接已存在",
  );
  a.direct = { compiler: a.compiler };
  await create(a.direct, control, false, shot, "external-create");
  a.direct.view = observed(await view(tree), control);
  a.directRefresh = observed(await refresh(tree), control);
  await shot("external-refresh");
  localDirectory(cfg.workspace);
  fs.symlinkSync(localDirectory(external), link, "dir");
  const checkLink = () =>
    need(
      fs.lstatSync(link).isSymbolicLink() &&
        fs.realpathSync(link) === external &&
        fs.realpathSync(join(link, "control")) === control,
      "目录链接或真实外部对照路径不符",
    );
  checkLink();
  a.added = observed(await refresh(tree), control);
  await shot("link-only");
  checkLink();
  need(
    !fs.lstatSync(target, { throwIfNoEntry: false }),
    "链接下的目标应当尚未创建",
  );
  a.created = { compiler: a.compiler };
  await create(a.created, "./link/linked", false, shot, "via-link");
  checkLink();
  a.created.real = fs.realpathSync(join(link, "linked"));
  assert.equal(a.created.real, target, "链接路径落点异常");
  a.created.view = observed(await view(tree), target);
  a.refreshed = observed(await refresh(tree), target);
  a.retained = observed(a.refreshed, control);
  await shot("via-link-refresh");
  return linkReview(a);
}

async function swap(root: string, a: any, shot: Shot) {
  a.scope =
    "S078 使用同一工作区文件和第二个根目录中的同一环境，保持内容不变，仅交换并还原根目录顺序。多根支持范围未确认。";
  const file = join(root, "roots.code-workspace"),
    second = join(root, "second");
  fs.mkdirSync(second);
  const dest = join(localDirectory(second), "second-env");
  a.roots = [
    { name: "p3-first", path: cfg.workspace },
    { name: "p3-second", path: second },
  ];
  a.orders = [];
  const content = (reverse: boolean) =>
    JSON.stringify({ folders: reverse ? [...a.roots].reverse() : a.roots });
  fs.writeFileSync(file, content(false), { flag: "wx", mode: 0o600 });
  const identity = fs.lstatSync(file, { bigint: true });
  // Reverse only the two existing entries in the same test-owned regular file.
  const reopen = async (stage: string, reverse: boolean, change: boolean) => {
    const fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW);
    try {
      const st = fs.fstatSync(fd, { bigint: true });
      need(
        st.isFile() &&
          st.nlink === 1n &&
          st.ino === identity.ino &&
          st.dev === identity.dev &&
          fs.readFileSync(fd, "utf8") === content(change ? !reverse : reverse),
        "隔离工作区文件发生变更，停止切换",
      );
      if (change) {
        const bytes = Buffer.from(content(reverse));
        need(
          BigInt(bytes.length) === st.size &&
            fs.writeSync(fd, bytes, 0, bytes.length, 0) === bytes.length,
          "双根顺序未完整写入",
        );
      }
    } finally {
      fs.closeSync(fd);
    }
    await multiRoot(file, a, shot, stage);
    need(
      fs.readFileSync(file, "utf8") === content(reverse),
      "重开后工作区文件与指定顺序不符",
    );
    a.orders.push({
      stage,
      folders: JSON.parse(content(reverse)).folders,
      explorer: verifyOrder(a[stage], reverse),
    });
  };
  await reopen("initial-roots", false, false);
  let tree = await empty(a);
  a.created = { compiler: a.compiler };
  await create(a.created, dest, false, shot, "create");
  a.created.view = observed(await view(tree), dest);
  a.refreshed = observed(await refresh(tree), dest);
  await shot("refresh");
  await reopen("reopen", false, false);
  a.reloaded = observed(await view(await openTree()), dest);
  await shot("reloaded");
  for (const stage of ["swapped", "restored"]) {
    await reopen(stage + "-roots", stage === "swapped", true);
    tree = await openTree();
    a[stage] = observed(await view(tree), dest);
    await shot(stage);
    a[stage + "Refresh"] = observed(await refresh(tree), dest);
    await shot(stage + "-refresh");
  }
  return swapReview(a);
}

export async function rootsUI(id: string, a: any) {
  const key = cfg.frontier.key;
  need(
    ((id === "S077" && key === "S077-link") ||
      (id === "S078" && key === "S078-swap")) &&
      process.platform === "linux" &&
      process.arch === "x64" &&
      process.getuid?.() !== 0,
    "目录发现对照要求指定单项与独立 Linux x86_64 普通用户",
  );
  const root = localDirectory(
    checkRoots(id, process.env.TEST_RESOURCES, process.env.HOME, cfg),
  );
  need(!fs.readdirSync(localDirectory(cfg.workspace)).length, "需要全新空目录");
  const shot: Shot = async (stage) => {
    const file = key + "-" + stage + ".png";
    fs.writeFileSync(
      join(cfg.out, file),
      await browser.driver.takeScreenshot(),
      { encoding: "base64", flag: "wx" },
    );
    (a.screens ??= []).push({ stage, file, at: Date.now() / 1000 });
  };
  a.prepared = [];
  a.initial = compilerState("toolchain-initial");
  need(!a.initial.installed && !a.initial.downloaded, "工具链已安装或缓存");
  await prepare(a, ["install", "toolchain/" + a.initial.name]);
  a.compiler = compilerState("toolchain-installed");
  need(
    a.compiler.installed && a.compiler.version === a.initial.version,
    "真实 CLI 未安装所选工具链",
  );
  Object.assign(
    a,
    id === "S077" ? await links(root, a, shot) : await swap(root, a, shot),
  );
  assert.deepEqual(a.faults, [], a.faults.join("；"));
}
