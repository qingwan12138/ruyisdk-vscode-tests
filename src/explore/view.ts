import fs from "node:fs";
import { join } from "node:path";
import { hash } from "../target";
import { artifactDirectory } from "./ledger";
import { save } from "../planner/run";
import type { Report } from "./report";

export function renderHtml(data: Report) {
  const template = fs.readFileSync("web/p3.html", "utf8");
  return template.replace("/*REPORT*/null", () =>
    JSON.stringify(data).replace(
      /[<>&\u2028\u2029]/g,
      (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
    ),
  );
}
export function archive(
  out: string,
  data: Report,
  dir: (run: string) => string,
) {
  fs.mkdirSync(out, { recursive: true });
  for (const r of data.records) {
    if (!r.folder || r.missing.includes("integrity")) continue;
    const target = join(out, "screens", r.slot.id);
    for (const [name, digest] of Object.entries(r.hashes)) {
      if (!/^[\w.+-]+\.png$/.test(name)) continue;
      const src = join(artifactDirectory(dir(r.run), r.slot), r.folder, name);
      if (hash(src) !== digest) throw Error("截图摘要变更 " + name);
      fs.mkdirSync(target, { recursive: true });
      fs.copyFileSync(src, join(target, name));
    }
  }
  for (const c of data.candidates) {
    if (!c.newAction) continue;
    const target = join(out, "review");
    fs.mkdirSync(target, { recursive: true });
    save(join(target, c.key + ".json"), {
      candidate: c,
      revision: data.context.revision,
      requiresReview: true,
      executable: false,
    });
    if (c.draft) fs.writeFileSync(join(target, c.key + ".md"), c.draft);
  }
  save(join(out, "report.json"), data);
  fs.writeFileSync(join(out, "index.html"), renderHtml(data));
}
