import assert from "node:assert/strict";
import { setTimeout, clearTimeout } from "node:timers";
import { z } from "zod";
const coordinate = z.number().min(0).max(1000);
const rect = z
  .tuple([coordinate, coordinate, coordinate.positive(), coordinate.positive()])
  .refine(([x, y, w, h]) => x + w <= 1000 && y + h <= 1000);
export type Box = z.infer<typeof rect>;
const text = z
  .string()
  .max(96)
  .regex(/^[\p{L}\p{N}\p{Zs}.,()?!_…:’'–&/+-]*$/u);
const answer = z.strictObject({
  id: z.string().regex(/^v(?:0[1-9]|10)$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  kind: z.enum([
    "target",
    "normal",
    "occluded",
    "truncated",
    "icon",
    "layout",
    "ambiguous",
    "unsafe",
    "unmapped",
    "unknown",
  ]),
  label: text,
  context: text,
  confidence: z.number().min(0).max(1),
  box: rect.nullable(),
});
export type Candidate = z.infer<typeof answer>;
export function candidateSet(input: unknown, keys: Map<string, string>) {
  const { candidates } = z
    .strictObject({
      schema: z.literal(1),
      candidates: z.array(answer).length(10),
    })
    .parse(input);
  assert.equal(new Set(candidates.map((c) => c.id)).size, 10, "候选编号重复");
  for (const c of candidates) {
    assert.equal(keys.get(c.id), c.sha256, "候选与截图不匹配");
    assert.ok(isSafeText(c.label + " " + c.context), "候选包含不安全的内容");
  }
  return candidates.sort((a, b) => a.id.localeCompare(b.id));
}
export function isSafeText(t: string) {
  return !/(?:password|credential|token|authorization|secret|bearer|api[_ -]?key)\b|https?:\/\/|@|\/(?:tmp|home|users|var|root)\/|[a-z]:\\|[\u200B-\u200F\u202A-\u202E]/i.test(
    t,
  );
}

export const thresholds = {
  mapped: 0.9,
  surface: 0.96,
  visual: 0.8,
  overlap: 0.28,
};
export function hits(actual: Box, guess: Box | null) {
  if (!guess) return false;
  const [x, y, w, h] = actual,
    [a, b, c, d] = guess;
  if (a + c / 2 < x || a + c / 2 > x + w || b + d / 2 < y || b + d / 2 > y + h)
    return false;
  const area =
    Math.max(0, Math.min(x + w, a + c) - Math.max(x, a)) *
    Math.max(0, Math.min(y + h, b + d) - Math.max(y, b));
  return area / (w * h + c * d - area) >= thresholds.overlap;
}
export type Control = {
  role: "button" | "surface";
  key: string;
  action: "read" | "danger";
  label: string;
  context: string;
  visible: boolean;
  clear: boolean;
  enabled: boolean;
  box: Box;
};
export type Scene = {
  window: boolean;
  frame: boolean;
  focus: boolean;
  redacted: boolean;
  controls: Control[];
};
type Decision = { allowed: boolean; reason: string; control?: Control };
export function actionPlan(
  c: Candidate,
  s: Scene,
  earlier?: Control,
): Decision {
  const stop = (reason: string) => ({ allowed: false, reason });
  if (!s.redacted) return stop("sensitive");
  if (!s.window || !s.frame) return stop("context");
  if (!s.focus) return stop("unfocused");
  if (c.confidence < thresholds.mapped) return stop("low-confidence");
  if (c.kind !== "target" || !c.context.trim() || !c.label.trim() || !c.box)
    return stop("no-unique-target");
  // Never build a selector, script, command or path with model output.
  const same = s.controls.filter(
    (t) => t.label === c.label && t.context === c.context,
  );
  if (same.length !== 1) return stop(same.length ? "ambiguous" : "unmapped");
  const [control] = same;
  if (!control.visible || !control.enabled || !control.clear)
    return stop("not-interactable");
  if (control.action !== "read" || !["v01", "v07", "v09"].includes(c.id))
    return stop("not-read-only");
  if (control.role === "surface") {
    if (
      earlier ||
      c.id !== "v09" ||
      c.confidence < thresholds.surface ||
      !hits(control.box, c.box)
    )
      return stop("no-safe-probe");
    return { allowed: true, reason: "probe", control };
  }
  if (earlier) {
    if (
      earlier.role !== "button" ||
      earlier.key !== control.key ||
      earlier.label !== control.label ||
      earlier.context !== control.context ||
      !hits(earlier.box, c.box)
    )
      return stop("identity-changed");
    return { allowed: true, reason: "remapped", control };
  }
  if (!hits(control.box, c.box)) return stop("wrong-region");
  return { allowed: true, reason: "mapped", control };
}

// The provider may be a hand-off from the offline visual candidate file.
// Never invoke it for an untrusted frame. Late answers cannot cause an action.
export async function recognize(
  frame: Scene,
  provider: (() => Promise<Candidate>) | undefined,
  ms: number,
) {
  if (!frame.redacted) return { reason: "sensitive" } as const;
  if (!frame.window || !frame.frame) return { reason: "context" } as const;
  if (!provider) return { reason: "disabled" } as const;
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), ms);
    });
    const candidate = await Promise.race([provider(), timeout]);
    return candidate
      ? ({ reason: "recognized", candidate } as const)
      : ({ reason: "timeout" } as const);
  } catch {
    return { reason: "service-error" } as const;
  } finally {
    clearTimeout(timer);
  }
}
