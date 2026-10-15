// Deferred until all Bridge implementation stages are complete.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PluginBridge } from "../dist/plugin-bridge.mjs";
import { bridgeOutputSchema, manifestSchema } from "../dist/plugin-sdk.mjs";

function fixture(overrides = {}) {
  const node = randomUUID(),
    project = randomUUID();
  const grant = {
    id: randomUUID(),
    project_id: project,
    node_ids: [node],
    domains: ["structure"],
    records: {},
    disclosure: {},
  };
  const manifest = manifestSchema.parse({
    plugin_id: "fixture.bridge",
    publisher: "Synthetic fixture",
    version: "1.0.0",
    api_version: "1.1.0",
    runtime: "wasm",
    entry: "plugin.wasm",
    capabilities: ["bridge.read", "bridge.view", "bridge.state"],
    bridge: { domains: ["structure"] },
    commands: [{ id: "refresh", title: "再取得" }],
  });
  const calls = [];
  const runner = {
    grant,
    manifest,
    settings: {},
    ensure() {},
    async native(method, args) {
      calls.push({ method, args });
      if (method === "bridge.scope")
        return {
          node_ids: [node],
          missing_node_ids: [],
          domains: grant.domains,
          grant_id: grant.id,
          scope_fingerprint: "f".repeat(64),
        };
      return { items: [], revision: "a".repeat(64) };
    },
    async invoke() {
      return { isolated: true, value: { bridge_version: "1.1", views: [] } };
    },
    ...overrides,
  };
  return { node, grant, manifest, calls, runner, bridge: new PluginBridge() };
}
const output = (value = {}) => ({
  isolated: true,
  value: { bridge_version: "1.1", ...value },
});
const view = (node) => ({
  id: "main",
  title: "人工の表",
  type: "table",
  columns: [{ key: "title", title: "項目" }],
  rows: [
    {
      id: "row",
      values: { title: "猫" },
      node_ids: [node],
      actions: [{ id: "open", title: "原文", type: "open", node_id: node }],
    },
  ],
});

test("typed requests reject generic RPC and API 1.1 rejects legacy scope bypasses", () => {
  assert.equal(
    bridgeOutputSchema.safeParse({
      bridge_version: "1.1",
      requests: [{ id: randomUUID(), method: "document.write", args: {} }],
    }).success,
    false,
  );
  const f = fixture();
  assert.equal(
    manifestSchema.safeParse({
      ...f.manifest,
      capabilities: ["workspace.read", "bridge.view"],
    }).success,
    false,
  );
  assert.equal(
    manifestSchema.safeParse({ ...f.manifest, api_version: "1.0.0" }).success,
    false,
  );
});

test("a bounded request round receives only typed receipts and publishes native-checked actions", async () => {
  const f = fixture();
  let round = 0;
  const id = randomUUID();
  f.runner.invoke = async (input) => {
    assert.equal(input.api_version, "1.1.0");
    assert.equal(input.operation_ids.length, 32);
    if (round++ === 0)
      return output({
        requests: [
          { id, method: "bridge.read", args: { domain: "structure" } },
        ],
        continuation: "page-1",
      });
    assert.equal(input.cursor, "page-1");
    assert.equal(input.receipts[0].id, id);
    assert.equal(input.receipts[0].ok, true);
    return output({ views: [view(f.node)] });
  };
  const result = await f.bridge.run(f.runner);
  assert.equal(result.project_id, f.grant.project_id);
  assert.equal(f.calls.filter((c) => c.method === "bridge.read").length, 1);
  await assert.rejects(
    () =>
      f.bridge.action(
        {
          token: result.view_token,
          view_id: "main",
          row_id: "row",
          action_id: "forged",
        },
        f.grant,
        f.runner.native,
        f.runner.ensure,
      ),
    /PERMISSION/,
  );
  assert.deepEqual(
    await f.bridge.action(
      {
        token: result.view_token,
        view_id: "main",
        row_id: "row",
        action_id: "open",
      },
      f.grant,
      f.runner.native,
      f.runner.ensure,
    ),
    { open_node_id: f.node },
  );
  assert.deepEqual(f.calls.at(-1), {
    method: "bridge.action.check",
    args: { node_ids: [f.node], scope_fingerprint: "f".repeat(64) },
  });
  await assert.rejects(
    () =>
      f.bridge.action(
        {
          token: result.view_token,
          view_id: "main",
          row_id: "row",
          action_id: "open",
        },
        { ...f.grant },
        f.runner.native,
        f.runner.ensure,
      ),
    /STALE/,
  );
});

