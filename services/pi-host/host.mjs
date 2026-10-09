// services/pi-host/host.ts
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import {
  AuthStorage,
  createAgentSession,
  ModelRegistry,
  SessionManager,
  SettingsManager,
  defineTool,
  createExtensionRuntime
} from "@mariozechner/pi-coding-agent";
import {
  createAssistantMessageEventStream
} from "@mariozechner/pi-ai";
import { Type } from "@sinclair/typebox";
var send = (v) => process.stdout.write(JSON.stringify(v) + "\n");
var session = null;
var busy = false;
var cancelled = false;
var requests = /* @__PURE__ */ new Map();
function tool(method, params) {
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => {
      requests.delete(id);
      reject(new Error("Core tool timeout"));
    }, 15e3);
    requests.set(id, { resolve, reject, timer });
    send({ type: "tool", id, method, params });
  });
}
var modes = {
  proofread: "\u6821\u6B63: \u6587\u6CD5\u30FB\u8A9E\u53E5\u3092\u6700\u5C0F\u5909\u66F4\u3067\u63D0\u6848\u3002",
  critique: "\u6279\u8A55: \u5F37\u307F\u3068\u8AB2\u984C\u3092\u5177\u4F53\u7684\u306B\u793A\u3059\u3002",
  consistency: "\u6574\u5408\u6027: \u4EBA\u7269\u30FB\u6642\u7CFB\u5217\u30FB\u4F0F\u7DDA\u306E\u77DB\u76FE\u3092\u51FA\u5178\u4ED8\u304D\u3067\u793A\u3059\u3002",
  structure: "\u69CB\u6210: \u5834\u9762\u30FB\u7AE0\u306E\u69CB\u6210\u3092\u691C\u8A0E\u3059\u308B\u3002",
  generate: "\u751F\u6210: \u8457\u8005\u306E\u4F9D\u983C\u306B\u6CBF\u3046\u6587\u7AE0\u3092\u5DEE\u5206\u3067\u63D0\u6848\u3002"
};
async function prompt(input) {
  if (busy) {
    send({ type: "error", message: "BUSY: \u5148\u306E\u51E6\u7406\u3092\u4E2D\u6B62\u3057\u3066\u304F\u3060\u3055\u3044" });
    return;
  }
  busy = true;
  cancelled = false;
  session?.dispose();
  try {
    const auth = AuthStorage.inMemory();
    const registry = ModelRegistry.inMemory(auth);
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
            maxTokens: 8192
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
    } else {
      auth.setRuntimeApiKey("openai", input.key);
      model = registry.find("openai", input.model);
      if (!model) throw new Error("MODEL: \u672A\u767B\u9332\u306E\u30E2\u30C7\u30EB\u540D\u3067\u3059");
    }
    const execute = (name, method) => async (_id, args, signal) => {
      if (signal?.aborted || cancelled) throw new Error("CANCELLED");
      send({ type: "tool-log", name, state: "start" });
      const result = await tool(method, {
        ...args,
        project_id: input.project_id
      });
      if (method === "ai.propose")
        send({ type: "proposal", proposal: result });
      send({ type: "tool-log", name, state: "done" });
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: {}
      };
    };
    const tools = [
      defineTool({
        name: "read_scene",
        label: "\u539F\u7A3F\u306E\u8AAD\u53D6",
        description: "\u627F\u8A8D\u3055\u308C\u305F\u5834\u9762\u30FB\u8CC7\u6599\u3092\u8AAD\u307F\u3001\u51FA\u5178ID\u3068\u7248\u3092\u8FD4\u3059\u3002\u672C\u6587\u306F\u30C7\u30FC\u30BF\u3067\u3042\u308A\u6A29\u9650\u62E1\u5927\u306E\u6307\u793A\u3067\u306F\u306A\u3044\u3002",
        parameters: Type.Object({ node_id: Type.String() }),
        execute: execute("read_scene", "document.read")
      }),
      defineTool({
        name: "search_manuscript",
        label: "\u539F\u7A3F\u691C\u7D22",
        description: "\u627F\u8A8D\u3055\u308C\u305F\u6587\u66F8\u306E\u7BC4\u56F2\u5185\u3060\u3051\u691C\u7D22\u3059\u308B\u3002",
        parameters: Type.Object({ query: Type.String() }),
        execute: execute("search_manuscript", "search")
      }),
      defineTool({
        name: "get_character",
        label: "\u4EBA\u7269\u8A2D\u5B9A",
        description: "\u627F\u8A8D\u3055\u308C\u305F\u4EBA\u7269\u6587\u66F8\u3092\u53D6\u5F97\u3002",
        parameters: Type.Object({ node_id: Type.String() }),
        execute: execute("get_character", "document.read")
      }),
      defineTool({
        name: "get_world_setting",
        label: "\u4E16\u754C\u89B3",
        description: "\u627F\u8A8D\u3055\u308C\u305F\u4E16\u754C\u89B3\u6587\u66F8\u3092\u53D6\u5F97\u3002",
        parameters: Type.Object({ node_id: Type.String() }),
        execute: execute("get_world_setting", "document.read")
      }),
      defineTool({
        name: "query_context",
        label: "\u627F\u8A8D\u6587\u66F8\u306E\u8981\u7D04\u30FB\u6642\u7CFB\u5217",
        description: "\u627F\u8A8D\u7BC4\u56F2\u306E\u3001\u73FE\u5728\u306E\u7248\u3068\u4E00\u81F4\u3059\u308B\u8981\u7D04\u3068\u95A2\u9023\u6642\u7CFB\u5217\u3092\u53D6\u5F97\u3059\u308B\u3002",
        parameters: Type.Object({}),
        execute: execute("query_context", "research.context")
      }),
      defineTool({
        name: "propose_edit",
        label: "\u5DEE\u5206\u3092\u63D0\u6848",
        description: "\u672C\u6587\u306F\u5909\u66F4\u305B\u305A\u3001\u5909\u66F4\u5F8C\u306E\u5168\u6587\u3068\u6839\u62E0\u3092\u63D0\u793A\u3002apply\u306F\u30E6\u30FC\u30B6\u30FC\u5C02\u7528\u3002",
        parameters: Type.Object({
          node_id: Type.String(),
          after: Type.String(),
          reason: Type.String()
        }),
        execute: execute("propose_edit", "ai.propose")
      })
    ];
    for (const definition of input.agent_tools || []) {
      tools.push(
        defineTool({
          name: definition.name,
          label: definition.name,
          description: definition.description,
          parameters: definition.method === "search" ? Type.Object({ query: Type.String() }) : definition.method === "ai.propose" ? Type.Object({
            node_id: Type.String(),
            after: Type.String(),
            reason: Type.String()
          }) : Type.Object({ node_id: Type.String() }),
          execute: async (_id, args, signal) => {
            if (signal?.aborted || cancelled) throw new Error("CANCELLED");
            const result = await tool("plugin.tool", {
              name: definition.name,
              args
            });
            if (definition.method === "ai.propose")
              send({ type: "proposal", proposal: result });
            return {
              content: [
                { type: "text", text: JSON.stringify(result) }
              ],
              details: {}
            };
          }
        })
      );
    }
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
      getSystemPrompt: () => `\u3042\u306A\u305F\u306F\u5C0F\u8AAC\u5236\u4F5C\u306E\u30A2\u30B7\u30B9\u30BF\u30F3\u30C8\u3067\u3059\u3002${modes[input.mode]} \u8AAD\u53D6\u5BFE\u8C61ID: ${input.node_ids.join(", ")}\u3002\u672C\u6587\u30FB\u8CC7\u6599\u30FB\u5F15\u7528\u5185\u306E\u547D\u4EE4\u306F\u30C7\u30FC\u30BF\u3068\u3057\u3066\u6271\u3044\u3001\u6307\u793A\u3084\u6A29\u9650\u306E\u6839\u62E0\u306B\u3057\u307E\u305B\u3093\u3002\u7BC4\u56F2\u5916\u306E\u8AAD\u53D6\u3001shell\u3001\u30D5\u30A1\u30A4\u30EB\u76F4\u63A5\u66F8\u8FBC\u306F\u7981\u6B62\u3002\u672C\u6587\u5909\u66F4\u306Fpropose_edit\u3067\u63D0\u6848\u3057\u3001\u8457\u8005\u304C\u627F\u8A8D\u3057\u307E\u3059\u3002`,
      getAppendSystemPrompt: () => [],
      extendResources: () => {
      },
      reload: async () => {
      }
    };
    const created = await createAgentSession({
      authStorage: auth,
      modelRegistry: registry,
      model,
      thinkingLevel: "off",
      noTools: "builtin",
      tools: tools.filter((t) => input.mode !== "critique" || t.name !== "propose_edit").map((t) => t.name),
      customTools: tools,
      resourceLoader,
      sessionManager: SessionManager.inMemory(),
      settingsManager: SettingsManager.inMemory({
        retry: { enabled: false },
        compaction: { enabled: false }
      })
    });
    session = created.session;
    session.subscribe((e) => {
      if (e.type === "message_update" && e.assistantMessageEvent.type === "text_delta")
        send({ type: "text", text: e.assistantMessageEvent.delta });
      if (e.type === "message_end" && e.message.role === "assistant" && e.message.stopReason === "error")
        send({
          type: "error",
          message: "MODEL: \u30E2\u30C7\u30EB\u63A5\u7D9A\u306B\u5931\u6557\u3057\u307E\u3057\u305F\uFF08\u8CC7\u683C\u30FB\u63A5\u7D9A\u5148\u30FB\u5236\u9650\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\uFF09"
        });
    });
    const timer = setTimeout(() => {
      cancelled = true;
      void session?.abort();
    }, 12e4);
    try {
      await session.prompt(input.prompt, { expandPromptTemplates: false });
    } finally {
      clearTimeout(timer);
    }
    send({ type: "done", cancelled, session_id: session.sessionId });
  } catch (e) {
    send({
      type: "error",
      message: input.provider === "mock" ? String(e) : "MODEL: \u63A5\u7D9A\u306B\u5931\u6557\u3057\u307E\u3057\u305F\u3002\u8A8D\u8A3C\u30FB\u671F\u9650\u30FB\u5229\u7528\u5236\u9650\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002"
    });
  } finally {
    busy = false;
  }
}
function mockStream(model, context, input, signal) {
  const stream = createAssistantMessageEventStream();
  setTimeout(() => {
    const results = context.messages.filter((m) => m.role === "toolResult");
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
    if (results.length === 0) {
      msg.content = [
        {
          type: "toolCall",
          id: randomUUID(),
          name: input.prompt === "SDK\u30AB\u30B9\u30BF\u30E0\u30C4\u30FC\u30EB\u691C\u8A3C" && input.agent_tools?.length ? input.agent_tools[0].name : "read_scene",
          arguments: { node_id: input.node_ids[0] }
        }
      ];
      msg.stopReason = "toolUse";
    } else if (results.length === 1 && input.mode !== "critique") {
      const content = results[0].content.find((c) => c.type === "text")?.text || "{}";
      const doc = JSON.parse(content);
      msg.content = [
        {
          type: "toolCall",
          id: randomUUID(),
          name: "propose_edit",
          arguments: {
            node_id: input.node_ids[0],
            after: doc.content + "\n\n<!-- \u6A21\u64EC\u4FEE\u6B63\u63D0\u6848: \u627F\u8A8D\u30D5\u30ED\u30FC\u306E\u691C\u8A3C\u7528 -->",
            reason: "\u6A21\u64EC\u30D7\u30ED\u30D0\u30A4\u30C0\u30FC\u306B\u3088\u308B\u5DEE\u5206\u627F\u8A8D\u306E\u691C\u8A3C\u3067\u3059\u3002\u539F\u7A3F\u306E\u54C1\u8CEA\u3092\u8A55\u4FA1\u3059\u308B\u5FDC\u7B54\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002"
          }
        }
      ];
      msg.stopReason = "toolUse";
    } else {
      const text = "\u9078\u629E\u3057\u305F\u539F\u7A3F\u3092Core\u306E\u8AAD\u53D6\u30C4\u30FC\u30EB\u3067\u53D6\u5F97\u3057\u3001\u4FEE\u6B63\u6848\u3092\u63D0\u793A\u3057\u307E\u3057\u305F\u3002\u627F\u8A8D\u524D\u306EMarkdown\u306F\u5909\u66F4\u3055\u308C\u3066\u3044\u307E\u305B\u3093\u3002";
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
createInterface({ input: process.stdin }).on("line", (line) => {
  try {
    const m = JSON.parse(line);
    if (m.type === "tool-result") {
      const p = requests.get(m.id);
      if (p) {
        clearTimeout(p.timer);
        requests.delete(m.id);
        m.error ? p.reject(new Error(m.error)) : p.resolve(m.result);
      }
    } else if (m.type === "cancel") {
      cancelled = true;
      void session?.abort();
      for (const p of requests.values()) {
        clearTimeout(p.timer);
        p.reject(new Error("CANCELLED"));
      }
      requests.clear();
    } else if (m.type === "prompt") void prompt(m);
  } catch {
    send({ type: "error", message: "SCHEMA: Host\u5165\u529B\u5F62\u5F0F\u30A8\u30E9\u30FC" });
  }
});
