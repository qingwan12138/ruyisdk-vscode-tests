import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  phases,
  profileSettings,
  target,
  verifyUpdateHost,
  virtual,
} from "./update-host-proof";

type Files = { json(name: string): any; bytes(name: string): Buffer };
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

// The first runner did not archive the profile bytes. Preserve its verdict,
// pin both raw receipts and replay the two known VS Code 1.149 migrations.
function firstFailure(d: Files, r: any) {
  assert.equal(r.commit, "b09853f865c48c9039e0542f5af7db545a526ff8");
  assert.equal(
    sha(d.bytes("results.json")),
    "7d2222cce6f5826b5a728a72c0a55b6a0016ec2113d7259059963190a2182327",
  );
  assert.equal(
    sha(d.bytes("host.json")),
    "9a22a2b20f37895f39405a73f7c147c9fa99f82a5a7bd16988d8e26b44695679",
  );
  const { initial, final, frames, reason, status, finished } = r.actual;
  assert.deepEqual(
    [r.id, r.status, status, r.exit, r.cleaned, finished],
    ["S053", "failed", "failed", 0, true, true],
  );
  assert.equal(r.reason, reason);
  assert.match(reason, /^AssertionError \[ERR_ASSERTION\]/);
  assert.deepEqual(initial, {
    path: virtual,
    stored: virtual,
    global: virtual,
    check: true,
    sha256: "74fdcc5935024aad5d2ca5c6737892f96366f695e8a3e61ee1bb7b44e5117323",
  });
  assert.deepEqual(final, {
    ...initial,
    sha256: "526a31e141535f91a053feed89359335c66f5f86b353f526ebdf298568a4ddde",
  });
  assert.ok(reason.includes(initial.sha256) && reason.includes(final.sha256));
  const profile = {
    ...profileSettings,
    "workbench.colorTheme": "Default Light Modern",
    "extensions.autoUpdate": false as boolean | string,
  };
  profile["workbench.colorTheme"] = "Light Modern";
  assert.equal(sha(Buffer.from(JSON.stringify(profile))), initial.sha256);
  profile["extensions.autoUpdate"] = "off";
  assert.equal(sha(Buffer.from(JSON.stringify(profile))), final.sha256);
  for (const f of frames) {
    assert.deepEqual(f.configuration, final);
    assert.deepEqual(f.target, target(f.stage, f.view));
  }
  assert.throws(() => verifyUpdateHost(r), assert.AssertionError);
  return {
    id: "S053",
    status: "failed",
    detail:
      "首轮保留失败。七个原生界面阶段与更新替身已完成，路径和开关一致。按 VS Code 1.149 依次迁移旧主题名和 extensions.autoUpdate，精确复现首次提示前的两份文件摘要 74fdcc59 和 526a31e1，归为测试配置误报。",
  };
}

export function updateHost(
  d: Files,
  r: any,
): { id: string; status: string; detail: string }[] {
  assert.deepEqual(d.json("results.json"), r);
  assert.deepEqual(d.json("host.json"), r.actual);
  assert.deepEqual(
    r.actual.frames.map((f: any) => f.stage),
    phases,
  );
  for (const [index, phase] of phases.entries()) {
    const file = phase + ".png";
    const f = r.actual.frames[index];
    assert.equal(f.file, file);
    const image = d.bytes(file);
    assert.ok(image.length >= 1500);
    assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(image.subarray(-8).toString("hex"), "49454e44ae426082");
    assert.equal(sha(image), f.sha256, file + " 摘要不匹配");
  }
  if (r.run === "51959970446") return [firstFailure(d, r)];
  return [verifyUpdateHost(r)];
}
