import { createServer, type Server } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import type { ChatGPTClient } from "../../../vendor/siwc-local/src/index";
import { apiError } from "../../../vendor/siwc-local/src/errors";

// Only Pi's private pipe receives this single-run capability. OAuth credentials
// stay in Main. No cookies, browser origins, redirects or arbitrary upstream URLs.
export function chatGPTPayload(raw: any, model: string) {
  if (
    !raw ||
    raw.model !== model ||
    !Array.isArray(raw.input) ||
    raw.input.length > 4096
  )
    throw new Error("Invalid ChatGPT input");
  const input = raw.input.map((item: any) => {
    if (!item || typeof item !== "object") throw new Error("Invalid item");
    if (item.role === "system") return { ...item, role: "developer" };
    if (item.type === "function_call") return { ...item, namespace: "novel" };
    return item;
  });
  const functions = raw.tools ?? [];
  if (
    !Array.isArray(functions) ||
    functions.some((tool: any) => tool.type !== "function")
  )
    throw new Error("Invalid tools");
  // Allow-list the current preview fields; unsupported API-key options are omitted.
  return {
    model,
    input,
    store: false,
    stream: true,
    ...(typeof raw.instructions === "string"
      ? { instructions: raw.instructions }
      : {}),
    ...(functions.length
      ? {
          tools: [
            {
              type: "namespace",
              name: "novel",
              description: "承認済みの小説作業ツール",
              tools: functions,
            },
          ],
        }
      : {}),
    ...(raw.reasoning ? { reasoning: raw.reasoning } : {}),
    ...(raw.include ? { include: raw.include } : {}),
  };
}

export async function* chatGPTEvents(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  diagnose: (diagnostic: ReturnType<typeof apiError>) => void = () => {},
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "",
    total = 0,
    completed = false;
  const failure =
    'data: {"type":"error","code":"chatgpt_stream_failed","message":"ChatGPTの応答が完了しませんでした。接続または利用上限を確認してください。"}\n\n';
  try {
    while (!completed) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.length;
      if (total > 16 * 1024 * 1024) throw new Error("Response too large");
      buffer += decoder.decode(chunk.value, { stream: true });
      if (buffer.length > 1024 * 1024) throw new Error("Event too large");
      while (true) {
        const separator = /\r?\n\r?\n/.exec(buffer);
        if (!separator) break;
        const frame = buffer.slice(0, separator.index);
        buffer = buffer.slice(separator.index + separator[0].length);
        const data = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (!data || data === "[DONE]") continue;
        const event = JSON.parse(data);
        if (!event || typeof event.type !== "string")
          throw new Error("Invalid event");
        if (
          ["error", "response.failed", "response.incomplete"].includes(
            event.type,
          )
        ) {
          diagnose(apiError(event.type === "error" ? event : event.response));
          yield failure;
          return;
        }
        if (event.type === "response.completed") {
          if (event.response?.status !== "completed") {
            yield failure;
            return;
          }
          completed = true;
        }
        yield `data: ${JSON.stringify(event)}\n\n`;
        if (completed) break;
      }
    }
    if (!completed) yield failure;
  } catch {
    if (!signal.aborted) yield failure;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export class ChatGPTBridge {
  private server?: Server;
  private controller = new AbortController();
  private busy = false;
  readonly key = randomBytes(32).toString("hex");
  endpoint = "";
  constructor(
    private client: Pick<ChatGPTClient, "withResponse">,
    private model: string,
    private ensure: () => void,
  ) {}
  async start() {
    const server = createServer(async (request, response) => {
      const supplied = Buffer.from(String(request.headers.authorization ?? ""));
      const expected = Buffer.from(`Bearer ${this.key}`);
      if (
        request.method !== "POST" ||
        request.url !== "/v1/responses" ||
        request.headers.origin ||
        supplied.length !== expected.length ||
        !timingSafeEqual(supplied, expected) ||
        this.busy
      ) {
        response.writeHead(403).end();
        return;
      }
      this.busy = true;
      const disconnected = new AbortController();
      response.on("close", () => disconnected.abort());
      const signal = AbortSignal.any([
        this.controller.signal,
        disconnected.signal,
      ]);
      try {
        this.ensure();
        let size = 0;
        const chunks: Buffer[] = [];
        for await (const chunk of request) {
          size += chunk.length;
          if (size > 2 * 1024 * 1024) throw new Error("Request too large");
          chunks.push(chunk);
        }
        const body = chatGPTPayload(
          JSON.parse(Buffer.concat(chunks).toString("utf8")),
          this.model,
        );
        this.ensure();
        signal.throwIfAborted();
        await this.client.withResponse(
          body,
          async (upstream) => {
            if (!upstream.ok || !upstream.body) {
              // Only the SDK's scrubbed codes/field names reach diagnostics.
              // Never log the raw response, submitted text or credentials.
              const detail = await upstream.json().catch(() => undefined);
              console.error(
                "CHATGPT_DIAGNOSTIC",
                JSON.stringify(
                  apiError(
                    detail,
                    upstream.status,
                    upstream.headers.get("x-request-id"),
                  ).toJSON(),
                ),
              );
              response.writeHead(
                upstream.status >= 400 ? upstream.status : 502,
                { "content-type": "application/json" },
              );
              response.end(
                JSON.stringify({
                  error: {
                    message:
                      upstream.status === 429
                        ? "ChatGPTの利用上限です。利用状況を確認してください。"
                        : "ChatGPT接続を確認し、必要なら再ログインしてください。",
                    type: "chatgpt_connection",
                  },
                }),
              );
              return;
            }
            response.writeHead(200, {
              "content-type": "text/event-stream",
              "cache-control": "no-store",
            });
            for await (const frame of chatGPTEvents(
              upstream.body,
              signal,
              (error) => {
                console.error(
                  "CHATGPT_DIAGNOSTIC",
                  JSON.stringify(error.toJSON()),
                );
              },
            )) {
              signal.throwIfAborted();
              this.ensure();
              if (!response.write(frame))
                await once(response, "drain", { signal });
            }
            response.end();
          },
          signal,
        );
      } catch {
        if (!response.headersSent)
          response.writeHead(502, { "content-type": "application/json" }).end(
            JSON.stringify({
              error: {
                message:
                  "ChatGPTの接続処理に失敗しました。再ログインや接続を確認してください。",
              },
            }),
          );
        else response.destroy();
      } finally {
        this.busy = false;
      }
    });
    this.server = server;
    server.requestTimeout = 120_000;
    server.headersTimeout = 10_000;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("ChatGPT bridge unavailable");
    this.endpoint = `http://127.0.0.1:${address.port}/v1`;
    return this;
  }
  close() {
    this.controller.abort();
    this.server?.close();
    this.server?.closeAllConnections();
  }
}
