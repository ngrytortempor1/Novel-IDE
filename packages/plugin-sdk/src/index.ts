import { z } from "zod";
import {
  bridgeCapabilitySchema,
  bridgeDomainSchema,
  bridgeProposalKindSchema,
} from "./bridge";
export * from "./bridge";
const identifier = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);
export const operationSchema = z
  .object({
    method: z.enum([
      "document.read",
      "search",
      "ai.propose",
      "export.submit",
      "bridge.read",
      "bridge.state.get",
    ]),
    args: z.record(z.unknown()).default({}),
  })
  .strict();
export const manifestSchema = z
  .object({
    plugin_id: z
      .string()
      .max(100)
      .regex(/^[a-z0-9][a-z0-9.-]*$/),
    name: z.string().max(500).optional(),
    description: z.string().max(10000).optional(),
    publisher: z.string().min(1).max(500),
    signature: z.string().max(10000).nullable().optional(),
    version: z
      .string()
      .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/),
    api_version: z.string().regex(/^1\.[01]\.\d+$/),
    runtime: z.literal("wasm"),
    entry: z.string().regex(/^[a-zA-Z0-9_-]+\.wasm$/),
    dependencies: z
      .array(z.object({ plugin_id: z.string(), version: z.string() }).strict())
      .max(100)
      .default([]),
    capabilities: z
      .array(
        z.union([
          z.enum([
            "workspace.read",
            "workspace.write",
            "export",
            "ai.tool",
            "network",
          ]),
          bridgeCapabilitySchema,
        ]),
      )
      .max(20),
    bridge: z
      .object({
        domains: z.array(bridgeDomainSchema).max(12).default([]),
        proposals: z.array(bridgeProposalKindSchema).max(6).default([]),
      })
      .strict()
      .optional(),
    operation: operationSchema.optional(),
    commands: z
      .array(
        z
          .object({
            id: identifier,
            title: z.string().min(1).max(500),
            key: z.string().max(100).optional(),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    views: z
      .array(
        z
          .object({
            id: identifier,
            title: z.string().min(1).max(500),
            type: z.enum(["text", "timeline", "relations"]),
            content: z.string().max(10000).optional(),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    snippets: z
      .record(
        z
          .object({
            prefix: z.string().max(200).optional(),
            body: z.union([
              z.string().max(100000),
              z.array(z.string().max(10000)).max(1000),
            ]),
            description: z.string().max(1000).optional(),
          })
          .strict(),
      )
      .optional(),
    settings: z
      .object({
        properties: z.record(
          z
            .object({
              type: z.enum(["boolean", "string", "number"]),
              title: z.string().optional(),
              default: z
                .union([z.boolean(), z.string(), z.number()])
                .optional(),
            })
            .strict(),
        ),
      })
      .strict()
      .optional(),
    agent_tools: z
      .array(
        z
          .object({
            name: identifier,
            description: z.string().min(1).max(2000),
            operation: operationSchema,
          })
          .strict(),
      )
      .max(20)
      .optional(),
    events: z
      .array(z.enum(["document.saved", "project.changed", "plugin.crashed"]))
      .max(10)
      .optional(),
    document_providers: z
      .array(
        z
          .object({
            id: identifier,
            title: z.string().max(500),
            presentation: z.enum(["text", "markdown", "json"]),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    search_providers: z
      .array(z.object({ id: identifier, title: z.string().max(500) }).strict())
      .max(20)
      .optional(),
    export_providers: z
      .array(
        z
          .object({
            id: identifier,
            title: z.string().max(500),
            format: z.enum(["md", "docx", "pdf", "epub", "html"]),
            preset: z.record(z.unknown()).optional(),
          })
          .strict(),
      )
      .max(20)
      .optional(),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    if (
      !manifest.api_version.startsWith("1.1.") &&
      (manifest.bridge ||
        manifest.capabilities.some((cap) => cap.startsWith("bridge.")))
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Bridge requires Plugin API 1.1",
        path: ["api_version"],
      });
    if (manifest.api_version.startsWith("1.1.")) {
      if (manifest.capabilities.some((cap) => !cap.startsWith("bridge.")))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "API 1.1 uses scoped Bridge capabilities",
          path: ["capabilities"],
        });
      if (
        [
          manifest.operation,
          ...(manifest.agent_tools?.map((t) => t.operation) || []),
        ].some((op) => op && !op.method.startsWith("bridge."))
      )
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "API 1.1 uses typed Bridge operations",
          path: ["operation"],
        });
    }
  });
export type PluginManifest = z.infer<typeof manifestSchema>;
export function definePlugin(manifest: PluginManifest): PluginManifest {
  return manifestSchema.parse(manifest);
}
export type PluginEvent = {
  type: "document.saved" | "project.changed" | "plugin.crashed";
  project_id?: string;
  node_id?: string;
  revision?: string;
};

export interface WorkbenchBridge {
  call(method: string, params?: object): Promise<unknown>;
  system(action: string, params?: object): Promise<unknown>;
  onEvent(
    callback: (event: { event: string; data: object }) => void,
  ): () => void;
}
export function subscribe(
  bridge: WorkbenchBridge,
  events: PluginEvent["type"][],
  handler: (event: PluginEvent) => void,
): () => void {
  return bridge.onEvent((event) => {
    if (events.includes(event.event as PluginEvent["type"]))
      handler({ type: event.event as PluginEvent["type"], ...event.data });
  });
}