test("permission changes after WASM returns prevent all effects", async () => {
  const f = fixture();
  let current = true;
  f.runner.ensure = () => {
    if (!current) throw new Error("CANCELLED");
  };
  f.runner.invoke = async () => {
    current = false;
    return output({
      requests: [
        {
          id: randomUUID(),
          method: "bridge.state.set",
          args: {
            revision: "",
            operation_id: randomUUID(),
            data: { count: 1 },
          },
        },
      ],
    });
  };
  await assert.rejects(() => f.bridge.run(f.runner), /CANCELLED/);
  assert.equal(
    f.calls.some((c) => c.method === "bridge.state.set"),
    false,
  );
});

test("scope and view identities are checked before performing requests", async () => {
  for (const malicious of [
    (f) => ({
      ...view(f.node),
      rows: [view(f.node).rows[0], view(f.node).rows[0]],
    }),
    (f) => ({
      ...view(f.node),
      rows: [{ ...view(f.node).rows[0], node_ids: [randomUUID()] }],
    }),
    (f) => ({
      ...view(f.node),
      fields: [{ id: "__proto__", title: "input", type: "text" }],
    }),
    (f) => ({
      ...view(f.node),
      edges: [{ id: "edge", from: "row", to: "missing", label: "x" }],
    }),
  ]) {
    const f = fixture();
    f.runner.invoke = async () =>
      output({
        views: [malicious(f)],
        requests: [{ id: randomUUID(), method: "bridge.state.get", args: {} }],
      });
    await assert.rejects(() => f.bridge.run(f.runner), /SCHEMA|PERMISSION/);
    assert.equal(
      f.calls.some((c) => c.method === "bridge.state.get"),
      false,
    );
  }
});

test("repeating the same request is cached and changing its contents is rejected", async () => {
  const f = fixture();
  const id = randomUUID();
  let round = 0;
  f.runner.invoke = async () =>
    round++ < 2
      ? output({ requests: [{ id, method: "bridge.state.get", args: {} }] })
      : output();
  await f.bridge.run(f.runner);
  assert.equal(
    f.calls.filter((c) => c.method === "bridge.state.get").length,
    1,
  );
  round = 0;
  f.runner.invoke = async () =>
    round++ === 0
      ? output({ requests: [{ id, method: "bridge.state.get", args: {} }] })
      : output({
          requests: [
            { id, method: "bridge.read", args: { domain: "structure" } },
          ],
        });
  await assert.rejects(() => f.bridge.run(f.runner), /CONFLICT/);
});

test("native failures returned to WASM contain no host paths", async () => {
  const f = fixture();
  const native = f.runner.native;
  let round = 0;
  f.runner.native = async (method, args) =>
    method === "bridge.state.get"
      ? Promise.reject(new Error("SCHEMA: C:\\private\\manuscript\\state.json"))
      : native(method, args);
  f.runner.invoke = async (input) => {
    if (!round++)
      return output({
        requests: [{ id: randomUUID(), method: "bridge.state.get", args: {} }],
      });
    assert.equal(input.receipts[0].error.code, "SCHEMA");
    assert.equal(JSON.stringify(input.receipts).includes("private"), false);
    return output();
  };
  await f.bridge.run(f.runner);
});

