import { z } from "zod";

export const bridgeDomainSchema = z.enum([
  "structure",
  "document",
  "metadata",
  "collections",
  "references",
  "research",
  "series",
  "annotations",
  "progress",
  "tasks",
  "memory",
  "history",
]);
export const bridgeCapabilitySchema = z.enum([
  "bridge.read",
  "bridge.propose",
  "bridge.view",
  "bridge.state",
  "bridge.events",
  "bridge.export",
  "bridge.ai",
  "bridge.speech",
  "bridge.research",
]);
const uuid = z.string().uuid();
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const bridgeProposalKindSchema = z.enum([
  "annotation",
  "task",
  "link",
  "metadata",
  "memory",
  "snippet",
]);
export const bridgeGrantSchema = z
  .object({
    id: uuid,
    project_id: uuid,
    node_ids: z.array(uuid).max(10000),
    domains: z.array(bridgeDomainSchema).max(12).default([]),
    proposal_kinds: z.array(bridgeProposalKindSchema).max(6).default([]),
    records: z.record(z.array(z.string().max(200)).max(1000)).default({}),
    disclosure: z
      .object({ through_node_id: uuid.optional(), pov_id: uuid.optional() })
      .strict()
      .default({}),
  })
  .strict();
export const bridgeReadSchema = z
  .object({
    domain: bridgeDomainSchema,
    section: z.string().max(64).optional(),
    node_id: uuid.optional(),
    snapshot: z.string().max(200).optional(),
    offset: z.number().int().min(0).max(100000).default(0),
    limit: z.number().int().min(1).max(50).default(25),
    revision: revision.optional(),
    record_token: revision.optional(),
    field: z.array(z.string().max(200)).max(8).optional(),
    field_offset: z.number().int().min(0).max(20000000).optional(),
    field_limit: z.number().int().min(1).max(4096).optional(),
  })
  .strict();
