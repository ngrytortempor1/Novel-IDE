import { randomUUID } from "node:crypto";
import {
  bridgeOutputSchema,
  type BridgeGrant,
  type BridgeView,
  type WasmPluginManifest,
  type BridgeReceipt,
} from "../../../packages/plugin-sdk/src/index";

type Receipt = BridgeReceipt;
type Invocation = { command_id?: string; fields?: Record<string, unknown> };
type Session = {
  token: string;
  owner: BridgeGrant;
  manifest: WasmPluginManifest;
  scopeFingerprint: string;
  views: BridgeView[];
  cursor?: string;
  receipts: Receipt[];
  requests: Map<string, { signature: string; receipt: Receipt }>;
};
type Runner = {
  manifest: WasmPluginManifest;
  grant: BridgeGrant;
  settings: Record<string, unknown>;
  ensure: () => void;
  native: (method: string, args: Record<string, unknown>) => Promise<any>;
  invoke: (input: unknown) => Promise<{ value: unknown; isolated: boolean }>;
};
export type BridgeResult = {
  bridge_version: "1.1";
  project_id: string;
  view_token: string;
  views: BridgeView[];
  message?: string;
  can_continue: boolean;
};
const unsafeKey = (key: string) =>
  ["__proto__", "prototype", "constructor"].includes(key);
function unique(ids: string[], title: string) {
  if (new Set(ids).size !== ids.length || ids.some(unsafeKey))
    throw new Error(`SCHEMA: ${title}の識別名が重複しているか使えません`);
}
function validateViews(
  views: BridgeView[],
  scope: Set<string>,
  manifest: WasmPluginManifest,
) {
  if (views.length && !manifest.capabilities.includes("bridge.view"))
    throw new Error("PERMISSION: 表示する権限がありません");
  unique(
    views.map((v) => v.id),
    "表示",
  );
  for (const view of views) {
    unique(
      view.columns.map((c) => c.key),
      "列",
    );
    unique(
      view.rows.map((r) => r.id),
      "行",
    );
    unique(
      view.fields.map((f) => f.id),
      "入力欄",
    );
    unique(
      view.edges.map((e) => e.id),
      "関係",
    );
    const rows = new Set(view.rows.map((r) => r.id));
    if (view.edges.some((e) => !rows.has(e.from) || !rows.has(e.to)))
      throw new Error("SCHEMA: 関係の両端に対応する行がありません");
    for (const actions of [view.actions, ...view.rows.map((r) => r.actions)]) {
      unique(
        actions.map((a) => a.id),
        "操作",
      );
      for (const action of actions) {
        const ids =
          action.type === "open"
            ? [action.node_id]
            : action.type === "continuous"
              ? action.node_ids
              : [];
        if (ids.some((id) => !scope.has(id)))
          throw new Error("PERMISSION: 表示操作が許可範囲外です");
        if (
          action.type === "run" &&
          !manifest.commands?.some((c) => c.id === action.command_id)
        )
          throw new Error("PERMISSION: 宣言されていない操作です");
      }
    }
    if (view.rows.some((r) => r.node_ids.some((id) => !scope.has(id))))
      throw new Error("PERMISSION: 行の原文が許可範囲外です");
    for (const field of view.fields) {
      if (field.type === "choice" && !field.choices.length)
        throw new Error("SCHEMA: 選択欄には候補が必要です");
      if (new Set(field.choices).size !== field.choices.length)
        throw new Error("SCHEMA: 選択欄の候補が重複しています");
      if (field.value !== undefined) validateField(field, field.value);
    }
  }
}
function validateField(field: BridgeView["fields"][number], value: unknown) {
  if (value === undefined || value === null || value === "") {
    if (field.required)
      throw new Error(`SCHEMA: ${field.title}を入力してください`);
    return value;
  }
  const valid =
    field.type === "number"
      ? typeof value === "number" && Number.isFinite(value)
      : field.type === "checkbox"
        ? typeof value === "boolean"
        : typeof value === "string" &&
          value.length <= 8000 &&
          (field.type !== "choice" || field.choices.includes(value));
  if (!valid) throw new Error(`SCHEMA: ${field.title}の入力を確認してください`);
  return value;
}
function publicError(error: unknown) {
  const match = String(error).match(
    /\b(PERMISSION|STALE_SCOPE|STALE|CONFLICT|LIMIT|NOT_FOUND|SCHEMA|HASH|EVIDENCE|APPROVAL|RECOVERY_REQUIRED)\b/,
  );
  return {
    code: match?.[1] || "FAILED",
    message:
      "本体がこの操作を受け付けませんでした。許可範囲と情報の版を確認してください。",
  };
}

