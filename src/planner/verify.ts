import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { checkText, sha, type ReleaseInput } from "./input";
import { designRequest, parseDesign, template, type Request } from "./plan";
import { parseReview, reviewRequest } from "./review";

const meta = {
  format: z.literal(1),
  provider: z.string().min(1),
  template: z.literal(template),
  promptHash: z.string(),
  schemaHash: z.string(),
  inputBytes: z.number().int().positive(),
  executable: z.literal(false),
  reviewRequired: z.literal(true),
  testsExecuted: z.literal(0),
  client: z.string(),
  model: z.string().nullable(),
  usage: z
    .strictObject({
      input_tokens: z.int().nonnegative(),
      cached_input_tokens: z.int().nonnegative(),
      output_tokens: z.int().nonnegative(),
    })
    .nullable(),
  started: z.iso.datetime(),
  finished: z.iso.datetime(),
};
const format = z.strictObject({
  plan: z.strictObject({
    ...meta,
    stage: z.literal("plan"),
    source: z.string(),
    release: z.unknown(),
    files: z.array(z.unknown()),
    omitted: z.array(z.unknown()),
    scenarios: z.array(z.looseObject({ id: z.string() })),
    exceptions: z.array(z.unknown()),
  }),
  review: z
    .strictObject({
      ...meta,
      stage: z.literal("review"),
      catalogSize: z.number(),
      matches: z.array(z.unknown()),
    })
    .optional(),
});
function verifyRequest(
  record: { promptHash: string; schemaHash: string; inputBytes: number },
  request: Request,
) {
  if (
    record.promptHash !== sha(request.prompt) ||
    record.schemaHash !== sha(JSON.stringify(request.schema)) ||
    record.inputBytes !== Buffer.byteLength(request.prompt)
  )
    throw Error("输入、结构或模板已变化");
}
// Consistency check, not an authentication mechanism for model output.
export function verifyEvidence(value: unknown, input: ReleaseInput) {
  const parsed = format.safeParse(value);
  if (!parsed.success)
    throw Error("证据格式错误 " + parsed.error.issues[0].path.join("."));
  const { plan, review } = parsed.data;
  checkText(JSON.stringify(value));
  const { changes, notes, ...release } = input.data;
  verifyRequest(plan, designRequest(input));
  if (
    plan.source !== input.id ||
    !isDeepStrictEqual(plan.release, release) ||
    !isDeepStrictEqual(
      plan.files,
      changes.map(({ id, path }) => ({ id, path })),
    ) ||
    !isDeepStrictEqual(plan.omitted, input.omitted)
  )
    throw Error("来源清单与规划不符");
  const design = parseDesign(
    {
      scenarios: plan.scenarios.map(({ id, ...s }) => s),
      exceptions: plan.exceptions,
    },
    input,
  );
  if (
    !isDeepStrictEqual(plan.scenarios, design.scenarios) ||
    !isDeepStrictEqual(plan.exceptions, design.exceptions)
  )
    throw Error("规划与编号不一致");
  if (review) {
    verifyRequest(review, reviewRequest(design.scenarios));
    const actual = parseReview({ matches: review.matches }, design.scenarios);
    if (
      review.catalogSize !== actual.catalogSize ||
      !isDeepStrictEqual(actual.matches, review.matches)
    )
      throw Error("目录和引用不一致");
  }
  return {
    scenarios: design.scenarios.length,
    matches: review?.matches.length,
  };
}