const sourceRef = z.object({ node_id: uuid, revision }).strict();
const proposalBase = {
  operation_id: uuid,
  reason: z.string().max(4000),
  input_versions: z
    .object({
      structure_revision: revision,
      store_revision: z.union([z.literal(""), revision]),
      source_revisions: z
        .record(uuid, revision)
        .refine((rows) => Object.keys(rows).length <= 500),
    })
    .strict(),
};
export const bridgeProposalSchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...proposalBase,
      kind: z.literal("annotation"),
      payload: z
        .object({
          node_id: uuid,
          body_revision: revision,
          range_unit: z.enum(["codepoint", "utf16", "utf8"]),
          start: z.number().int().min(0).max(20000000),
          end: z.number().int().min(0).max(20000000),
          exact: z.string().max(65536),
          note: z.string().max(16384),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...proposalBase,
      kind: z.literal("task"),
      payload: z
        .object({
          scope: z.array(uuid).min(1).max(500),
          goal: z.string().min(1).max(65536),
          steps: z.array(z.string().min(1).max(512)).min(1).max(32),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...proposalBase,
      kind: z.literal("metadata"),
      payload: z
        .object({
          node_id: uuid,
          field_id: uuid,
          value: z.union([
            z.string().max(4096),
            z.number().finite(),
            z.boolean(),
            z.null(),
          ]),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...proposalBase,
      kind: z.literal("memory"),
      payload: z
        .object({
          kind: z.enum(["style", "decision", "constraint"]),
          value: z.string().max(8192),
          scope: z.array(uuid).min(1).max(500),
          source_refs: z.array(sourceRef).max(32),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...proposalBase,
      kind: z.literal("link"),
      payload: z.discriminatedUnion("target", [
        z
          .object({
            target: z.literal("relationship"),
            from: uuid,
            to: uuid,
            label: z.string().max(1000),
            note: z.string().max(16384).optional(),
          })
          .strict(),
        z
          .object({
            target: z.literal("card"),
            from: z.string().min(1).max(200),
            to: z.string().min(1).max(200),
            label: z.string().max(1000),
          })
          .strict(),
      ]),
    })
    .strict(),
  z
    .object({
      ...proposalBase,
      kind: z.literal("snippet"),
      payload: z
        .object({
          name: z.string().min(1).max(128),
          prefix: z.union([
            z.string().min(1).max(128),
            z.array(z.string().min(1).max(128)).min(1).max(8),
          ]),
          body: z.union([
            z.string().max(32000),
            z.array(z.string().max(32000)).max(32000),
          ]),
          description: z.string().max(1000).optional(),
          favorite: z.boolean().optional(),
        })
        .strict(),
    })
    .strict(),
]);
export const bridgeRequestSchema = z.discriminatedUnion("method", [
  z
    .object({
      id: uuid,
      method: z.literal("bridge.proposal.baseline"),
      args: z.object({ kind: bridgeProposalKindSchema }).strict(),
    })
    .strict(),
  z
    .object({
      id: uuid,
      method: z.literal("bridge.propose"),
      args: bridgeProposalSchema,
    })
    .strict(),
  z
    .object({
      id: uuid,
      method: z.literal("bridge.read"),
      args: bridgeReadSchema,
    })
    .strict(),
  z
    .object({
      id: uuid,
      method: z.literal("bridge.state.get"),
      args: z.object({}).strict(),
    })
    .strict(),
  z
    .object({
      id: uuid,
      method: z.literal("bridge.state.set"),
      args: z
        .object({
          revision: z.union([z.literal(""), revision]),
          operation_id: uuid,
          data: z.record(z.unknown()),
        })
        .strict(),
    })
    .strict(),
]);
const actionBase = {
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
};
export const bridgeActionSchema = z.discriminatedUnion("type", [
  z.object({ ...actionBase, type: z.literal("open"), node_id: uuid }).strict(),
  z
    .object({
      ...actionBase,
      type: z.literal("continuous"),
      node_ids: z.array(uuid).min(1).max(500),
    })
    .strict(),
  z
    .object({
      ...actionBase,
      type: z.literal("run"),
      command_id: z.string().min(1).max(200),
    })
    .strict(),
]);
const cell = z.union([
  z.string().max(8000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
export const bridgeViewSchema = z
  .object({
    id: z.string().min(1).max(100),
    title: z.string().min(1).max(500),
    type: z.enum(["table", "cards", "graph", "form"]),
    columns: z
      .array(
        z
          .object({
            key: z.string().min(1).max(100),
            title: z.string().max(200),
          })
          .strict(),
      )
      .max(20)
      .default([]),
    rows: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            values: z.record(cell),
            node_ids: z.array(uuid).max(50).default([]),
            actions: z.array(bridgeActionSchema).max(8).default([]),
          })
          .strict(),
      )
      .max(500)
      .default([]),
    edges: z
      .array(
        z
          .object({
            id: z.string().max(100),
            from: z.string().max(100),
            to: z.string().max(100),
            label: z.string().max(500),
          })
          .strict(),
      )
      .max(1000)
      .default([]),
    fields: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100),
            title: z.string().max(200),
            type: z.enum(["text", "number", "checkbox", "choice"]),
            required: z.boolean().default(false),
            choices: z.array(z.string().max(500)).max(100).default([]),
            value: cell.optional(),
          })
          .strict(),
      )
      .max(32)
      .default([]),
    actions: z.array(bridgeActionSchema).max(20).default([]),
  })
  .strict();
export const bridgeOutputSchema = z
  .object({
    bridge_version: z.literal("1.1"),
    requests: z.array(bridgeRequestSchema).max(8).default([]),
    views: z.array(bridgeViewSchema).max(8).default([]),
    message: z.string().max(8000).optional(),
    continuation: z.string().max(1000).optional(),
  })
  .strict();
export type BridgeGrant = z.infer<typeof bridgeGrantSchema>;
export type BridgeView = z.infer<typeof bridgeViewSchema>;
export type BridgeOutput = z.infer<typeof bridgeOutputSchema>;
export type BridgeRequest = z.infer<typeof bridgeRequestSchema>;
export type BridgeProposal = z.infer<typeof bridgeProposalSchema>;
export type BridgeReceipt = {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
};
/** JSON ABI input. No credentials, paths, generic RPC, DOM or network handles. */
export type BridgeRunInput = {
  api_version: "1.1.0";
  bridge_version: "1.1";
  run_id: string;
  round: number;
  operation_ids: string[];
  settings: Record<string, unknown>;
  scope: {
    grant_id: string;
    scope_fingerprint: string;
    node_ids: string[];
    missing_node_ids: string[];
    domains: z.infer<typeof bridgeDomainSchema>[];
    proposal_kinds: z.infer<typeof bridgeProposalKindSchema>[];
    disclosure: BridgeGrant["disclosure"];
    structure_revision: string;
    available: string[];
  };
  invocation: { command_id?: string; fields?: Record<string, unknown> } | null;
  cursor: string | null;
  receipts: BridgeReceipt[];
  budget: {
    rounds_remaining: number;
    requests_remaining: number;
    receipt_bytes: number;
  };
};
