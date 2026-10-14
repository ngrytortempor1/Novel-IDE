import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ChatGPTBridge,
  chatGPTEvents,
  chatGPTPayload,
} from "../dist/chatgpt-bridge.mjs";
const sse = (events) =>
  new Response(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
  );
const complete = {
  type: "response.completed",
  response: { status: "completed", output: [] },
};

test("ChatGPT preview payload groups native tools and omits unsupported fields", () => {
  const body = chatGPTPayload(
    {
      model: "account-model",
      input: [
        { role: "system", content: "guidance" },
        { type: "function_call", name: "read_scene" },
      ],
      tools: [{ type: "function", name: "read_scene", parameters: {} }],
      temperature: 0.1,
      max_output_tokens: 4096,
      previous_response_id: "foreign",
      store: true,
    },
    "account-model",
  );
  assert.equal(body.store, false);
  assert.equal(body.stream, true);
  assert.equal(body.input[0].role, "developer");
  assert.equal(body.input[1].namespace, "novel");
  assert.equal(body.tools[0].type, "namespace");
  for (const key of [
    "temperature",
    "max_output_tokens",
    "previous_response_id",
  ])
    assert.equal(key in body, false);
  assert.throws(() =>
    chatGPTPayload({ model: "foreign", input: [] }, "account-model"),
  );
});

test("partial, incomplete and failed streams cannot succeed; diagnostics are scrubbed", async () => {
  for (const events of [
    [{ type: "response.output_text.delta", delta: "partial" }],
    [
      {
        type: "response.incomplete",
        response: { status: "incomplete", error: { message: "secret" } },
      },
    ],
    [{ type: "response.failed", response: { error: { message: "secret" } } }],
    [{ type: "error", message: "secret" }],
    [{ type: "response.completed", response: { status: "in_progress" } }],
  ]) {
    let text = "";
    for await (const frame of chatGPTEvents(
      sse(events).body,
      new AbortController().signal,
    ))
      text += frame;
    assert.match(text, /chatgpt_stream_failed/);
    assert.doesNotMatch(text, /secret|response.completed/);
  }
  let text = "";
  for await (const frame of chatGPTEvents(
    sse([complete]).body,
    new AbortController().signal,
  ))
    text += frame;
  assert.match(text, /response.completed/);
  assert.doesNotMatch(text, /chatgpt_stream_failed/);
});

test("bridge refuses browser requests, wrong capability/model and invalidated runs", async () => {
  let requests = 0,
    live = true;
  const client = {
    async withResponse(body, consume) {
      requests++;
      assert.equal(body.model, "account-model");
      return consume(sse([complete]));
    },
  };
  const bridge = await new ChatGPTBridge(client, "account-model", () => {
    if (!live) throw new Error("stale");
  }).start();
  try {
    const request = (
      key = bridge.key,
      body = { model: "account-model", input: [] },
      extra = {},
    ) =>
      fetch(`${bridge.endpoint}/responses`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
          ...extra,
        },
        body: JSON.stringify(body),
      });
    assert.equal((await request("wrong")).status, 403);
    assert.equal(
      (
        await request(bridge.key, undefined, {
          origin: "http://attacker.invalid",
        })
      ).status,
      403,
    );
    assert.equal(
      (await request(bridge.key, { model: "foreign", input: [] })).status,
      502,
    );
    assert.equal(requests, 0);
    assert.match(await (await request()).text(), /response.completed/);
    assert.equal(requests, 1);
    live = false;
    assert.equal((await request()).status, 502);
    assert.equal(requests, 1);
  } finally {
    bridge.close();
  }
});
