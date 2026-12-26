import assert from "node:assert/strict";
import { readJson, sha } from "../planner/input";

export function validateStop(
  ctx: { run: string; commit: string },
  name: string,
  doc: any,
) {
  const { job: j, artifacts, annotations } = doc;
  assert.ok(Number.isSafeInteger(j.id) && j.id > 0);
  assert.deepEqual(
    [j.run_id, j.head_sha, j.name, j.status, j.conclusion],
    [
      Number(ctx.run),
      ctx.commit,
      "frontier / " + name,
      "completed",
      "cancelled",
    ],
  );
  const time = Date.parse(j.completed_at) - Date.parse(j.started_at);
  assert.ok(time > 0 && time < 3600000);
  const active = j.steps.filter(
    (s: any) =>
      s.name === "Verify one isolated scenario or the controlled group" &&
      s.started_at &&
      s.completed_at === null,
  );
  const absent = j.steps.filter(
    (s: any) =>
      s.name === "Run actions/upload-artifact@v6" && s.started_at === null,
  );
  assert.ok(
    active.length === 1 &&
      absent.length === 1 &&
      artifacts.length &&
      !artifacts.includes("p3-front-" + name),
  );
  const m = annotations.find(
    (a: any) =>
      a.level === "failure" &&
      /^The job has exceeded the maximum execution time of \d+m\d+s$/.test(
        a.message,
      ),
  );
  assert.ok(m);
  const limit = m.message.split(" ").at(-1);
  const minutes = Number(limit.split("m")[0]);
  assert.ok(minutes > 0 && time >= minutes * 60000);
  return {
    job: j.id,
    limit,
    started: j.started_at,
    completed: j.completed_at,
    upload: false,
    source: "GitHub Actions job + annotations + artifact list",
    sha: sha(JSON.stringify(doc)),
  };
}
// This is evidence of interruption only. No synthetic report, screenshot or
// exit code, and no authority to excuse other missing artifacts.
export function interrupted(
  ctx: { run: string; commit: string },
  name: string,
) {
  const doc = readJson("docs/p3-6/frontier/timeout.json") as any;
  if (
    ctx.run !== String(doc.job.run_id) ||
    doc.job.name !== "frontier / " + name
  )
    return;
  return validateStop(ctx, name, doc);
}
