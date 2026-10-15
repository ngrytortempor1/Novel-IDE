import { z } from "zod";
const uuid = z.string().uuid(),
  revision = z.string().regex(/^[a-f0-9]{64}$/);
const rate = z.number().int().min(-10).max(10);
export const speechSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("current") }).strict(),
  z
    .object({
      kind: z.literal("milestone"),
      milestone_id: uuid,
      milestone_revision: revision,
    })
    .strict(),
]);
export const speechDictionaryPreviewSchema = z
  .object({
    revision: z.union([z.literal(""), revision]),
    items: z
      .array(
        z
          .object({
            text: z.string().min(1).max(256),
            reading: z.string().min(1).max(512),
          })
          .strict(),
      )
      .max(256),
  })
  .strict();
export const speechPlaySchema = z
  .object({
    project_id: uuid,
    node_id: uuid,
    revision,
    voice: z.string().min(1).max(256),
    rate,
    start: z.number().int().nonnegative().optional(),
    end: z.number().int().nonnegative().optional(),
    source: speechSourceSchema.default({ kind: "current" }),
    dictionary_preview: speechDictionaryPreviewSchema.optional(),
    dictionary_revision: z.union([z.literal(""), revision]).optional(),
    quote_hash: revision.optional(),
    label: z.string().max(256).optional(),
  })
  .strict();
export const speechCourseItemInputSchema = z
  .object({
    node_id: uuid,
    revision,
    source: speechSourceSchema,
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative(),
    category: z.enum([
      "dialogue",
      "narration",
      "before",
      "after",
      "boundary",
      "pronunciation",
      "review",
      "submission",
      "excerpt",
    ]),
    label: z.string().max(256),
    rate,
  })
  .strict();
const base = { project_id: uuid, title: z.string().min(1).max(256) };
const manual = z.object({
  ...base,
  kind: z.literal("manual"),
  items: z.array(speechCourseItemInputSchema).min(1).max(128),
});
const comparison = z.object({
  ...base,
  kind: z.literal("comparison"),
  node_id: uuid,
  body_revision: revision,
  milestone_id: uuid,
  milestone_revision: revision,
  rate,
});
const boundaries = z.object({
  ...base,
  kind: z.literal("boundaries"),
  node_ids: z.array(uuid).min(2).max(500),
  rate,
});
const pronunciation = z.object({
  ...base,
  kind: z.literal("pronunciation"),
  node_ids: z.array(uuid).min(1).max(500),
  text: z.string().min(1).max(256),
  reading: z.string().min(1).max(512),
  rate,
});
const review = z.object({
  ...base,
  kind: z.literal("review"),
  findings: z
    .array(
      z
        .object({
          task_id: uuid,
          artifact_id: uuid,
          run_id: uuid,
          finding_id: uuid,
        })
        .strict(),
    )
    .min(1)
    .max(16),
  rate,
});
export const speechCoursePreviewSchema = z.discriminatedUnion("kind", [
  manual.strict(),
  comparison.strict(),
  boundaries.strict(),
  pronunciation.strict(),
  review.strict(),
]);
const save = { course_id: uuid, preview_digest: revision };
export const speechCourseSaveSchema = z.discriminatedUnion("kind", [
  manual.extend(save).strict(),
  comparison.extend(save).strict(),
  boundaries.extend(save).strict(),
  pronunciation.extend(save).strict(),
  review.extend(save).strict(),
]);
export const speechCoursePlaySchema = z
  .object({
    project_id: uuid,
    course_id: uuid,
    revision,
    voice: z.string().min(1).max(256),
    rate,
    start_index: z.number().int().min(0).max(127).default(0),
  })
  .strict();
