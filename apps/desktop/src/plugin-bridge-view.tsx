import React, { useRef, useState } from "react";
import type { BridgeView } from "../../../packages/plugin-sdk/src/index";
import type { BridgeResult } from "./plugin-bridge";
import { describeError } from "./errors";

type Action = BridgeView["actions"][number];
export function PluginBridgeView(p: {
  pluginId: string;
  result: BridgeResult;
  action: (params: {
    plugin_id: string;
    token: string;
    view_id: string;
    row_id?: string;
    action_id: string;
    fields?: Record<string, unknown>;
  }) => Promise<void>;
  continue: (token: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const locked = useRef(false);
  const [pages, setPages] = useState<Record<string, number>>({});
  const [forms, setForms] = useState<Record<string, Record<string, unknown>>>(
    {},
  );
  const work = async (action: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const actions = (view: BridgeView, items: Action[], rowId?: string) => (
    <div className="plugin-bridge-actions">
      {items.map((action) => (
        <button
          key={action.id}
          disabled={busy}
          onClick={() =>
            void work(() =>
              p.action({
                plugin_id: p.pluginId,
                token: p.result.view_token,
                view_id: view.id,
                ...(rowId === undefined ? {} : { row_id: rowId }),
                action_id: action.id,
                fields: Object.fromEntries(
                  view.fields.map((f) => [
                    f.id,
                    forms[view.id]?.[f.id] ??
                      f.value ??
                      (f.type === "checkbox" ? false : ""),
                  ]),
                ),
              }),
            )
          }
        >
          {action.title}
        </button>
      ))}
    </div>
  );
  const text = (value: unknown) =>
    value === null || value === undefined
      ? ""
      : typeof value === "boolean"
        ? value
          ? "はい"
          : "いいえ"
        : String(value);
  return (
    <div className="plugin-bridge-result" aria-busy={busy}>
      {p.result.message && (
        <p style={{ whiteSpace: "pre-wrap" }}>{p.result.message}</p>
      )}
      {p.result.views.map((view) => {
        const page = pages[view.id] || 0;
        const rows = view.rows.slice(page * 25, page * 25 + 25);
        const columns = view.columns.length
          ? view.columns
          : [...new Set(rows.flatMap((r) => Object.keys(r.values)))]
              .slice(0, 20)
              .map((key) => ({ key, title: key }));
        const byId = new Map(
          rows.map((r, index) => [
            r.id,
            {
              row: r,
              x: 120 + (index % 3) * 210,
              y: 60 + Math.floor(index / 3) * 90,
            },
          ]),
        );
        return (
          <section key={view.id} className="plugin-view">
            <h3>{view.title}</h3>
            {view.type === "table" && (
              <div style={{ overflowX: "auto" }}>
                <table>
                  <caption className="muted">
                    {view.title}（{view.rows.length}件）
                  </caption>
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th key={column.key} scope="col">
                          {column.title}
                        </th>
                      ))}
                      <th scope="col">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        {columns.map((column) => (
                          <td
                            key={column.key}
                            style={{ whiteSpace: "pre-wrap" }}
                          >
                            {text(row.values[column.key])}
                          </td>
                        ))}
                        <td>{actions(view, row.actions, row.id)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {view.type === "graph" && (
              <>
                <p className="muted">
                  このページにある項目同士の関係を表示しています。各項目の内容と操作は図の下にあります。
                </p>
                <svg
                  role="img"
                  aria-label={`${view.title}の関係図`}
                  viewBox={`0 0 680 ${Math.max(140, Math.ceil(rows.length / 3) * 90 + 30)}`}
                  style={{ width: "100%", minHeight: 140 }}
                >
                  {view.edges
                    .filter((edge) => byId.has(edge.from) && byId.has(edge.to))
                    .map((edge) => {
                      const from = byId.get(edge.from)!,
                        to = byId.get(edge.to)!;
                      return (
                        <g key={edge.id}>
                          <line
                            x1={from.x}
                            y1={from.y}
                            x2={to.x}
                            y2={to.y}
                            stroke="currentColor"
                            opacity="0.5"
                          />
                          <text
                            x={(from.x + to.x) / 2}
                            y={(from.y + to.y) / 2 - 8}
                            fill="currentColor"
                            fontSize="10"
                          >
                            <title>{edge.label}</title>
                            {edge.label.slice(0, 16)}
                          </text>
                        </g>
                      );
                    })}
                  {[...byId.entries()].map(([id, point]) => (
                    <g key={id}>
                      <rect
                        x={point.x - 85}
                        y={point.y - 22}
                        width="170"
                        height="44"
                        rx="6"
                        fill="var(--panel, #252833)"
                        stroke="currentColor"
                      />
                      <text
                        x={point.x}
                        y={point.y + 4}
                        textAnchor="middle"
                        fill="currentColor"
                        fontSize="12"
                      >
                        <title>
                          {text(Object.values(point.row.values)[0]) || id}
                        </title>
                        {(text(Object.values(point.row.values)[0]) || id).slice(
                          0,
                          16,
                        )}
                      </text>
                    </g>
                  ))}
                </svg>
                <ul>
                  {view.edges
                    .filter((e) => byId.has(e.from) && byId.has(e.to))
                    .map((e) => (
                      <li key={e.id}>
                        {text(Object.values(byId.get(e.from)!.row.values)[0]) ||
                          e.from}{" "}
                        →{" "}
                        {text(Object.values(byId.get(e.to)!.row.values)[0]) ||
                          e.to}
                        ：{e.label}
                      </li>
                    ))}
                </ul>
              </>
            )}
            {(view.type === "cards" || view.type === "graph") &&
              rows.map((row) => (
                <article className="plugin-card" key={row.id}>
                  <dl>
                    {columns.map((column) => (
                      <React.Fragment key={column.key}>
                        <dt>{column.title}</dt>
                        <dd
                          style={{
                            whiteSpace: "pre-wrap",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {text(row.values[column.key])}
                        </dd>
                      </React.Fragment>
                    ))}
                  </dl>
                  {actions(view, row.actions, row.id)}
                </article>
              ))}
            {view.type === "form" &&
              view.fields.map((field) => {
                const value =
                  forms[view.id]?.[field.id] ??
                  field.value ??
                  (field.type === "checkbox" ? false : "");
                const change = (next: unknown) =>
                  setForms((prev) => ({
                    ...prev,
                    [view.id]: { ...prev[view.id], [field.id]: next },
                  }));
                return (
                  <label key={field.id}>
                    {field.title}
                    {field.required ? "（必須）" : ""}
                    {field.type === "choice" ? (
                      <select
                        disabled={busy}
                        required={field.required}
                        value={String(value)}
                        onChange={(e) => change(e.target.value)}
                      >
                        <option value="">選択してください</option>
                        {field.choices.map((choice) => (
                          <option key={choice} value={choice}>
                            {choice}
                          </option>
                        ))}
                      </select>
                    ) : field.type === "checkbox" ? (
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={value === true}
                        onChange={(e) => change(e.target.checked)}
                      />
                    ) : (
                      <input
                        disabled={busy}
                        required={field.required}
                        maxLength={8000}
                        type={field.type === "number" ? "number" : "text"}
                        value={String(value)}
                        onChange={(e) =>
                          change(
                            field.type === "number" && e.target.value !== ""
                              ? Number(e.target.value)
                              : e.target.value,
                          )
                        }
                      />
                    )}
                  </label>
                );
              })}
            {view.rows.length > 25 && (
              <nav aria-label={`${view.title}のページ`}>
                <button
                  disabled={busy || !page}
                  onClick={() => setPages({ ...pages, [view.id]: page - 1 })}
                >
                  前へ
                </button>
                <span>
                  {page + 1} / {Math.ceil(view.rows.length / 25)}
                </span>
                <button
                  disabled={busy || (page + 1) * 25 >= view.rows.length}
                  onClick={() => setPages({ ...pages, [view.id]: page + 1 })}
                >
                  次へ
                </button>
              </nav>
            )}
            {actions(view, view.actions)}
          </section>
        );
      })}
      {p.result.can_continue && (
        <button
          disabled={busy}
          onClick={() => void work(() => p.continue(p.result.view_token))}
        >
          続きの処理を実行
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
