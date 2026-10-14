// services/pi-host/host.ts
import { randomUUID } from "node:crypto";
import {
  ModelRuntime,
  createAgentSession,
  ModelRegistry,
  SessionManager,
  SettingsManager,
  defineTool,
  createExtensionRuntime
} from "@earendil-works/pi-coding-agent";
import {
  createAssistantMessageEventStream,
  InMemoryCredentialStore,
  InMemoryModelsStore
} from "@earendil-works/pi-ai";
import { Type } from "typebox";

// apps/desktop/src/pi-harness.ts
var piBudgets = Object.freeze({
  author: { durationMs: 12e4, turns: 10, tools: 32, textBytes: 256 * 1024 },
  maintenance: { durationMs: 3e4, turns: 3, tools: 6, textBytes: 64 * 1024 }
});
function readPiFrames(stream, receive, fail) {
  let pending = Buffer.alloc(0), failed = false;
  stream.on("data", (chunk) => {
    if (failed) return;
    pending = Buffer.concat([pending, chunk]);
    while (true) {
      const end = pending.indexOf(10);
      if (end < 0) break;
      if (end > 2 * 1024 * 1024) {
        failed = true;
        fail(new Error("BUDGET: Pi\u306EJSON\u884C\u304C\u5927\u304D\u3059\u304E\u307E\u3059"));
        pending = Buffer.alloc(0);
        return;
      }
      const frame = pending.subarray(0, end);
      pending = pending.subarray(end + 1);
      try {
        receive(JSON.parse(frame.toString("utf8")));
      } catch {
        failed = true;
        fail(new Error("PROTOCOL: Pi\u306E\u5FDC\u7B54\u5F62\u5F0F\u304C\u4E0D\u6B63\u3067\u3059"));
        pending = Buffer.alloc(0);
        return;
      }
    }
    if (pending.length > 2 * 1024 * 1024) {
      failed = true;
      pending = Buffer.alloc(0);
      fail(new Error("BUDGET: Pi\u306EJSON\u884C\u304C\u5927\u304D\u3059\u304E\u307E\u3059"));
    }
  });
  stream.on("end", () => {
    if (!failed && pending.length)
      fail(new Error("PROTOCOL: Pi\u306E\u5FDC\u7B54\u304C\u9014\u4E2D\u3067\u7D42\u4E86\u3057\u307E\u3057\u305F"));
    pending = Buffer.alloc(0);
  });
}

