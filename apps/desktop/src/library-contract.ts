import { reasoningEffortSchema } from "./reasoning-effort";
import { z } from "zod";

const uuid = z.string().uuid(),
  rev = z.string().regex(/^[a-f0-9]{64}$/),
  base = z.object({ library_id: uuid });
export const researchRoles = [
  "coordinator",
  "collector",
  "librarian",
  "verifier",
] as const;
export type ResearchRole = (typeof researchRoles)[number];
export const noteSchema = base
  .extend({
    note_id: uuid,
    operation_id: uuid.optional(),
    revision: z.union([rev, z.literal("")]),
    title: z.string().min(1).max(500),
    content: z.string().max(500000),
    folder: z.string().min(1).max(256),
    tags: z.array(z.string().max(128)).max(32),
    nature: z.enum(["statement", "interpretation", "hypothesis", "original"]),
    sources: z.array(uuid).max(32),
    links: z.array(uuid).max(128).default([]),
  })
  .strict();
export const ingestSchema = base
  .extend({
    id: uuid,
    title: z.string().min(1).max(500),
    content: z.string().max(500000),
    url: z.string().max(4096).default(""),
    source_kind: z
      .enum([
        "official",
        "wiki",
        "analysis",
        "forum",
        "fanwork",
        "user",
        "unknown",
      ])
      .default("user"),
    origin: z.string().max(100).optional(),
  })
  .strict();
const premise = z
  .object({
    id: uuid,
    text: z.string().min(1).max(8192),
    kind: z.enum(["adopted", "override", "reference"]),
    note_id: uuid.optional(),
    source_revision: rev.optional(),
  })
  .passthrough();
export const branchData = z
  .object({
    schema_version: z.literal(1),
    library_id: uuid,
    mode: z.enum(["original", "if", "au"]),
    boundary: z.string().max(4096),
    premises: z.array(premise).max(32),
    parent: z.unknown().optional(),
  })
  .strict();
export const librarySchemas: Record<string, z.ZodTypeAny> = {
  "library.list": z.object({}).strict(),
  "library.inbox.list": base
    .extend({
      state: z
        .enum(["all", "pending", "failed", "done", "unfinished"])
        .default("unfinished"),
      offset: z.number().int().min(0).max(20000).default(0),
    })
    .strict(),
  "library.create": z
    .object({
      name: z.string().min(1).max(500),
      theme: z.string().max(2000).default(""),
    })
    .strict(),
  "library.catalog": base
    .extend({
      query: z.string().max(500).default(""),
      offset: z.number().int().min(0).max(10000).default(0),
    })
    .strict(),
  "library.search": base
    .extend({
      query: z.string().max(500),
      offset: z.number().int().min(0).max(10000).default(0),
    })
    .strict(),
  "library.ingest": ingestSchema,
  "library.source.read": base
    .extend({
      source_id: uuid,
      start: z.number().int().min(0).optional(),
      max_chars: z.number().int().min(256).max(12000).optional(),
    })
    .strict(),
  "library.note.read": base
    .extend({
      note_id: uuid,
      start: z.number().int().min(0).optional(),
      max_chars: z.number().int().min(256).max(12000).optional(),
    })
    .strict(),
  "library.note.write": noteSchema,
  "library.note.move": noteSchema,
  "library.note.history": base.extend({ note_id: uuid }).strict(),
  "library.note.restore": base
    .extend({ note_id: uuid, revision: rev, snapshot_revision: rev })
    .strict(),
  "world_branch.get": z.object({ project_id: uuid }).strict(),
  "world_branch.save": z
    .object({
      project_id: uuid,
      revision: z.union([rev, z.literal("")]),
      data: branchData,
    })
    .strict(),
  "world_branch.compare": z.object({ project_id: uuid }).strict(),
  "world_branch.context": z.object({ project_id: uuid }).strict(),
  "world_branch.setting": z
    .object({ project_id: uuid, revision: z.union([rev, z.literal("")]) })
    .strict(),
  "world_branch.plan": z
    .object({
      project_id: uuid,
      node_ids: z.array(uuid).max(512),
      auto_include_dependencies: z.boolean().optional(),
    })
    .strict(),
  "world_branch.lineage": z.object({ project_id: uuid }).strict(),
  "world_branch.diff": z
    .object({ project_id: uuid, node_id: uuid.optional() })
    .strict(),
  "world_branch.fork": z
    .object({
      project_id: uuid,
      operation_id: uuid,
      revision: z.union([rev, z.literal("")]),
      name: z.string().min(1).max(500),
      node_ids: z.array(uuid).max(512),
      mode: z.enum(["original", "if", "au"]).optional(),
      boundary: z.string().max(4096).optional(),
      preset: z.string().max(64).optional(),
      auto_include_dependencies: z.boolean().optional(),
    })
    .strict(),
};
export const connectionSchema = z
  .object({
    provider: z.enum(["mock", "chatgpt", "openai", "local"]),
    model: z.string().min(1).max(200),
    reasoning_effort: reasoningEffortSchema.optional(),
    endpoint: z.string().max(2048).optional(),
  })
  .strict();
