import React, { useEffect, useMemo, useRef, useState } from "react";
import { orderedScenes } from "./scene-planning";
import { GuideButton } from "./guide-button";
import type {
  WorkbenchNode as Node,
  WorkbenchDoc as Doc,
} from "./workbench-types";

const api = window.novel;
export const storyToolLabels = {
  scene: "場面インスペクター",
  views: "保存ビュー",
  matrix: "構成マトリクス",
  templates: "資料テンプレート",
  origins: "文章の由来",
  variants: "別案比較",
  transform: "場面の分割・結合",
};
export type StoryTool = keyof typeof storyToolLabels;
function conditionText(p: any, fields: any[], depth = 0): string {
  if (!p || typeof p !== "object" || depth > 8)
    return "未対応の条件（再確認が必要）";
  if (p.op === "and" || p.op === "or")
    return Array.isArray(p.args)
      ? `(${p.args.map((a: any) => conditionText(a, fields, depth + 1)).join(p.op === "and" ? " かつ " : " または ")})`
      : "未対応の条件";
  if (p.op === "not")
    return `${conditionText(p.arg, fields, depth + 1)} を除く`;
  const name = fields.find((f) => f.id === p.field)?.name || "未対応の項目";
  if (p.op === "exists") return `${name}に値がある`;
  if (p.op === "range")
    return `${name}が${p.min ?? "下限なし"}〜${p.max ?? "上限なし"}`;
  if (p.op === "in")
    return `${name}が${Array.isArray(p.values) ? p.values.join("、") : "未対応の候補"}のどれか`;
  return p.op === "eq"
    ? `${name}が「${String(p.value)}」と一致`
    : "未対応の条件（再確認が必要）";
}
export const aiActions = [
  "短くする",
  "会話の調子を見直す",
  "描写を補う",
  "別表現を考える",
  "視点の逸脱を確認する",
];
export const projectTemplates: Record<string, [string, string, string][]> = {
  blank: [],
  short: [
    ["chapter", "短編", ""],
    ["scene", "最初の場面", ""],
  ],
  long: [
    ["part", "第一部", ""],
    ["chapter", "序盤", ""],
    ["scene", "始まり", ""],
    ["part", "第二部", ""],
    ["chapter", "中盤", ""],
    ["scene", "転換", ""],
    ["part", "第三部", ""],
    ["chapter", "終盤", ""],
    ["scene", "結末", ""],
  ],
  serial: [
    ["chapter", "第1話", ""],
    ["scene", "最初の場面", ""],
    ["note", "連載の方針", "# テーマ\n\n# ゴール\n\n# 次話への引き\n"],
  ],
};
export const projectTemplateLabels: Record<string, string> = {
  blank: "白紙",
  short: "短編",
  long: "長編・三部構成",
  serial: "連載",
};
const materialTemplates: Record<string, { kind: string; content: string }> = {
  人物: {
    kind: "character",
    content: "# 欲求\n\n# 恐れ\n\n# 話し方\n\n# 他者との関係\n",
  },
  世界観: {
    kind: "world",
    content: "# 場所・時代\n\n# ルール\n\n# 日常\n\n# 物語への影響\n",
  },
  起承転結: { kind: "note", content: "# 起\n\n# 承\n\n# 転\n\n# 結\n" },
  テーマ: {
    kind: "note",
    content: "# テーマ\n\n# 主人公の変化\n\n# 結末で残したいもの\n",
  },
};