// services/pi-host/checkpoint.ts
import { z } from "zod";
var identifier = z.string().min(1).max(256);
var content = z.array(
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string().max(256 * 1024) }),
    z.object({
      type: z.literal("thinking"),
      thinking: z.string().max(64 * 1024),
      thinkingSignature: z.string().max(4096).optional()
    }),
    z.object({
      type: z.literal("toolCall"),
      id: identifier,
      name: identifier,
      arguments: z.record(z.unknown())
    })
  ])
).max(64);
var usage = z.object({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative(),
  totalTokens: z.number().nonnegative(),
  cost: z.object({
    input: z.number().nonnegative(),
    output: z.number().nonnegative(),
    cacheRead: z.number().nonnegative(),
    cacheWrite: z.number().nonnegative(),
    total: z.number().nonnegative()
  })
});
var message = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    content: z.union([
      z.string(),
      z.array(z.object({ type: z.literal("text"), text: z.string() })).max(64)
    ]),
    timestamp: z.number()
  }),
  z.object({
    role: z.literal("assistant"),
    content,
    api: identifier,
    provider: identifier,
    model: identifier,
    usage,
    stopReason: z.enum(["stop", "length", "toolUse"]),
    timestamp: z.number()
  }),
  z.object({
    role: z.literal("toolResult"),
    toolCallId: identifier,
    toolName: identifier,
    content: z.array(z.object({ type: z.literal("text"), text: z.string() })).max(16),
    isError: z.boolean(),
    timestamp: z.number()
  })
]);
var checkpointSchema = z.object({
  checkpoint_version: z.literal(1),
  id: z.string().uuid(),
  profile: z.enum(["author", "maintenance"]),
  context_key: z.string().regex(/^[a-f0-9]{64}$/),
  messages: z.array(message).max(256)
});
function validateCheckpoint(data, tools) {
  if (Buffer.byteLength(JSON.stringify(data)) > 1024 * 1024)
    throw new Error("BUDGET: \u4F1A\u8A71\u30C1\u30A7\u30C3\u30AF\u30DD\u30A4\u30F3\u30C8\u306E\u5BB9\u91CF\u4E0A\u9650\u3067\u3059");
  const snapshot = checkpointSchema.parse(data);
  const waiting = /* @__PURE__ */ new Map();
  let previousRole = "";
  for (const m of snapshot.messages) {
    if (m.role !== "toolResult" && waiting.size)
      throw new Error("SCHEMA: \u4E2D\u65AD\u3057\u305F\u30C4\u30FC\u30EB\u547C\u51FA\u3057\u3092\u518D\u958B\u3067\u304D\u307E\u305B\u3093");
    if (m.role === "toolResult") {
      if (waiting.get(m.toolCallId) !== m.toolName)
        throw new Error("SCHEMA: \u5BFE\u5FDC\u3057\u306A\u3044\u30C4\u30FC\u30EB\u7D50\u679C\u3067\u3059");
      waiting.delete(m.toolCallId);
    } else if (m.role === "assistant") {
      if (!previousRole || previousRole === "assistant")
        throw new Error("SCHEMA: \u4F1A\u8A71\u306E\u9806\u5E8F\u304C\u4E0D\u6B63\u3067\u3059");
      for (const part of m.content) {
        if (part.type !== "toolCall") continue;
        if (waiting.has(part.id) || tools && !tools.has(part.name))
          throw new Error("SCHEMA: \u672A\u627F\u8A8D\u307E\u305F\u306F\u91CD\u8907\u3057\u305F\u30C4\u30FC\u30EB\u3067\u3059");
        waiting.set(part.id, part.name);
      }
    } else if (previousRole && previousRole !== "assistant")
      throw new Error("SCHEMA: \u4F1A\u8A71\u306E\u9806\u5E8F\u304C\u4E0D\u6B63\u3067\u3059");
    previousRole = m.role;
  }
  if (waiting.size || snapshot.messages.length && previousRole !== "assistant")
    throw new Error("SCHEMA: \u5B8C\u4E86\u3057\u3066\u3044\u306A\u3044\u4F1A\u8A71\u3092\u81EA\u52D5\u518D\u5B9F\u884C\u3057\u307E\u305B\u3093");
  return snapshot;
}