test("typed form commands accept declared values and reject extra or invalid fields", async () => {
  const f = fixture();
  f.runner.invoke = async () =>
    output({
      views: [
        {
          id: "form",
          title: "人工設定",
          type: "form",
          fields: [
            { id: "count", title: "件数", type: "number", required: true },
          ],
          actions: [
            { id: "go", title: "更新", type: "run", command_id: "refresh" },
          ],
        },
      ],
    });
  const result = await f.bridge.run(f.runner);
  const p = { token: result.view_token, view_id: "form", action_id: "go" };
  await assert.rejects(
    () =>
      f.bridge.action(
        { ...p, fields: { count: "3" } },
        f.grant,
        f.runner.native,
        f.runner.ensure,
      ),
    /SCHEMA/,
  );
  await assert.rejects(
    () =>
      f.bridge.action(
        { ...p, fields: { count: 3, other: "x" } },
        f.grant,
        f.runner.native,
        f.runner.ensure,
      ),
    /SCHEMA/,
  );
  assert.deepEqual(
    await f.bridge.action(
      { ...p, fields: { count: 3 } },
      f.grant,
      f.runner.native,
      f.runner.ensure,
    ),
    { invocation: { command_id: "refresh", fields: { count: 3 } } },
  );
});

test("disclosure changes during WASM cannot carry previous content into a narrower state", async () => {
  const f = fixture();
  let current = "f".repeat(64),
    committed = 0;
  const native = f.runner.native;
  f.runner.native = async (method, args) => {
    if (args.scope_fingerprint && args.scope_fingerprint !== current)
      throw new Error("STALE_SCOPE");
    if (method === "bridge.state.set") committed++;
    const result = await native(method, args);
    return method === "bridge.scope"
      ? { ...result, scope_fingerprint: current }
      : result;
  };
  f.runner.invoke = async () => {
    current = "e".repeat(64);
    return output({
      requests: [
        {
          id: randomUUID(),
          method: "bridge.state.set",
          args: {
            revision: "",
            operation_id: randomUUID(),
            data: { old: "人工の広い範囲" },
          },
        },
      ],
    });
  };
  await assert.rejects(() => f.bridge.run(f.runner), /STALE_SCOPE/);
  assert.equal(committed, 0);
});

test("response budget prevents a state write when previous reads fill the next input", async () => {
  const f = fixture();
  let round = 0;
  const native = f.runner.native;
  f.runner.native = async (method, args) =>
    method === "bridge.read"
      ? { payload: "a".repeat(220000) }
      : native(method, args);
  f.runner.invoke = async (input) => {
    if (round++ === 0)
      return output({
        requests: [
          ...Array.from({ length: 3 }, () => ({
            id: randomUUID(),
            method: "bridge.read",
            args: { domain: "structure" },
          })),
          {
            id: randomUUID(),
            method: "bridge.state.set",
            args: {
              revision: "",
              operation_id: randomUUID(),
              data: { changed: true },
            },
          },
        ],
      });
    assert.deepEqual(
      input.receipts.map((r) => r.ok),
      [true, true, true, false],
    );
    assert.equal(input.receipts[3].error.code, "LIMIT");
    return output();
  };
  await f.bridge.run(f.runner);
  assert.equal(
    f.calls.some((c) => c.method === "bridge.state.set"),
    false,
  );
});

test("continuation waits for explicit action, carries its cursor and is invalidated on revoke", async () => {
  const f = fixture();
  let invoked = 0;
  f.runner.invoke = async (input) => {
    invoked++;
    if (invoked === 2) assert.equal(input.cursor, "remaining");
    return output({ continuation: "remaining" });
  };
  const first = await f.bridge.run(f.runner);
  assert.equal(invoked, 1);
  assert.equal(first.can_continue, true);
  const second = await f.bridge.run(f.runner, undefined, first.view_token);
  assert.equal(invoked, 2);
  f.bridge.clear(f.manifest.plugin_id);
  await assert.rejects(
    () => f.bridge.run(f.runner, undefined, second.view_token),
    /STALE/,
  );
});
