import fs from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { recordDecision, reviewData } from "./report";
import { verifyBundle, fromDisk } from "./bundle";
import type { Checkpoint } from "./control";
import { policy } from "./protocol";
import { readJson } from "../planner/input";
const { values: v } = parseArgs({
  options: {
    folder: { type: "string" },
    key: { type: "string" },
    decision: { type: "string" },
    reason: { type: "string" },
    subject: { type: "string", default: "case" },
    bundle: { type: "string" },
  },
});
if (!v.folder) throw Error("指定解压后的 --folder <p3-round-3>");
const b = verifyBundle(fromDisk(v.bundle));
const c = readJson(join(v.folder, "checkpoint.json")) as Checkpoint;
assert.equal(c.policy, policy);
assert.equal(c.phase, 3);
const data = reviewData(c, b);
assert.deepEqual(
  JSON.parse(fs.readFileSync(join(v.folder, "report.json"), "utf8")),
  JSON.parse(JSON.stringify(data)),
  "审核包不一致",
);
if (!v.key)
  console.table(
    data.candidates
      .filter((x) => x.newAction)
      .map(({ key, id, confirmed, draft }) => ({
        key,
        id,
        confirmed,
        draft: !!draft,
      })),
  );
else
  console.log(
    recordDecision(
      data,
      "reports/p3-explore/decisions",
      v.key,
      v.decision ?? "",
      v.reason ?? "",
      v.subject,
    ),
  );