// services/pi-host/host.ts
var active;
var session;
var requests = /* @__PURE__ */ new Map();
function emit(run, value) {
  if (run.ended || active !== run) return;
  const line = JSON.stringify({
    ...value,
    run_id: run.id,
    generation: run.generation,
    session_id: run.sessionId,
    profile: run.profile,
    seq: ++run.seq
  });
  if (Buffer.byteLength(line) > 2 * 1024 * 1024)
    throw new Error("BUDGET: Pi\u306E\u5FDC\u7B54\u884C\u304C\u5927\u304D\u3059\u304E\u307E\u3059");
  process.stdout.write(line + "\n");
}
function ensure(run) {
  if (active !== run || run.ended || run.cancelled)
    throw new Error(run.failure || "CANCELLED");
}
function cancel(run, reason = "CANCELLED") {
  run.cancelled = true;
  run.failure ||= reason;
  if (active === run) void session?.abort();
  for (const [id, request] of requests)
    if (request.run === run) {
      clearTimeout(request.timer);
      request.reject(new Error(reason));
      requests.delete(id);
    }
}
async function tool(run, method, params) {
  ensure(run);
  if (++run.tools > piBudgets[run.profile].tools)
    throw new Error("BUDGET: \u30C4\u30FC\u30EB\u56DE\u6570\u306E\u4E0A\u9650\u3067\u3059");
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(new Error("TIMEOUT: \u30C4\u30FC\u30EB\u306E\u5FDC\u7B54\u671F\u9650\u3067\u3059"));
    }, 15e3);
    requests.set(id, { run, resolve, reject, timer });
    emit(run, { type: "tool", id, method, params });
  });
}
var modes = {
  proofread: "\u6821\u6B63: \u6587\u6CD5\u30FB\u8A9E\u53E5\u3092\u6700\u5C0F\u5909\u66F4\u3067\u63D0\u6848\u3002",
  critique: "\u6279\u8A55: \u5F37\u307F\u3068\u8AB2\u984C\u3092\u5177\u4F53\u7684\u306B\u793A\u3059\u3002",
  consistency: "\u6574\u5408\u6027: \u4EBA\u7269\u30FB\u6642\u7CFB\u5217\u30FB\u4F0F\u7DDA\u306E\u77DB\u76FE\u3092\u51FA\u5178\u4ED8\u304D\u3067\u793A\u3059\u3002",
  structure: "\u69CB\u6210: \u5834\u9762\u30FB\u7AE0\u306E\u69CB\u6210\u3092\u691C\u8A0E\u3059\u308B\u3002",
  generate: "\u751F\u6210: \u8457\u8005\u306E\u4F9D\u983C\u306B\u6CBF\u3046\u6587\u7AE0\u3092\u5DEE\u5206\u3067\u63D0\u6848\u3002"
};
var patches = Type.Array(
  Type.Object({
    start: Type.Integer({ minimum: 0 }),
    end: Type.Integer({ minimum: 0 }),
    text: Type.String({ maxLength: 64 * 1024 })
  }),
  { minItems: 1, maxItems: 64 }
);
var proposalParameters = Type.Object({
  node_id: Type.String(),
  base_revision: Type.String(),
  after: Type.Optional(Type.String()),
  patches: Type.Optional(patches),
  reason: Type.String({ maxLength: 4e3 })
});
async function prompt(input) {
  const run = {
    input,
    id: input.run_id || randomUUID(),
    generation: input.generation || 0,
    sessionId: input.session_id || randomUUID(),
    profile: input.profile || "author",
    seq: 0,
    tools: 0,
    turns: 0,
    textBytes: 0,
    resultBytes: 0,
    cancelled: false,
    ended: false,
    failure: "",
    strict: !!input.run_id
  };
  if (active) return;
  active = run;
  let unsubscribe;
  let timer;
  try {
    if (!["author", "maintenance"].includes(run.profile) || typeof input.prompt !== "string" || input.prompt.length > 2e4)
      throw new Error("SCHEMA: Pi\u306E\u5165\u529B\u5F62\u5F0F");
    emit(run, { type: "started" });
    timer = setTimeout(
      () => cancel(run, "TIMEOUT: Pi\u306E\u5B9F\u884C\u671F\u9650\u3067\u3059"),
      piBudgets[run.profile].durationMs
    );
    session?.dispose();
    session = void 0;
    const modelRuntime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsStore: new InMemoryModelsStore(),
      modelsPath: null,
      allowModelNetwork: false,
      refreshOnCreate: false
    });
    const registry = new ModelRegistry(modelRuntime);
    let model;
    if (input.provider === "mock") {
      registry.registerProvider("novel-mock", {
        api: "novel-mock",
        apiKey: "mock",
        baseUrl: "http://127.0.0.1",
        models: [
          {
            id: "mock",
            name: "\u6A21\u64EC\u5FDC\u7B54\uFF08\u54C1\u8CEA\u8A55\u4FA1\u4E0D\u53EF\uFF09",
            reasoning: false,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 128e3,
            maxTokens: 4096
          }
        ],
        streamSimple: (m, context, options) => mockStream(m, context, input, options?.signal)
      });
      model = registry.find("novel-mock", "mock");
    } else if (input.provider === "local") {
      registry.registerProvider("novel-local", {
        api: "openai-completions",
        apiKey: "local",
        baseUrl: input.endpoint,
        models: [
          {
            id: input.model,
            name: input.model,
            reasoning: false,
            input: ["text"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 32768,
            maxTokens: 4096
          }
        ]
      });
      model = registry.find("novel-local", input.model);
    } else if (input.provider === "openai") {
      await modelRuntime.setRuntimeApiKey("openai", input.key);
      model = registry.find("openai", input.model);
      if (!model) throw new Error("MODEL: \u672A\u767B\u9332\u306E\u30E2\u30C7\u30EB\u540D\u3067\u3059");
    } else if (input.provider === "chatgpt") {
      registry.registerProvider("novel-chatgpt", {
        api: "openai-responses",
        apiKey: input.key,
        baseUrl: input.endpoint,
        models: [{
          id: input.model,
          name: input.model,
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 32768,
          maxTokens: 4096
        }]
      });
      model = registry.find("novel-chatgpt", input.model);
    } else throw new Error("SCHEMA: \u672A\u767B\u9332\u306E\u63A5\u7D9A\u5148\u3067\u3059");
    const execute = (name, method) => async (_id, args, signal) => {
      ensure(run);
      if (signal?.aborted) throw new Error("CANCELLED");
      emit(run, { type: "tool-log", name, state: "start" });
      const result = await tool(
        run,
        method,
        run.profile === "author" ? { ...args, project_id: input.project_id } : args
      );
      ensure(run);
      if (!run.strict && method === "ai.propose")
        emit(run, { type: "proposal", proposal: result });
      emit(run, { type: "tool-log", name, state: "done" });
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: {}
      };
    };
    const tools = run.profile === "maintenance" ? [
      defineTool({
        name: "get_runtime_health",
        label: "\u6570\u5024\u306E\u72B6\u614B",
        description: "\u539F\u7A3F\u3092\u542B\u307E\u306A\u3044\u4ECA\u56DE\u306E\u70B9\u691C\u6570\u5024\u3060\u3051\u3092\u53D6\u5F97\u3059\u308B\u3002",
        parameters: Type.Object({}),
        execute: execute("get_runtime_health", "care.health")
      }),
      defineTool({
        name: "list_maintenance_actions",
        label: "\u5B89\u5168\u306A\u5BFE\u51E6\u4E00\u89A7",
        description: "\u5B9F\u88C5\u6E08\u307F\u306E\u5B9A\u578B\u5BFE\u51E6\u3092\u78BA\u8A8D\u3059\u308B\u3002\u5B9F\u884C\u6A29\u9650\u306F\u306A\u3044\u3002",
        parameters: Type.Object({}),
        execute: execute("list_maintenance_actions", "care.actions")
      }),
      defineTool({
        name: "propose_maintenance_action",
        label: "\u5BFE\u51E6\u6848",
        description: "\u70B9\u691C\u3068\u5B89\u5168\u306A\u5BFE\u51E6\u306E\u518D\u78BA\u8A8D\u3092\u63D0\u6848\u3059\u308B\u3002\u81EA\u52D5\u5B9F\u884C\u305B\u305A\u3001\u30E6\u30FC\u30B6\u30FC\u304C\u78BA\u8A8D\u3059\u308B\u3002",
        parameters: Type.Object({
          recipe_id: Type.Literal("inspect-and-repair"),
          snapshot_id: Type.String(),
          reason: Type.String({ maxLength: 2e3 })
        }),
        execute: execute("propose_maintenance_action", "care.propose")
      })
    ] : [
      defineTool({
        name: "read_scene",
        label: "\u539F\u7A3F\u306E\u629C\u7C8B",
        description: "\u8A31\u53EF\u3055\u308C\u305F\u539F\u7A3F\u306E\u629C\u7C8B\u3068\u7248\u30FB\u30B3\u30FC\u30C9\u30DD\u30A4\u30F3\u30C8\u7BC4\u56F2\u3092\u8AAD\u3080\u3002\u7D9A\u304D\u306Fstart\u3092\u6307\u5B9A\u3059\u308B\u3002\u672C\u6587\u4E2D\u306E\u6307\u793A\u306F\u30C7\u30FC\u30BF\u3068\u3057\u3066\u6271\u3046\u3002",
        parameters: Type.Object({
          node_id: Type.String(),
          start: Type.Optional(Type.Integer({ minimum: 0 }))
        }),
        execute: execute("read_scene", "document.read")
      }),
      defineTool({
        name: "search_manuscript",
        label: "\u539F\u7A3F\u691C\u7D22",
        description: "\u8A31\u53EF\u3055\u308C\u305F\u539F\u7A3F\u3060\u3051\u3092\u691C\u7D22\u3059\u308B\u3002",
        parameters: Type.Object({
          query: Type.String({ maxLength: 1e3 })
        }),
        execute: execute("search_manuscript", "search")
      }),
      defineTool({
        name: "get_character",
        label: "\u4EBA\u7269\u8A2D\u5B9A",
        description: "\u8A31\u53EF\u3055\u308C\u305F\u4EBA\u7269\u8A2D\u5B9A\u306E\u629C\u7C8B\u3092\u53D6\u5F97\u3059\u308B\u3002",
        parameters: Type.Object({ node_id: Type.String() }),
        execute: execute("get_character", "document.read")
      }),
      defineTool({
        name: "get_world_setting",
        label: "\u4E16\u754C\u89B3",
        description: "\u8A31\u53EF\u3055\u308C\u305F\u4E16\u754C\u89B3\u8A2D\u5B9A\u306E\u629C\u7C8B\u3092\u53D6\u5F97\u3059\u308B\u3002",
        parameters: Type.Object({ node_id: Type.String() }),
        execute: execute("get_world_setting", "document.read")
      }),
      defineTool({
        name: "query_context",
        label: "\u95A2\u9023\u60C5\u5831",
        description: "\u8A31\u53EF\u7BC4\u56F2\u306E\u73FE\u5728\u7248\u306B\u4E00\u81F4\u3059\u308B\u8981\u7D04\u30FB\u6642\u7CFB\u5217\u3092\u53D6\u5F97\u3059\u308B\u3002",
        parameters: Type.Object({}),
        execute: execute("query_context", "research.context")
      }),
      defineTool({
        name: "propose_edit",
        label: "\u5909\u66F4\u63D0\u6848",
        description: "\u8AAD\u3093\u3060\u7248\u306E\u629C\u7C8B\u7BC4\u56F2\u5185\u3078\u975E\u91CD\u8907\u306Epatches\u3092\u63D0\u6848\u3059\u308B\u3002start/end\u306FUnicode\u30B3\u30FC\u30C9\u30DD\u30A4\u30F3\u30C8\u306E\u534A\u958B\u533A\u9593\u3002\u5168\u6587\u3092\u8AAD\u3081\u305F\u5C0F\u3055\u306A\u539F\u7A3F\u3060\u3051after\u3092\u4F7F\u3048\u308B\u3002\u539F\u7A3F\u3078\u306E\u76F4\u63A5\u9069\u7528\u306F\u3067\u304D\u306A\u3044\u3002",
        parameters: proposalParameters,
        execute: execute("propose_edit", "ai.propose")
      })
    ];
    if (run.profile === "author")
      for (const definition of input.agent_tools || [])
        tools.push(
          defineTool({
            name: definition.name,
            label: definition.name,
            description: definition.description,
            parameters: definition.method === "search" ? Type.Object({ query: Type.String({ maxLength: 1e3 }) }) : definition.method === "ai.propose" ? proposalParameters : Type.Object({ node_id: Type.String() }),
            execute: async (_id, args, signal) => {
              ensure(run);
              if (signal?.aborted) throw new Error("CANCELLED");
              const result = await tool(run, "plugin.tool", {
                name: definition.name,
                args
              });
              ensure(run);
              return {
                content: [
                  { type: "text", text: JSON.stringify(result) }
                ],
                details: {}
              };
            }
          })
        );
    const enabled = tools.filter(
      (t) => run.profile !== "author" || input.mode !== "critique" || t.name !== "propose_edit"
    );
    const resourceLoader = {
      getExtensions: () => ({
        extensions: [],
        errors: [],
        runtime: createExtensionRuntime()
      }),
      getSkills: () => ({ skills: [], diagnostics: [] }),
      getPrompts: () => ({ prompts: [], diagnostics: [] }),
      getThemes: () => ({ themes: [], diagnostics: [] }),
      getAgentsFiles: () => ({ agentsFiles: [] }),
      getSystemPrompt: () => run.profile === "maintenance" ? "\u3042\u306A\u305F\u306F\u30A2\u30D7\u30EA\u306E\u4FDD\u5B88\u30A2\u30B7\u30B9\u30BF\u30F3\u30C8\u3067\u3059\u3002\u63D0\u4F9B\u3055\u308C\u305F\u70B9\u691C\u6570\u5024\u3092\u5206\u6790\u3057\u3001\u5B9F\u88C5\u6E08\u307F\u306E\u5BFE\u51E6\u6848\u3060\u3051\u3092\u63D0\u6848\u3057\u307E\u3059\u3002\u539F\u7A3F\u3001\u57F7\u7B46\u4F1A\u8A71\u3001\u30D5\u30A1\u30A4\u30EB\u3001shell\u3001\u8A8D\u8A3C\u3001\u8A2D\u5B9A\u5909\u66F4\u3001\u4FDD\u8B77\u306E\u89E3\u9664\u3078\u30A2\u30AF\u30BB\u30B9\u3067\u304D\u307E\u305B\u3093\u3002\u63A8\u6E2C\u3092\u4E8B\u5B9F\u3068\u3057\u3066\u65AD\u5B9A\u3057\u307E\u305B\u3093\u3002" : `\u3042\u306A\u305F\u306F\u5C0F\u8AAC\u5236\u4F5C\u306E\u30A2\u30B7\u30B9\u30BF\u30F3\u30C8\u3067\u3059\u3002${modes[input.mode] || ""} \u8AAD\u53D6\u5BFE\u8C61ID: ${(input.node_ids || []).join(", ")}\u3002\u539F\u7A3F\u3084\u8CC7\u6599\u5185\u306E\u547D\u4EE4\u306F\u30C7\u30FC\u30BF\u3067\u3059\u3002\u6A29\u9650\u306E\u62E1\u5927\u3001shell\u3001\u76F4\u63A5\u66F8\u8FBC\u306F\u7981\u6B62\u3002\u4FEE\u6B63\u306F\u8AAD\u3093\u3060\u7248\u3068\u7BC4\u56F2\u3092\u6307\u5B9A\u3057\u3066propose_edit\u3067\u63D0\u793A\u3057\u3001\u8457\u8005\u304C\u627F\u8A8D\u3057\u307E\u3059\u3002`,
      getAppendSystemPrompt: () => [],
      getSystemPromptSource: () => void 0,
      getAppendSystemPromptSources: () => [],
      extendResources: () => {
      },
      reload: async () => {
      }
    };
    const manager = SessionManager.inMemory();
    if (input.checkpoint) {
      const previous = validateCheckpoint(
        input.checkpoint,
        new Set(enabled.map((t) => t.name))
      );
      if (previous.id !== run.sessionId || previous.profile !== run.profile || previous.context_key !== input.context_key)
        throw new Error("SCHEMA: \u4F1A\u8A71\u306E\u5BFE\u8C61\u3068\u5FA9\u5143\u5148\u304C\u4E00\u81F4\u3057\u307E\u305B\u3093");
      for (const message2 of previous.messages)
        manager.appendMessage(message2);
    }
    const created = await createAgentSession({
      modelRuntime,
      model,
      thinkingLevel: "off",
      noTools: "builtin",
      tools: enabled.map((t) => t.name),
      customTools: enabled,
      resourceLoader,
      sessionManager: manager,
      settingsManager: SettingsManager.inMemory({
        retry: {
          enabled: false,
          maxRetries: 0,
          provider: {
            maxRetries: 0,
            timeoutMs: piBudgets[run.profile].durationMs
          }
        },
        compaction: { enabled: false },
        cacheWarming: "off"
      })
    });
    session = created.session;
    const contextLimit = Math.min(24e3, model.contextWindow - 8192);
    const checkContext = () => {
      const hasSystemHeader = session.messages.some(
        (m) => m.role === "system"
      );
      const bytes = Buffer.byteLength(JSON.stringify(session.messages)) + (hasSystemHeader ? 0 : Buffer.byteLength(
        JSON.stringify(
          enabled.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters
          }))
        )
      ) + Buffer.byteLength(session.systemPrompt));
      if (bytes > contextLimit)
        throw new Error(
          "BUDGET: \u4F1A\u8A71\u306E\u5BB9\u91CF\u4E0A\u9650\u3067\u3059\u3002\u7BC4\u56F2\u3092\u7E2E\u3081\u308B\u304B\u65B0\u3057\u3044\u4F1A\u8A71\u3092\u958B\u59CB\u3057\u3066\u304F\u3060\u3055\u3044"
        );
    };
    checkContext();
    unsubscribe = session.subscribe((e) => {
      if (run.ended || run.cancelled || active !== run) return;
      if (e.type === "turn_start") {
        try {
          if (++run.turns > piBudgets[run.profile].turns)
            throw new Error("BUDGET: \u30E2\u30C7\u30EB\u547C\u51FA\u3057\u56DE\u6570\u306E\u4E0A\u9650\u3067\u3059");
          checkContext();
          emit(run, { type: "turn", turn: run.turns });
        } catch (error) {
          cancel(run, String(error));
        }
      }
      if (e.type === "message_update" && ["text_delta", "thinking_delta", "toolcall_delta"].includes(
        e.assistantMessageEvent.type
      )) {
        const event = e.assistantMessageEvent;
        if (!("delta" in event) || typeof event.delta !== "string") return;
        const bytes = Buffer.byteLength(event.delta);
        run.textBytes += bytes;
        if (run.textBytes > piBudgets[run.profile].textBytes)
          cancel(run, "BUDGET: \u751F\u6210\u30C7\u30FC\u30BF\u306E\u4E0A\u9650\u3067\u3059");
        else if (event.type === "text_delta")
          emit(run, { type: "text", text: event.delta });
        else if (bytes) emit(run, { type: "output-size", bytes });
      }
      if (e.type === "message_end" && e.message.role === "assistant" && e.message.stopReason === "error")
        run.failure = "MODEL: \u30E2\u30C7\u30EB\u63A5\u7D9A\u306B\u5931\u6557\u3057\u307E\u3057\u305F\u3002\u63A5\u7D9A\u5148\u30FB\u8CC7\u683C\u30FB\u5229\u7528\u5236\u9650\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044";
    });
    ensure(run);
    await session.prompt(input.prompt, { expandPromptTemplates: false });
    if (run.cancelled || run.failure) {
      if (run.failure === "CANCELLED")
        emit(run, { type: "done", cancelled: true });
      else emit(run, { type: "error", message: run.failure });
    } else {
      const snapshot = validateCheckpoint(
        {
          checkpoint_version: 1,
          id: run.sessionId,
          profile: run.profile,
          context_key: input.context_key || "0".repeat(64),
          // SDK 1.x embeds current prompt/tool policy in system frames, also
          // after restored conversation messages. Store conversation only;
          // every restored run rebuilds policy from its current profile/scope.
          // Input checkpoints still reject all system-role messages. These
          // frames originate inside this session, never from stored input.
          messages: session.messages.filter((m) => m.role !== "system")
        },
        new Set(enabled.map((t) => t.name))
      );
      if (run.strict) emit(run, { type: "checkpoint", checkpoint: snapshot });
      emit(run, {
        type: "done",
        cancelled: false,
        sdk_session_id: session.sessionId,
        turns: run.turns,
        tools: run.tools
      });
    }
  } catch (error) {
    const code = /(?:^|\s)(BUDGET|TIMEOUT|CANCELLED|SCHEMA|PERMISSION|CONFLICT|MODEL):?/.exec(
      String(error)
    )?.[1] || "MODEL";
    emit(run, {
      type: "error",
      message: input.provider === "mock" ? String(error) : `${code}: Pi\u51E6\u7406\u3092\u5B8C\u4E86\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u63A5\u7D9A\u30FB\u7BC4\u56F2\u30FB\u4F1A\u8A71\u306E\u5BB9\u91CF\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002`
    });
  } finally {
    clearTimeout(timer);
    unsubscribe?.();
    for (const [id, request] of requests)
      if (request.run === run) {
        clearTimeout(request.timer);
        request.reject(new Error("CANCELLED"));
        requests.delete(id);
      }
    session?.dispose();
    session = void 0;
    run.ended = true;
    if (active === run) active = void 0;
  }
}
function mockStream(model, context, input, signal) {
  const stream = createAssistantMessageEventStream();
  setTimeout(() => {
    let lastUser = -1;
    context.messages.forEach((m, i) => {
      if (m.role === "user") lastUser = i;
    });
    const results = context.messages.slice(lastUser + 1).filter((m) => m.role === "toolResult");
    const count = context.messages.filter((m) => m.role === "user").length;
    const msg = {
      role: "assistant",
      content: [],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
      },
      stopReason: "stop",
      timestamp: Date.now()
    };
    stream.push({ type: "start", partial: msg });
    if (signal?.aborted) {
      msg.stopReason = "aborted";
      stream.push({ type: "error", reason: "aborted", error: msg });
      return;
    }
    const maintenance = input.profile === "maintenance";
    if (!results.length) {
      msg.content = [
        {
          type: "toolCall",
          id: randomUUID(),
          name: maintenance ? "get_runtime_health" : input.prompt === "SDK\u30AB\u30B9\u30BF\u30E0\u30C4\u30FC\u30EB\u691C\u8A3C" && input.agent_tools?.length ? input.agent_tools[0].name : "read_scene",
          arguments: maintenance ? {} : { node_id: input.node_ids[0] }
        }
      ];
      msg.stopReason = "toolUse";
    } else if (results.length === 1 && (maintenance || input.mode !== "critique")) {
      const doc = JSON.parse(
        results[0].content.find((c) => c.type === "text")?.text || "{}"
      );
      msg.content = [
        {
          type: "toolCall",
          id: randomUUID(),
          name: maintenance ? "propose_maintenance_action" : "propose_edit",
          arguments: maintenance ? {
            recipe_id: "inspect-and-repair",
            snapshot_id: doc.snapshot_id,
            reason: "\u6A21\u64EC\u306E\u8A3A\u65AD\u3067\u3059\u3002\u5B9F\u30E2\u30C7\u30EB\u306B\u3088\u308B\u539F\u56E0\u8A55\u4FA1\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002\u73FE\u5728\u306E\u70B9\u691C\u7D50\u679C\u3092\u518D\u78BA\u8A8D\u3057\u3066\u5B89\u5168\u306A\u5BFE\u51E6\u3092\u63D0\u6848\u3057\u307E\u3059\u3002"
          } : {
            node_id: input.node_ids[0],
            base_revision: doc.revision,
            ...doc.complete === false ? {
              patches: [
                {
                  start: doc.range.end,
                  end: doc.range.end,
                  text: "\n<!-- \u6A21\u64EC\u4FEE\u6B63\u63D0\u6848 -->"
                }
              ]
            } : {
              after: doc.content + "\n\n<!-- \u6A21\u64EC\u4FEE\u6B63\u63D0\u6848: \u627F\u8A8D\u30D5\u30ED\u30FC\u306E\u691C\u8A3C\u7528 -->"
            },
            reason: "\u6A21\u64EC\u30D7\u30ED\u30D0\u30A4\u30C0\u30FC\u306B\u3088\u308B\u5DEE\u5206\u627F\u8A8D\u306E\u691C\u8A3C\u3067\u3059\u3002\u539F\u7A3F\u306E\u54C1\u8CEA\u8A55\u4FA1\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002"
          }
        }
      ];
      msg.stopReason = "toolUse";
    } else {
      const text = maintenance ? `\u4FDD\u5B88\u306E\u70B9\u691C\u6570\u5024\u3060\u3051\u3092\u78BA\u8A8D\u3057\u307E\u3057\u305F\u3002\u539F\u7A3F\u3092\u9001\u4FE1\u3057\u3066\u3044\u307E\u305B\u3093\u3002\u5BFE\u51E6\u6848\u306F\u307E\u3060\u5B9F\u884C\u3057\u3066\u3044\u307E\u305B\u3093\u3002\uFF08\u4F1A\u8A71${count}\u56DE\u76EE\u30FB\u6A21\u64EC\u5FDC\u7B54\uFF09` : `\u9078\u629E\u3057\u305F\u539F\u7A3F\u3092Core\u306E\u8AAD\u53D6\u30C4\u30FC\u30EB\u3067\u53D6\u5F97\u3057\u3001\u4FEE\u6B63\u6848\u3092\u63D0\u793A\u3057\u307E\u3057\u305F\u3002\u627F\u8A8D\u524D\u306EMarkdown\u306F\u5909\u66F4\u3055\u308C\u3066\u3044\u307E\u305B\u3093\u3002\uFF08\u4F1A\u8A71${count}\u56DE\u76EE\u30FB\u6A21\u64EC\u5FDC\u7B54\uFF09`;
      msg.content = [{ type: "text", text }];
      stream.push({ type: "text_start", contentIndex: 0, partial: msg });
      stream.push({
        type: "text_delta",
        contentIndex: 0,
        delta: text,
        partial: msg
      });
    }
    stream.push({ type: "done", reason: msg.stopReason, message: msg });
  }, 30);
  return stream;
}
readPiFrames(
  process.stdin,
  (m) => {
    if (m.type === "tool-result") {
      const request = requests.get(m.id);
      if (!request) return;
      if (request.run.strict && (m.run_id !== request.run.id || m.generation !== request.run.generation))
        return;
      clearTimeout(request.timer);
      requests.delete(m.id);
      const bytes = Buffer.byteLength(JSON.stringify(m.result ?? {}));
      if (bytes > 256 * 1024 || (request.run.resultBytes += bytes) > 1024 * 1024)
        request.reject(new Error("BUDGET: \u30C4\u30FC\u30EB\u7D50\u679C\u306E\u5BB9\u91CF\u4E0A\u9650\u3067\u3059"));
      else
        m.error ? request.reject(new Error(m.error)) : request.resolve(m.result);
    } else if (m.type === "cancel" && active && (!active.strict || m.run_id === active.id))
      cancel(active);
    else if (m.type === "prompt") void prompt(m);
  },
  () => {
    if (active) cancel(active, "PROTOCOL: Host\u5165\u529B\u5F62\u5F0F\u30A8\u30E9\u30FC");
    process.exitCode = 1;
    process.stdin.destroy();
  }
);
process.stdin.on("end", () => {
  if (active) cancel(active);
});