// Sidecars remain the only source of truth. Every reload belongs to this mount
// and generation, so an old project/request can never replace the current view.
function useRecords(pid: string, methods: string[], extra: object = {}) {
  const [data, setData] = useState<Record<string, any>>({});
  const [error, setError] = useState("");
  const [epoch, setEpoch] = useState(0);
  const key = methods.join(","),
    args = JSON.stringify(extra);
  useEffect(() => {
    let generation = 0,
      live = true;
    async function load() {
      const token = ++generation;
      try {
        const rows = await Promise.all(
          methods.map(async (method) => [
            method,
            await api.call(method, { project_id: pid, ...JSON.parse(args) }),
          ]),
        );
        if (live && token === generation) {
          setData(Object.fromEntries(rows));
          setError("");
        }
      } catch (e: any) {
        if (live && token === generation) setError(e.message);
      }
    }
    setData({});
    void load();
    const dispose = api.onEvent(({ event, data }: any) => {
      if (
        data.project_id === pid &&
        [
          "story.sources.changed",
          "project.changed",
          "dependencies.changed",
          "document.saved",
          "workbench.records.changed",
        ].includes(event)
      )
        void load();
    });
    return () => {
      live = false;
      generation++;
      dispose();
    };
  }, [pid, key, args, epoch]);
  return { data, error, reload: () => setEpoch((n) => n + 1) };
}
async function setState(
  pid: string,
  namespace: string,
  state: any,
  changes: object,
  sources = {},
) {
  const { _operations, ...data } = state.data;
  return api.call("bridge.state.set", {
    project_id: pid,
    namespace,
    revision: state.revision,
    data: { ...data, ...changes },
    source_revisions: sources,
    operation_id: crypto.randomUUID(),
  });
}
function useWork() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const working = useRef(false),
    live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  return {
    busy,
    error,
    run: async (fn: () => Promise<any>) => {
      if (working.current) return;
      working.current = true;
      setBusy(true);
      setError("");
      try {
        await fn();
      } catch (e: any) {
        if (live.current) setError(e.message);
      } finally {
        working.current = false;
        if (live.current) setBusy(false);
      }
    },
  };
}
type Props = {
  pid: string;
  nodes: Node[];
  current?: Doc;
  locked: boolean;
  open(id: string, point?: number, revision?: string): Promise<any>;
  editScene(id: string): Promise<void>;
  save(): Promise<boolean>;
  collection(ids: string[]): Promise<void>;
  transform(params: any): Promise<any>;
  selection(): { text: string; start: number; end: number } | null;
  cursor(): number | null;
  compare(): void;
};

export function SceneInspector(p: Props) {
  const { data, error } = useRecords(p.pid, ["research.get"]);
  const [fixed, setFixed] = useState("");
  const nid = fixed || p.current?.id,
    node = p.nodes.find((n) => n.id === nid);
  const card = data["research.get"]?.scene_cards.find(
    (c: any) => c.node_id === nid,
  );
  const w = useWork();
  return (
    <section aria-label="現在の場面情報">
      <p>
        {fixed ? "固定中：" : "追従中："}
        {node?.title || "場面を選んでください"}
      </p>
      {error && <p role="alert">{error}</p>}
      {node?.kind === "scene" && (
        <>
          <button
            aria-pressed={!!fixed}
            onClick={() => setFixed(fixed ? "" : node.id)}
          >
            {fixed ? "場面の固定を解除" : "この場面に固定"}
          </button>
          <dl>
            <dt>目的</dt>
            <dd>{card?.title || "未記入"}</dd>
            <dt>視点</dt>
            <dd>
              {p.nodes.find((n) => n.id === card?.pov_id)?.title || "未指定"}
            </dd>
          </dl>
          <details>
            <summary>葛藤・転換・結果・注意</summary>
            <dl>
              {[
                ["conflict", "葛藤"],
                ["turn", "転換"],
                ["consequence", "結果"],
                ["text", "執筆上の注意"],
              ].map(([key, label]) => (
                <React.Fragment key={key}>
                  <dt>{label}</dt>
                  <dd>{card?.[key] || "未記入"}</dd>
                </React.Fragment>
              ))}
            </dl>
          </details>
          <button
            disabled={p.locked || w.busy}
            onClick={() => void w.run(() => p.editScene(node.id))}
          >
            場面カードを編集
          </button>
        </>
      )}
      {fixed && !node && (
        <p role="status">
          固定した場面は削除されています。固定を解除してください。
          <button onClick={() => setFixed("")}>固定解除</button>
        </p>
      )}
      {w.error && <p role="alert">{w.error}</p>}
    </section>
  );
}

