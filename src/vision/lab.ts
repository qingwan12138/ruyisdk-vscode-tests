import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { host } from "../explore/protocol";
import { thresholds, candidateSet } from "./lab-policy";
import { digest, select, shot } from "./lab-frame";
import { session, output, win, type Lab } from "./lab-session";
import { ids, tasks, truth, surfaceHeight, surfaceWidth } from "./site";

const seal = digest(JSON.stringify({ truth, thresholds, tasks }));
const environment = {
  host,
  platform: process.platform,
  arch: process.arch,
  isolatedWebview: true,
  hidden: win,
};
const sample = (id: string, hash: string) => ({
  id,
  file: id + ".png",
  sha256: hash,
  width: surfaceWidth,
  height: surfaceHeight,
  task: tasks[ids.indexOf(id)],
  ...(id === "v00" ? {} : { reference: "v00" }),
});
const save = (name: string, value: unknown) =>
  fs.writeFileSync(join(output, name), JSON.stringify(value, null, 2) + "\n");
async function capture(lab: Lab) {
  const samples: ReturnType<typeof sample>[] = [];
  for (const id of ids) {
    const scene = await select(lab, id);
    assert.ok(
      scene.frame &&
        scene.window &&
        scene.viewport &&
        scene.redacted &&
        scene.open === "",
      "unsafe scene " +
        id +
        " " +
        JSON.stringify({
          window: scene.window,
          viewport: scene.viewport,
          frame: scene.frame,
          redacted: scene.redacted,
        }),
    );
    const image = await shot(lab, id);
    const row = sample(id, digest(image));
    fs.writeFileSync(join(output, row.file), image);
    samples.push(row);
    console.log("captured", id, row.sha256);
  }
  assert.equal(
    samples[0].sha256,
    samples[2].sha256,
    "negative control must exactly match the reference",
  );
  save("capture.json", {
    schema: 1,
    mode: "capture",
    environment,
    seal,
    samples,
  });
}
function setup() {
  const metadata = JSON.parse(
    fs.readFileSync(join(output, "capture.json"), "utf8"),
  );
  assert.ok(
    metadata.schema === 1 &&
      metadata.mode === "capture" &&
      metadata.seal === seal &&
      metadata.samples.length === ids.length,
    "invalid capture manifest",
  );
  assert.deepEqual(metadata.environment, environment, "different lab host");
  const keys = new Map<string, string>();
  for (const [i, id] of ids.entries()) {
    const image = fs.readFileSync(join(output, id + ".png"));
    assert.ok(
      image.length < 1000000 &&
        image.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
      "expected a PNG",
    );
    const hash = digest(image);
    assert.deepEqual(metadata.samples[i], sample(id, hash), "unbound sample");
    keys.set(id, hash);
  }
  const input = fs.readFileSync(0, "utf8");
  assert.ok(input.length <= 30000, "candidate payload too large");
  return candidateSet(JSON.parse(input), keys);
}
async function main() {
  const mode = process.argv[2];
  assert.ok(mode === "capture" || mode === "act", "lab.js capture|act");
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  if (mode === "capture") return session(capture);
  const candidates = setup();
  await session(async (lab) => {
    void lab;
    void candidates;
    throw Error("act unavailable");
  });
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
