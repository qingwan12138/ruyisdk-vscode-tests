import { createHash } from "node:crypto";
import fs from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { Blocked } from "../results";

// Include files, directory names and link targets. Never dereference a
// directory link while walking, or accept a link outside the isolated index.
export function indexProof(root: string) {
  const digest = createHash("sha256");
  let files = 0,
    links = 0;
  function walk(dir: string) {
    for (const name of fs.readdirSync(dir).sort()) {
      const item = join(dir, name);
      const current = fs.lstatSync(item);
      digest.update(relative(root, item) + "\0");
      if (current.isDirectory()) {
        digest.update("d\0");
        walk(item);
      } else if (current.isFile()) {
        files++;
        digest
          .update("f\0")
          .update(createHash("sha256").update(fs.readFileSync(item)).digest());
      } else if (current.isSymbolicLink()) {
        const to = fs.readlinkSync(item);
        const path = relative(root, fs.realpathSync(item));
        if (
          isAbsolute(to) ||
          isAbsolute(path) ||
          path === ".." ||
          path.startsWith(".." + sep)
        )
          throw new Blocked("原始索引含不适合原样复制到独立目录的链接");
        links++;
        digest.update("l\0" + to + "\0");
      } else throw new Blocked("原始索引包含特殊文件");
    }
  }
  if (!fs.lstatSync(root).isDirectory() || fs.realpathSync(root) !== root)
    throw new Blocked("索引根必须为真实目录");
  walk(root);
  if (!files) throw new Blocked("缺少真实索引内容");
  return { files, links, sha256: digest.digest("hex") };
}