export function SavedViews(p: {
  pid: string;
  nodes: Node[];
  locked: boolean;
  manage(): void;
  open(id: string): Promise<any>;
  read?(ids: string[]): Promise<any>;
  matrix?(ids: string[], name: string, collectionId: string): void;
  compact?: boolean;
}) {
  const { data, error, reload } = useRecords(
    p.pid,
    ["metadata.schema.get", "bridge.state.get"],
    { namespace: "workbench.views" },
  );
  const [active, setActive] = useState(""),
    [result, setResult] = useState<{
      ids: string[];
      name: string;
      predicate: any;
    }>();
  const [queryError, setQueryError] = useState("");
  const w = useWork();
  const meta = data["metadata.schema.get"],
    state = data["bridge.state.get"];
  const collections = meta?.data.collections || [],
    pins: string[] = state?.data.pins || [];
  useEffect(() => {
    let live = true;
    setResult(undefined);
    setQueryError("");
    const view = collections.find((c: any) => c.id === active);
    if (view)
      void api
        .call("collections.query", { project_id: p.pid, collection_id: active })
        .then((q) => {
          if (live)
            setResult({
              ids: q.node_ids,
              name: view.name,
              predicate: view.predicate,
            });
        })
        .catch((e) => {
          if (live) {
            setResult(undefined);
            setQueryError(e.message);
          }
        });
    return () => {
      live = false;
    };
  }, [meta, active, p.pid]);
  const rows = p.compact
    ? collections.filter((c: any) => pins.includes(c.id))
    : collections;
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  useEffect(() => {
    let live = true,
      cursor = 0;
    setCounts({});
    async function worker() {
      while (live && cursor < rows.length) {
        const c = rows[cursor++];
        let count: number | null = null;
        try {
          count = (
            await api.call("collections.query", {
              project_id: p.pid,
              collection_id: c.id,
            })
          ).node_ids.length;
        } catch {
          /* A failed query is not an empty result. */
        }
        if (live) setCounts((prev) => ({ ...prev, [c.id]: count }));
      }
    }
    void Promise.all([worker(), worker()]);
    return () => {
      live = false;
    };
  }, [p.pid, meta, rows.map((c: any) => c.id).join(",")]);
  return (
    <section className="saved-views" aria-label="保存ビュー">
      <div className="section-label">
        保存ビュー{" "}
        <button disabled={p.locked} onClick={p.manage}>
          条件の作成・固定
        </button>
      </div>
      {(error || w.error || queryError) && (
        <p role="alert">{error || w.error || queryError}</p>
      )}
      {!meta && !error && <p role="status">保存ビューを読込中…</p>}
      {rows.map((c: any) => (
        <div key={c.id}>
          <button
            aria-pressed={active === c.id}
            onClick={() => setActive(c.id)}
          >
            {c.name}
            {counts[c.id] === undefined
              ? "（評価中）"
              : counts[c.id] === null
                ? "（要再評価）"
                : `（${counts[c.id]}件）`}
          </button>
          <small className="view-condition">
            {conditionText(c.predicate, meta.data.fields)}
          </small>
          {!p.compact && (
            <button
              aria-label={`${c.name}を固定`}
              aria-pressed={pins.includes(c.id)}
              disabled={!state || w.busy || p.locked}
              onClick={() =>
                void w.run(async () => {
                  await setState(p.pid, "workbench.views", state, {
                    pins: pins.includes(c.id)
                      ? pins.filter((id) => id !== c.id)
                      : [...pins, c.id],
                  });
                  reload();
                })
              }
            >
              {pins.includes(c.id) ? "固定解除" : "固定"}
            </button>
          )}
        </div>
      ))}
      {meta && !rows.length && (
        <small>
          {p.compact
            ? "固定したビューがありません"
            : "保存した条件がありません"}
        </small>
      )}
      {active && (
        <div className="writing-card" aria-label="保存ビューの結果">
          <button
            onClick={() => {
              setActive("");
              setResult(undefined);
            }}
          >
            条件を解除
          </button>
          {result ? (
            <>
              <p>
                {result.name}：{result.ids.length}件
              </p>
              <details>
                <summary>適用中の条件</summary>
                <p>{conditionText(result.predicate, meta.data.fields)}</p>
              </details>
              <button
                hidden={!p.read}
                disabled={!result.ids.length || w.busy || p.locked}
                onClick={() => void w.run(() => p.read!(result.ids))}
              >
                このビューを通読
              </button>
              <button
                hidden={!p.matrix}
                disabled={p.locked}
                onClick={() => p.matrix?.(result.ids, result.name, active)}
              >
                このビューを構成で見る
              </button>
              {result.ids.slice(0, 50).map((id) => (
                <button
                  className="writing-result"
                  key={id}
                  onClick={() => void w.run(() => p.open(id))}
                >
                  {p.nodes.find((n) => n.id === id)?.title || "削除済み"}
                </button>
              ))}
              {result.ids.length > 50 && (
                <small>先頭50件を表示。全件は通読・構成から開けます。</small>
              )}
              {!result.ids.length && <p>一致する文書はありません。</p>}
            </>
          ) : (
            <p role="status">
              条件を評価中です。失敗時は再読込してください。
              <button onClick={reload}>再読込</button>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function SceneMatrix(
  p: Props & {
    filter?: { ids: string[]; name: string; collectionId?: string };
    clear(): void;
  },
) {
  const w = useWork();
  const { data, error } = useRecords(p.pid, [
    "research.get",
    "metadata.schema.get",
  ]);
  const [columns, setColumns] = useState<string[] | null>(null),
    [page, setPage] = useState(0);
  useEffect(() => {
    setColumns(null);
    setPage(0);
  }, [p.pid]);
  const [links, setLinks] = useState<
    Record<string, { formal: Set<string>; mentioned: Set<string> }>
  >({});
  const [linkError, setLinkError] = useState("");
  const [cell, setCell] = useState<{
    scene: string;
    column: string;
    reason: string;
  }>();
  const [filteredIds, setFilteredIds] = useState<string[]>();
  const [filterError, setFilterError] = useState("");
  useEffect(() => {
    let live = true;
    setFilteredIds(undefined);
    setFilterError("");
    if (p.filter?.collectionId)
      void api
        .call("collections.query", {
          project_id: p.pid,
          collection_id: p.filter.collectionId,
        })
        .then((q) => {
          if (live) setFilteredIds(q.node_ids);
        })
        .catch((e) => {
          if (live) setFilterError(e.message);
        });
    return () => {
      live = false;
    };
  }, [p.pid, p.filter?.collectionId, data["metadata.schema.get"]]);
  const scenes = orderedScenes(p.nodes).filter(
    (n) =>
      !p.filter ||
      (p.filter.collectionId ? filteredIds || [] : p.filter.ids).includes(n.id),
  );
  const meta = data["metadata.schema.get"]?.data;
  const fields = meta?.fields || [];
  const entries = p.nodes.filter((n) =>
    ["character", "world", "term"].includes(n.kind),
  );
  const available = [
    ...entries.map((n) => ({ id: n.id, title: n.title })),
    ...fields.map((f: any) => ({
      id: `field:${f.id}`,
      title: `項目：${f.name}`,
    })),
  ];
  const chosen =
    columns !== null
      ? columns.filter((id) => available.some((n) => n.id === id)).slice(0, 8)
      : available.slice(0, 4).map((n) => n.id);
  const pageCount = Math.max(1, Math.ceil(scenes.length / 50)),
    currentPage = Math.min(page, pageCount - 1);
  const research = data["research.get"];
  const cardsByNode = useMemo(
    () =>
      new Map<string, any>(
        research?.scene_cards.map((c: any) => [c.node_id, c]) || [],
      ),
    [research],
  );
  const nodesById = useMemo(
    () => new Map(p.nodes.map((n) => [n.id, n])),
    [p.nodes],
  );
  useEffect(() => {
    let live = true;
    setLinks({});
    setLinkError("");
    setCell(undefined);
    async function load() {
      const result: typeof links = {};
      const targets = chosen.filter((id) => !id.startsWith("field:"));
      for (const target of targets)
        result[target] = { formal: new Set(), mentioned: new Set() };
      // Mentions is a project-wide query. Read its pages once for all columns,
      // rather than rescanning the same manuscripts up to eight times.
      const requests = [
        ...targets.map((target) => ({ method: "links.backlinks", target })),
        ...(targets.length ? [{ method: "mentions.query", target: "" }] : []),
      ];
      for (const { method, target } of requests) {
        let cursor = 0;
        for (let count = 0; count < 20; count++) {
          const q = await api.call(method, {
            project_id: p.pid,
            ...(method === "links.backlinks" ? { target_id: target } : {}),
            cursor,
            limit: 100,
          });
          if (!live) return;
          for (const item of q.items) {
            if (method === "links.backlinks")
              result[target].formal.add(item.node_id);
            else
              for (const id of item.candidate_ids || [])
                result[id]?.mentioned.add(item.node_id);
          }
          if (q.truncated)
            throw Error("言及候補が上限を超えています。評価を完了できません。");
          if (q.next_cursor == null) break;
          if (count === 19)
            throw Error(
              "参照が2,000件を超えています。列の対象を絞ってください。",
            );
          cursor = q.next_cursor;
        }
      }
      if (live) setLinks(result);
    }
    void load().catch((e) => {
      if (live) setLinkError(e.message);
    });
    return () => {
      live = false;
    };
  }, [p.pid, research, chosen.join(","), p.nodes]);
  useEffect(() => setCell(undefined), [meta]);
  function value(nid: string, id: string) {
    if (id.startsWith("field:")) {
      const v = meta?.values[nid]?.[id.slice(6)];
      return v == null || v === "" ? "未登録" : `著者の登録：${String(v)}`;
    }
    const card = cardsByNode.get(nid);
    if (card?.pov_id === id) return "視点";
    if ([card?.place_id, card?.world_id].includes(id))
      return "明示関連：場面カード";
    if (!links[id]) return linkError ? "未評価：取得失敗" : "未評価：確認中";
    if (links[id].formal.has(nid)) return "明示関連：正式リンク";
    if (links[id].mentioned.has(nid)) return "言及候補：登場とは限りません";
    return "未登録";
  }
  return (
    <section aria-label="場面と人物・副筋の表">
      <p>
        原稿順の50場面×最大8列。未登録は不在の断定ではありません。副筋は「項目と絞り込み」の文字項目で登録できます。
      </p>
      {p.filter && (
        <p>
          保存ビュー：{p.filter.name}{" "}
          <button onClick={p.clear}>条件を解除</button>
        </p>
      )}
      <details>
        <summary>表示する列を選ぶ</summary>
        {available.map((n) => (
          <label className="checkbox" key={n.id}>
            <input
              type="checkbox"
              checked={chosen.includes(n.id)}
              disabled={!chosen.includes(n.id) && chosen.length >= 8}
              onChange={(e) =>
                setColumns(
                  e.target.checked
                    ? [...chosen, n.id]
                    : chosen.filter((id) => id !== n.id),
                )
              }
            />
            {n.title}
          </label>
        ))}
      </details>
      {p.filter?.collectionId && !filteredIds && !filterError && (
        <p role="status">保存条件を評価中…</p>
      )}
      {(error || linkError || filterError || w.error) && (
        <p role="alert">{error || linkError || filterError || w.error}</p>
      )}
      {!research && !error && <p role="status">構成を読込中…</p>}
      <div className="matrix-scroll">
        <table className="story-matrix">
          <caption>場面と登録情報の分布</caption>
          <thead>
            <tr>
              <th scope="col">場面</th>
              {chosen.map((id) => (
                <th key={id} scope="col">
                  {available.find((n) => n.id === id)?.title || "対象外"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {scenes.slice(currentPage * 50, currentPage * 50 + 50).map((n) => (
              <tr key={n.id}>
                <th scope="row">
                  <button onClick={() => void w.run(() => p.open(n.id))}>
                    {n.title}
                  </button>
                </th>
                {chosen.map((id) => (
                  <td key={id}>
                    <button
                      onClick={() =>
                        setCell({
                          scene: n.id,
                          column: id,
                          reason: value(n.id, id),
                        })
                      }
                    >
                      {value(n.id, id)}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!scenes.length && <p>一致する場面はありません。</p>}
      <nav aria-label="マトリクスのページ">
        <button
          disabled={!currentPage}
          onClick={() => setPage(currentPage - 1)}
        >
          前へ
        </button>
        {currentPage + 1}/{pageCount}
        <button
          disabled={currentPage + 1 >= pageCount}
          onClick={() => setPage(currentPage + 1)}
        >
          次へ
        </button>
      </nav>
      {cell && (
        <section className="writing-card">
          <p>
            {nodesById.get(cell.scene)?.title}：{value(cell.scene, cell.column)}
          </p>
          <p>{cardsByNode.get(cell.scene)?.title || "場面の目的は未記入"}</p>
          <button onClick={() => void w.run(() => p.open(cell.scene))}>
            この場面を開く
          </button>
          <button onClick={() => setCell(undefined)}>詳細を閉じる</button>
        </section>
      )}
    </section>
  );
}

function Materials(p: Props) {
  const [template, setTemplate] = useState("人物"),
    [title, setTitle] = useState("");
  const w = useWork(),
    entry = materialTemplates[template];
  return (
    <section>
      <label>
        資料の型
        <select value={template} onChange={(e) => setTemplate(e.target.value)}>
          {Object.keys(materialTemplates).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        資料名
        <input
          value={title}
          maxLength={150}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <p>
        新しい資料を1件追加します。見出しは後から通常の本文として変更・削除できます。
      </p>
      <pre>{entry.content}</pre>
      <button
        disabled={p.locked || w.busy || !title.trim()}
        onClick={() =>
          void w.run(async () => {
            const n = await api.call("node.create", {
              project_id: p.pid,
              title,
              ...entry,
            });
            await p.open(n.id);
            setTitle("");
          })
        }
      >
        この内容で資料を追加
      </button>
      {w.error && <p role="alert">{w.error}</p>}
    </section>
  );
}

function Origins(p: Props) {
  const { data, error } = useRecords(p.pid, ["origins.list"]);
  const [show, setShow] = useState(false),
    [note, setNote] = useState("");
  const w = useWork(),
    rows = data["origins.list"]?.items || [];
  return (
    <section>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={show}
          onChange={(e) => setShow(e.target.checked)}
        />
        由来を表示
      </label>
      <p>
        採用記録と手動指定を表示します。記録のない文章の由来は不明です。編集後の位置は推定しません。提出用出力に印を含めません。
      </p>
      <label>
        選択範囲の由来（手動指定）
        <input
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="引用元のURLや覚え書き"
        />
      </label>
      <button
        disabled={p.locked || w.busy || !p.current || !note.trim()}
        onClick={() =>
          void w.run(async () => {
            const selected = p.selection();
            if (!selected?.text || !(await p.save()))
              throw Error("範囲を選択し、原稿を保存してください");
            const doc = await api.call("document.read", {
              project_id: p.pid,
              node_id: p.current!.id,
            });
            await api.call("origins.record", {
              project_id: p.pid,
              node_id: p.current!.id,
              revision: doc.revision,
              ...selected,
              note,
            });
            setNote("");
          })
        }
      >
        選択範囲の由来を記録
      </button>
      {(error || w.error) && <p role="alert">{error || w.error}</p>}
      {show &&
        rows
          .slice()
          .reverse()
          .map((r: any) => (
            <article className="writing-card" key={r.id}>
              <strong>
                {p.nodes.find((n) => n.id === r.node_id)?.title ||
                  "削除済み文書"}
              </strong>
              <p>
                {!r.adoption_confirmed
                  ? "採用を未確認"
                  : r.kind === "ai"
                    ? "AI提案の採用記録"
                    : r.kind === "import"
                      ? "取込の採用記録"
                      : r.kind === "extension"
                        ? "拡張の提案の採用記録"
                        : "手動指定"}{" "}
                · {new Date(r.created_at).toLocaleString("ja-JP")}
              </p>
              <p>{r.note}</p>
              {r.proposal_id && (
                <details>
                  <summary>採用した候補と出典</summary>
                  <small>
                    候補ID：{r.proposal_id}
                    。変更を囲む範囲の先頭4,096文字までの抜粋です。
                  </small>
                  <p>採用前（{r.before_characters}文字）</p>
                  <pre>{r.before_excerpt || "（空）"}</pre>
                  <p>採用後（{r.after_characters}文字）</p>
                  <pre>{r.after_excerpt || "（空）"}</pre>
                  {(r.sources || []).map((source: any, i: number) => (
                    <p key={i}>
                      <button
                        onClick={() =>
                          void w.run(() =>
                            p.open(
                              source.node_id,
                              source.start,
                              source.revision,
                            ),
                          )
                        }
                      >
                        出典：
                        {p.nodes.find((n) => n.id === source.node_id)?.title ||
                          "元の文書"}
                      </button>
                      <small>
                        版{source.revision?.slice(0, 12)} · {source.start}〜
                        {source.end} · 根拠{source.evidence_id}
                      </small>
                    </p>
                  ))}
                </details>
              )}
              <p>
                記録時の版：{r.revision.slice(0, 12)}… ·{" "}
                {r.position_current ? "記録位置と一致" : "位置の再確認が必要"}
              </p>
              <button
                onClick={() =>
                  void w.run(async () => {
                    const d = await api.call("document.read", {
                      project_id: p.pid,
                      node_id: r.node_id,
                    });
                    if (d.revision !== r.revision)
                      throw Error(
                        "位置の再確認が必要です。記録後に本文が変更されています。",
                      );
                    await p.open(r.node_id, r.start, r.revision);
                  })
                }
              >
                記録した位置を確認
              </button>
            </article>
          ))}
      {show && !rows.length && <p>由来の記録はありません。</p>}
    </section>
  );
}

function Transform(p: Props) {
  const { data } = useRecords(p.pid, ["scene.transform.list"]);
  const [kind, setKind] = useState("split"),
    [title, setTitle] = useState("分割後の場面"),
    [preview, setPreview] = useState<any>();
  const [receipt, setReceipt] = useState<any>();
  const w = useWork();
  useEffect(() => {
    setPreview(undefined);
  }, [p.current?.id, p.current?.content, kind, title]);
  return (
    <section>
      <p>
        同じ章内の保存済み場面を扱います。実行前の内容と構造を復旧記録に残します。
      </p>
      <label>
        操作
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="split">カーソル位置で分割</option>
          <option value="merge">次の場面と結合</option>
        </select>
      </label>
      {kind === "split" && (
        <label>
          新しい場面名
          <input
            maxLength={150}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
      )}
      <button
        disabled={p.locked || w.busy || p.current?.node.kind !== "scene"}
        onClick={() =>
          void w.run(async () => {
            const point = p.cursor();
            if (!(await p.save())) throw Error("原稿を保存してください");
            setPreview(
              await p.transform({ action: "preview", kind, title, point }),
            );
          })
        }
      >
        影響を確認
      </button>
      {preview && (
        <div className="writing-card">
          <p>{preview.summary}</p>
          <details>
            <summary>本文の境界を確認</summary>
            <p>前の場面の末尾</p>
            <pre>{preview.boundary?.left_tail}</pre>
            <p>後の場面の先頭</p>
            <pre>{preview.boundary?.right_head}</pre>
          </details>
          <p>目的・視点：{preview.scene_summary}</p>
          <ul>
            {preview.effects.map((text: string, i: number) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
          <p>
            境界をまたぐ注釈・開示順、移管できない関連がある場合は変更せず停止します。字数は新規執筆として計上しません。
          </p>
          <button
            disabled={p.locked || w.busy}
            onClick={() =>
              void w.run(async () => {
                const r = await p.transform({
                  action: "apply",
                  plan: preview.plan,
                  token: preview.token,
                });
                setReceipt(r);
                setPreview(undefined);
              })
            }
          >
            確認した分割・結合を実行
          </button>
        </div>
      )}
      {receipt && (
        <div>
          <p>分割・結合を記録しました。</p>
          <button
            disabled={p.locked || w.busy}
            onClick={() =>
              void w.run(async () => {
                await p.transform({
                  action: "undo",
                  operation_id: receipt.operation_id,
                });
                setReceipt(undefined);
              })
            }
          >
            この構造編集を元に戻す
          </button>
        </div>
      )}
      <details>
        <summary>保存した構造編集の復元</summary>
        {data["scene.transform.list"]?.items.map((r: any) => (
          <p key={r.operation_id}>
            {new Date(r.created_at).toLocaleString("ja-JP")}{" "}
            <button
              disabled={p.locked || w.busy}
              onClick={() =>
                void w.run(() =>
                  p.transform({ action: "undo", operation_id: r.operation_id }),
                )
              }
            >
              この記録から元に戻す
            </button>
          </p>
        ))}
      </details>
      {w.error && <p role="alert">{w.error}</p>}
    </section>
  );
}

export function StoryTools(
  p: Props & {
    mode: StoryTool;
    beside: boolean;
    toggleBeside(): void;
    close(): void;
    filter?: { ids: string[]; name: string; collectionId?: string };
    clearFilter(): void;
    views: React.ReactNode;
  },
) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);
  return (
    <aside
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          p.close();
        }
      }}
      className={`story-tools ${p.mode === "matrix" ? "story-tools-wide" : ""}`}
      aria-label={storyToolLabels[p.mode]}
    >
      <div className="panel-heading">
        <strong>{storyToolLabels[p.mode]}</strong>
        {(p.mode === "views" || p.mode === "matrix") && (
          <GuideButton section="07" label="保存ビューと構成の表の使い方" />
        )}
        {p.mode === "scene" && (
          <GuideButton guide="06-03" label="場面情報の使い方" />
        )}
        {p.mode === "transform" && (
          <GuideButton guide="06-11" label="分割・結合の使い方" />
        )}
        {p.mode === "templates" && (
          <GuideButton guide="05-11" label="資料の型の使い方" />
        )}
        {p.mode === "origins" && (
          <GuideButton section="22" label="文章の由来の使い方" />
        )}
        {p.mode === "matrix" && (
          <button aria-pressed={p.beside} onClick={p.toggleBeside}>
            {p.beside ? "構成を広く表示" : "本文と並べる"}
          </button>
        )}
        <button aria-label="執筆補助を閉じる" onClick={p.close}>
          ×
        </button>
      </div>
      <div className="panel-content">
        {p.mode === "scene" && <SceneInspector {...p} />}
        {p.mode === "views" && p.views}
        {p.mode === "matrix" && <SceneMatrix {...p} clear={p.clearFilter} />}
        {p.mode === "templates" && <Materials {...p} />}
        {p.mode === "origins" && <Origins {...p} />}
        {p.mode === "variants" && (
          <>
            <p>
              A案・B案は固定版として名前と狙いを保存し、現行版と比較できます。会話の分岐と本文の版は別に扱います。
            </p>
            <button onClick={p.compare}>固定版から別案を比較</button>
          </>
        )}
        {p.mode === "transform" && <Transform {...p} />}
      </div>
    </aside>
  );
}

export function AIContext(p: {
  pid: string;
  current?: Doc;
  scope: string[];
  nodes: Node[];
  map: any;
  reads: any[];
  open(id: string): void;
  inspect(source: any): void;
}) {
  const scope = p.scope.length ? p.scope : p.current ? [p.current.id] : [];
  return (
    <details className="ai-context">
      <summary>参照情報：許可・候補・取得・除外</summary>
      <GuideButton guide="20-07" label="AIの取得根拠の読み方" />
      <p>
        実行前の対象：{p.current?.node.title || "未指定"}
        。許可は取得済みを意味しません。
      </p>
      <details>
        <summary>許可する文書（{scope.length}件）</summary>
        {scope.map((id) => (
          <p key={id}>{p.nodes.find((n) => n.id === id)?.title || "対象外"}</p>
        ))}
      </details>
      {p.map && (
        <>
          {p.map.writing_memory && (
            <p>
              確定した執筆記憶：{p.map.writing_memory.accepted_count}
              件。古い出典による除外：{p.map.writing_memory.stale_count}件。
            </p>
          )}
          {!!p.map.stale?.length && (
            <p>古い版の資料 {p.map.stale.length}件は再確認が必要です。</p>
          )}
          {p.map.selection_summary && (
            <p>
              許可範囲 {p.map.selection_summary.approved_documents}
              文書／焦点場面まで {p.map.selection_summary.visible_documents}
              文書。
            </p>
          )}
          <p>
            前回／実行中の候補 · 実行ID：{p.map.run_id || "旧記録（ID不明）"}
            。構成・許可・版を変えた後は次の実行で再評価します。
          </p>
          <p>候補は本文を取得した根拠ではありません。</p>
          <ul>
            {p.map.selection_reasons.map((r: any) => (
              <li key={r.node_id}>
                <button onClick={() => p.open(r.node_id)}>
                  {p.nodes.find((n) => n.id === r.node_id)?.title || r.node_id}
                </button>
                ：{r.reason}
              </li>
            ))}
          </ul>
          <p>
            焦点より後の除外：
            {p.map.selection_summary?.excluded_by_focus ?? "不明"}件
          </p>
          {Object.entries(p.map.omitted || {}).map(([key, count]) => (
            <p key={key}>
              容量による除外：{key} {String(count)}件
            </p>
          ))}
        </>
      )}
      <details>
        <summary>実際に取得した本文（{p.reads.length}件）</summary>
        {p.reads.map((r) => (
          <div key={r.evidence_id}>
            <p>
              {p.nodes.find((n) => n.id === r.node_id)?.title || r.node_id} · 版
              {r.revision.slice(0, 12)} · 範囲{r.start}–{r.end}
            </p>
            <small>
              実行：{r.run_id}／根拠：{r.evidence_id}
            </small>
            <button onClick={() => p.inspect(r)}>取得した抜粋を開く</button>
          </div>
        ))}
      </details>
      {!p.reads.length && <p>今回表示できる本文取得の記録はありません。</p>}
    </details>
  );
}