/** No RPC names from an extension are forwarded outside the typed request schema. */
export class PluginBridge {
  private sessions = new Map<string, Session>();
  clear(pluginId?: string) {
    for (const [key, session] of this.sessions)
      if (!pluginId || session.manifest.plugin_id === pluginId)
        this.sessions.delete(key);
  }
  private session(token: string, owner: BridgeGrant) {
    const session = this.sessions.get(token);
    if (!session || session.owner !== owner)
      throw new Error("STALE: 表示を実行し直してください");
    return session;
  }
  async action(
    p: {
      token: string;
      view_id: string;
      row_id?: string;
      action_id: string;
      fields?: Record<string, unknown>;
    },
    owner: BridgeGrant,
    native: Runner["native"],
    ensure: () => void,
  ) {
    ensure();
    const session = this.session(p.token, owner);
    const currentScope = await native("bridge.scope", {
      scope_fingerprint: session.scopeFingerprint,
    });
    ensure();
    if (currentScope.scope_fingerprint !== session.scopeFingerprint)
      throw new Error("STALE_SCOPE: 表示を実行し直してください");
    const view = session.views.find((v) => v.id === p.view_id);
    const row =
      p.row_id === undefined
        ? undefined
        : view?.rows.find((r) => r.id === p.row_id);
    if (!view || (p.row_id !== undefined && !row))
      throw new Error("STALE: 表示された項目がありません");
    const action = (row ? row.actions : view.actions).find(
      (a) => a.id === p.action_id,
    );
    if (!action) throw new Error("PERMISSION: 表示されていない操作です");
    if (action.type === "run") {
      const fields = p.fields || {};
      if (
        Object.keys(fields).some(
          (key) => unsafeKey(key) || !view.fields.some((f) => f.id === key),
        )
      )
        throw new Error("SCHEMA: 未定義の入力欄です");
      const values = Object.fromEntries(
        view.fields.map((f) => [
          f.id,
          validateField(f, fields[f.id] ?? f.value),
        ]),
      );
      return {
        invocation: {
          command_id: action.command_id,
          fields: values,
        } as Invocation,
      };
    }
    const ids = action.type === "open" ? [action.node_id] : action.node_ids;
    await native("bridge.action.check", {
      node_ids: ids,
      scope_fingerprint: session.scopeFingerprint,
    });
    ensure();
    return action.type === "open"
      ? { open_node_id: action.node_id }
      : { continuous_node_ids: ids };
  }
  async run(
    r: Runner,
    invocation?: Invocation,
    continueToken?: string,
  ): Promise<BridgeResult> {
    r.ensure();
    const prior = continueToken
      ? this.session(continueToken, r.grant)
      : undefined;
    if (continueToken && !prior?.cursor)
      throw new Error("STALE: 続きを実行できません");
    let cursor = prior?.cursor;
    let receipts = prior?.receipts || [];
    // Each explicit continuation gets a fresh bounded batch. Native operation IDs
    // and revisions still enforce durable replay protection across process restarts.
    const requests = new Map(prior?.requests);
    let requestCount = 0;
    let cacheBytes = [...requests.values()].reduce(
      (sum, saved) => sum + Buffer.byteLength(JSON.stringify(saved)),
      0,
    );
    const runId = randomUUID();
    let output: ReturnType<typeof bridgeOutputSchema.parse> | undefined;
    let scope: any;
    let scopeFingerprint = prior?.scopeFingerprint;
    for (let round = 0; round < 8; round++) {
      r.ensure();
      scope = await r.native(
        "bridge.scope",
        scopeFingerprint ? { scope_fingerprint: scopeFingerprint } : {},
      );
      r.ensure();
      if (
        typeof scope.scope_fingerprint !== "string" ||
        !/^[a-f0-9]{64}$/.test(scope.scope_fingerprint)
      )
        throw new Error("SCHEMA: 共有範囲の照合値がありません");
      if (scopeFingerprint && scope.scope_fingerprint !== scopeFingerprint)
        throw new Error("STALE_SCOPE: 実行中に共有範囲が変わりました");
      scopeFingerprint = scope.scope_fingerprint;
      const input = {
        api_version: "1.1.0",
        bridge_version: "1.1",
        run_id: runId,
        round,
        operation_ids: Array.from({ length: 32 }, () => randomUUID()),
        settings: r.settings,
        scope,
        invocation: invocation || null,
        cursor: cursor ?? null,
        receipts,
        budget: {
          rounds_remaining: 8 - round,
          requests_remaining: 32 - requestCount,
          receipt_bytes: 720000,
        },
      };
      // Reserve for every approved ID, including IDs that may become visible after
      // an order change. A completed state write must always fit in its receipt.
      const receiptLimit = Math.min(
        720000,
        950000 -
          Buffer.byteLength(
            JSON.stringify({
              ...input,
              receipts: [],
              scope: {
                ...scope,
                node_ids: r.grant.node_ids,
                missing_node_ids: [],
              },
            }),
          ),
      );
      if (receiptLimit < 12000)
        throw new Error("LIMIT: 許可範囲か拡張設定を小さくしてください");
      input.budget.receipt_bytes = receiptLimit;
      if (JSON.stringify(input).length > 1_000_000)
        throw new Error("LIMIT: 拡張への入力が多すぎます");
      const raw = await r.invoke(input);
      r.ensure();
      output = bridgeOutputSchema.parse(raw.value);
      cursor = output.continuation;
      validateViews(output.views, new Set<string>(scope.node_ids), r.manifest);
      if (!output.requests.length) break;
      if (round === 7 || requestCount + output.requests.length > 32)
        throw new Error(
          "LIMIT: この実行の操作上限です。拡張は続行位置を返してください",
        );
      requestCount += output.requests.length;
      const next: Receipt[] = [];
      let receiptBytes = 2;
      for (const request of output.requests) {
        r.ensure();
        const signature = JSON.stringify(request);
        const saved = requests.get(request.id);
        let receipt: Receipt;
        if (saved) {
          if (saved.signature !== signature)
            throw new Error("CONFLICT: 同じ操作識別子が別の内容で使われました");
          receipt =
            receiptBytes +
              Buffer.byteLength(JSON.stringify(saved.receipt)) +
              1000 <=
            receiptLimit
              ? saved.receipt
              : {
                  id: request.id,
                  ok: false,
                  error: {
                    code: "LIMIT",
                    message: "再送する取得を小分けにしてください",
                  },
                };
        } else if (
          receiptBytes + 231000 > receiptLimit ||
          requests.size >= 64 ||
          cacheBytes > 1740000
        ) {
          receipt = {
            id: request.id,
            ok: false,
            error: {
              code: "LIMIT",
              message: "次の実行へ分けて取得してください",
            },
          };
        } else {
          try {
            const data = await r.native(request.method, {
              ...request.args,
              scope_fingerprint: scopeFingerprint,
            });
            receipt = { id: request.id, ok: true, data };
          } catch (error) {
            r.ensure();
            receipt = { id: request.id, ok: false, error: publicError(error) };
          }
          r.ensure();
          if (Buffer.byteLength(JSON.stringify(receipt)) > 230000)
            throw new Error("LIMIT: 本体からの応答が上限を超えました");
          requests.set(request.id, { signature, receipt });
          cacheBytes += Buffer.byteLength(
            JSON.stringify({ signature, receipt }),
          );
        }
        receiptBytes += Buffer.byteLength(JSON.stringify(receipt)) + 1;
        if (receiptBytes > receiptLimit)
          throw new Error("LIMIT: 拡張への応答が多すぎます");
        next.push(receipt);
      }
      receipts = next;
    }
    if (!output) throw new Error("PLUGIN: 表示を作成できませんでした");
    // Recheck disclosure/order after the last WASM execution, before retaining actions.
    scope = await r.native("bridge.scope", {
      scope_fingerprint: scopeFingerprint,
    });
    r.ensure();
    if (scope.scope_fingerprint !== scopeFingerprint)
      throw new Error("STALE_SCOPE: 表示を実行し直してください");
    validateViews(output.views, new Set<string>(scope.node_ids), r.manifest);
    // Keep a bounded response cache, without silently forgetting IDs inside a batch.
    if (requests.size > 64)
      throw new Error("LIMIT: 一連の操作を分割してください");
    this.clear(r.manifest.plugin_id);
    const token = randomUUID();
    this.sessions.set(token, {
      token,
      owner: r.grant,
      manifest: r.manifest,
      scopeFingerprint: scopeFingerprint!,
      views: output.views,
      cursor,
      receipts,
      requests,
    });
    while (this.sessions.size > 32)
      this.sessions.delete(this.sessions.keys().next().value!);
    return {
      bridge_version: "1.1",
      project_id: r.grant.project_id,
      view_token: token,
      views: output.views,
      message: output.message,
      can_continue: !!cursor,
    };
  }
}
