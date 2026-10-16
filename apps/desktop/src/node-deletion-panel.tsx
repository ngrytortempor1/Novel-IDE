import React, { useEffect, useRef, useState } from "react";
import { DiffEditor } from "./editor-adapter";
import { describeError } from "./errors";
import { GuideButton } from "./guide-button";

type Item = { id: string; title: string; kind: string; path?: string };
type Props = {
  projectId: string;
  node: Item;
  nodes: Item[];
  prepare: () => Promise<void>;
  apply: (params: any) => Promise<void>;
  open: (id: string) => void;
};
const kinds: Record<string, string> = {
  link: "本文リンク",
  events: "出来事",
  relationships: "人物関係",
  foreshadows: "伏線",
  sources: "資料の参照",
  summaries: "要約",
  cards: "構成の付箋",
  scene_cards: "場面カード",
  knowledge: "知識と開示",
  annotation: "注釈",
};
const fields: Record<string, string> = {
  node_id: "出典・対象",
  from: "関係の元",
  to: "関係の先",
  setup_id: "伏線を仕込む場面",
  payoff_id: "伏線を回収する場面",
  character_id: "人物",
  pov_id: "視点人物",
  place_id: "場所",
  world_id: "世界設定",
};
export function NodeDeletionPanel(p: Props) {
  const [preview, setPreview] = useState<any>(),
    [dependencies, setDependencies] = useState<any>();
  const [choices, setChoices] = useState<Record<string, string>>({}),
    [approvedChoices, setApprovedChoices] = useState<Record<string, string>>(
      {},
    );
  const [changed, setChanged] = useState(false),
    [checked, setChecked] = useState(false);
  const [query, setQuery] = useState(""),
    [targetPage, setTargetPage] = useState(0);
  const [diff, setDiff] = useState<any>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const busyRef = useRef(false),
    alive = useRef(true),
    operation = useRef("");
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const call = (method: string, args: any = {}) =>
    window.novel.call(method, {
      project_id: p.projectId,
      node_id: p.node.id,
      ...args,
    });
  async function work(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e: any) {
      if (alive.current)
        setError(describeError(e).message.replace(/^[A-Z][A-Z_]+:\s*/, ""));
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function inspect(fresh: boolean) {
    setChecked(false);
    setDiff(undefined);
    await p.prepare();
    if (!alive.current) return;
    const replacements = fresh ? {} : choices;
    const result = await call("node.delete.preview", {
      replacements,
      ...(!fresh && preview ? { scan_revision: preview.revision } : {}),
    });
    if (!alive.current) return;
    setPreview(result);
    setDependencies(result);
    setChoices(replacements);
    setApprovedChoices(replacements);
    setChanged(false);
    setTargetPage(0);
    operation.current = crypto.randomUUID();
  }
  async function readDiff(nodeId: string, offset = 0) {
    const result = await call("node.delete.document_preview", {
      replacements: approvedChoices,
      scan_revision: preview.revision,
      preview_node_id: nodeId,
      offset,
      limit: 4000,
    });
    if (alive.current) setDiff(result);
  }
  const removed = new Set<string>(
    preview?.removed.map((n: Item) => n.id) || [],
  );
  const ready = preview?.ready && !changed;
  return (
    <section aria-label="削除する場面の依存確認" aria-busy={busy}>
      <GuideButton guide="01-09" label="削除と依存確認の使い方" />
      {busy && <p role="status">原稿と依存情報の状態を確認・反映しています…</p>}
      <p>
        「{p.node.title}
        」と配下の項目を構成から削除します。原稿ファイルと変更前の依存情報は復旧用に保持します。
      </p>
      <button disabled={busy} onClick={() => work(() => inspect(true))}>
        保存して依存を確認
      </button>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            削除する項目は{preview.removed.length}件、参照するリンク・記録は
            {preview.total_dependencies}件です。
          </p>
          {!!preview.targets.length && (
            <>
              <h4>役割を引き継ぐ項目</h4>
              <p>
                同じ種類の項目から選びます。注釈・知識・要約は、移動先の原文で再確認が必要です。
              </p>
              <label>
                代替先の名前で絞り込む
                <input
                  value={query}
                  disabled={busy}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              {preview.targets
                .slice(targetPage * 20, targetPage * 20 + 20)
                .map((target: Item) => {
                  const candidates = p.nodes
                    .filter(
                      (n) =>
                        !removed.has(n.id) &&
                        n.kind === target.kind &&
                        n.title
                          .toLocaleLowerCase()
                          .includes(query.toLocaleLowerCase()),
                    )
                    .slice(0, 50);
                  const selected = p.nodes.find(
                    (n) => n.id === choices[target.id],
                  );
                  if (selected && !candidates.some((n) => n.id === selected.id))
                    candidates.unshift(selected);
                  return (
                    <label key={target.id}>
                      {target.title}の代替先
                      <select
                        disabled={busy}
                        value={choices[target.id] || ""}
                        onChange={(e) => {
                          const next = { ...choices };
                          if (e.target.value) next[target.id] = e.target.value;
                          else delete next[target.id];
                          setChoices(next);
                          setChanged(true);
                          setChecked(false);
                          setDiff(undefined);
                        }}
                      >
                        <option value="">選んでください</option>
                        {candidates.map((n) => (
                          <option value={n.id} key={n.id}>
                            {n.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              {preview.targets.length > 20 && (
                <div>
                  <button
                    disabled={targetPage === 0 || busy}
                    onClick={() => setTargetPage(targetPage - 1)}
                  >
                    前の役割
                  </button>
                  <span>
                    {targetPage * 20 + 1}〜
                    {Math.min(preview.targets.length, targetPage * 20 + 20)} /{" "}
                    {preview.targets.length}件
                  </span>
                  <button
                    disabled={
                      (targetPage + 1) * 20 >= preview.targets.length || busy
                    }
                    onClick={() => setTargetPage(targetPage + 1)}
                  >
                    次の役割
                  </button>
                </div>
              )}
              <button
                disabled={busy}
                onClick={() => work(() => inspect(false))}
              >
                代替先を反映して変更を確認
              </button>
            </>
          )}
          <h4>依存しているリンクと記録</h4>
          <ul>
            {dependencies?.dependencies.map((d: any, index: number) => (
              <li key={`${dependencies.offset}:${index}`}>
                {kinds[d.kind] || d.kind} ·{" "}
                {d.title || p.nodes.find((n) => n.id === d.target_id)?.title}
                <p>
                  {fields[d.field] || "リンク先"}：
                  {p.nodes.find((n) => n.id === d.target_id)?.title} →{" "}
                  {p.nodes.find((n) => n.id === choices[d.target_id])?.title ||
                    "代替先は未指定"}
                </p>
                {d.quote && <blockquote>{d.quote}</blockquote>}
                {d.source_id && !removed.has(d.source_id) && (
                  <button disabled={busy} onClick={() => p.open(d.source_id)}>
                    原文を開く
                  </button>
                )}
              </li>
            ))}
          </ul>
          {preview.total_dependencies > 50 && (
            <div>
              <button
                disabled={busy || dependencies.offset === 0}
                onClick={() =>
                  work(async () => {
                    const value = await call("node.delete.preview", {
                      replacements: approvedChoices,
                      scan_revision: preview.revision,
                      offset: Math.max(0, dependencies.offset - 50),
                    });
                    if (alive.current) setDependencies(value);
                  })
                }
              >
                前の依存
              </button>
              <button
                disabled={busy || dependencies.next_offset === null}
                onClick={() =>
                  work(async () => {
                    const value = await call("node.delete.preview", {
                      replacements: approvedChoices,
                      scan_revision: preview.revision,
                      offset: dependencies.next_offset,
                    });
                    if (alive.current) setDependencies(value);
                  })
                }
              >
                次の依存
              </button>
            </div>
          )}
          {ready && (
            <>
              <h4>本文リンクの変更</h4>
              {preview.changed_documents.length === 0 && (
                <p>本文リンクの変更はありません。</p>
              )}
              {preview.changed_documents.slice(0, 50).map((d: any) => {
                const node = p.nodes.find((n) => n.path === d.path);
                return (
                  node && (
                    <button
                      disabled={busy}
                      key={d.path}
                      onClick={() => work(() => readDiff(node.id))}
                    >
                      {node.title}の変更を見る
                    </button>
                  )
                );
              })}
              {preview.changed_documents.length > 50 && (
                <select
                  aria-label="その他の変更文書"
                  value=""
                  onChange={(e) => {
                    if (e.target.value)
                      void work(() => readDiff(e.target.value));
                  }}
                >
                  <option value="">変更文書を選択</option>
                  {preview.changed_documents
                    .slice(50)
                    .map((d: any) => p.nodes.find((n) => n.path === d.path))
                    .filter(Boolean)
                    .map((n: Item) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                </select>
              )}
              {diff && (
                <>
                  <h5>{diff.title}</h5>
                  <DiffEditor
                    original={diff.before}
                    modified={diff.after}
                    language="markdown"
                    height="220px"
                    options={{ readOnly: true, renderSideBySide: true }}
                  />
                  <p>{diff.offset + 1}文字目から表示</p>
                  <button
                    disabled={busy || diff.offset === 0}
                    onClick={() =>
                      work(() =>
                        readDiff(diff.node_id, Math.max(0, diff.offset - 4000)),
                      )
                    }
                  >
                    前の部分
                  </button>
                  <button
                    disabled={busy || diff.offset + 4000 >= diff.total}
                    onClick={() =>
                      work(() => readDiff(diff.node_id, diff.offset + 4000))
                    }
                  >
                    続き
                  </button>
                </>
              )}
              <p>
                関係先の変更は復旧記録へ残ります。注釈の引用位置と知識・要約の正しさは再確認する作業へ追加します。
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                削除範囲と代替先・変更内容を確認しました
              </label>
              <button
                className="danger"
                disabled={busy || !checked}
                onClick={() =>
                  work(() =>
                    p.apply({
                      project_id: p.projectId,
                      node_id: p.node.id,
                      replacements: approvedChoices,
                      plan_revision: preview.plan_revision,
                      operation_id: operation.current,
                    }),
                  )
                }
              >
                確認した内容で削除する
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