export type ResearchConnection = z.infer<typeof connectionSchema>;
export const researchConfigSchema = z
  .object({
    enabled: z.boolean(),
    connection: connectionSchema,
    model_calls_per_hour: z.number().int().min(10).max(10000).default(60),
    searches_per_hour: z.number().int().min(1).max(10000).default(60),
  })
  .strict();
export type ResearchConfig = z.infer<typeof researchConfigSchema>;
export const taskSpec = z
  .object({
    role: z.enum(["collector", "librarian", "verifier"]),
    task: z.string().min(1).max(4000),
  })
  .strict();
export const subagentSchema = z
  .object({
    tasks: z.array(taskSpec).min(1).max(8),
    mode: z.enum(["parallel", "chain", "single"]).default("parallel"),
  })
  .strict();
export type ResearchJob = {
  schema_version: 1;
  id: string;
  library_id: string;
  project_id?: string;
  parent_id?: string;
  group_id?: string;
  role: ResearchRole;
  task: string;
  state:
    | "queued"
    | "running"
    | "done"
    | "waiting"
    | "paused"
    | "cancelled"
    | "failed";
  priority: number;
  dependencies: string[];
  created_at: number;
  updated_at: number;
  attempts: number;
  retry_at?: number;
  summary?: string;
  error?: string;
  last_tool_error?: { method: string; message: string };
  turns?: number;
  tools?: number;
  context_key?: string;
  work_area?: string;
  run_limits?: {
    durationMs: number;
    turns: number;
    tools: number;
    textBytes: number;
  };
  results?: { method: string; data: any }[];
  source_revision?: string;
  delivered_children?: string[];
  handoff_complete?: boolean;
  continuation_of?: string;
  context_trigger?: string;
};
export const researchJobSchema = z
  .object({
    schema_version: z.literal(1),
    id: uuid,
    library_id: uuid,
    project_id: uuid.optional(),
    parent_id: uuid.optional(),
    group_id: uuid.optional(),
    role: z.enum(researchRoles),
    task: z.string().min(1).max(4000),
    state: z.enum([
      "queued",
      "running",
      "done",
      "waiting",
      "paused",
      "cancelled",
      "failed",
    ]),
    priority: z.number().int().min(0).max(3),
    dependencies: z.array(uuid).max(1000),
    created_at: z.number().int().nonnegative(),
    updated_at: z.number().int().nonnegative(),
    attempts: z.number().int().min(0).max(3),
    retry_at: z.number().int().nonnegative().optional(),
    summary: z.string().max(12000).optional(),
    error: z.string().max(2000).optional(),
    last_tool_error: z
      .object({ method: z.string().max(256), message: z.string().max(2000) })
      .strict()
      .optional(),
    turns: z.number().int().nonnegative().optional(),
    tools: z.number().int().nonnegative().optional(),
    context_key: rev.optional(),
    work_area: z
      .string()
      .regex(/^\.state\/work\/[a-f0-9-]{36}$/)
      .optional(),
    run_limits: z
      .object({
        durationMs: z.number().int().min(1).max(120000),
        turns: z.number().int().min(1).max(10),
        tools: z.number().int().min(1).max(32),
        textBytes: z.number().int().min(1).max(262144),
      })
      .strict()
      .optional(),
    results: z
      .array(z.object({ method: z.string().max(4200), data: z.any() }))
      .max(64)
      .optional(),
    source_revision: rev.optional(),
    delivered_children: z.array(uuid).max(1000).optional(),
    handoff_complete: z.boolean().optional(),
    continuation_of: uuid.optional(),
    context_trigger: rev.optional(),
  })
  .strict();
