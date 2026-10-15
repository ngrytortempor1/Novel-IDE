import { z } from "zod";
const uuid = z.string().uuid(),
  revision = z.string().regex(/^[a-f0-9]{64}$/);
export const memoryDraftSchema = z
  .object({
    project_id: uuid,
    node_id: uuid,
    base_revision: revision,
    recovery_revision: revision.nullable(),
    status: z.enum(["saved", "deferred", "conflict", "failed", "unreviewed"]),
  })
  .strict();
export type MemoryDraft = z.infer<typeof memoryDraftSchema>;
export const memoryCaptureSchema = z
  .object({
    request_id: uuid,
    drafts: z.array(memoryDraftSchema).max(32),
    omitted: z.number().int().min(0).max(10000),
    composing: z.boolean(),
    partial: z.boolean(),
  })
  .strict();
export type MemoryCapture = z.infer<typeof memoryCaptureSchema>;
export const emergencyDraftSchema = z
  .object({
    request_id: uuid,
    project_id: uuid,
    node_id: uuid,
    base_revision: revision,
    revision: z.union([z.literal(""), revision]),
    content: z.string().max(20_000_000),
  })
  .strict();
