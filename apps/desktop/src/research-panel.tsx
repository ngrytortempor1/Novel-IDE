import React, { useEffect, useMemo, useState } from "react";
import { firstBy } from "./collection-index";
import { GuideButton } from "./guide-button";
type Props = {
  pid: string;
  nodes: any[];
  open: (id: string, pane?: string) => Promise<any>;
  safe: (fn: () => Promise<any>) => Promise<any>;
  pdf: (url: string) => void;
  planning?: () => void;
  browse: (url: string) => void;
};
const api = window.novel;
export function ResearchPanel({
  pid,
  nodes,
  open,
  safe,
  pdf,
  planning,
  browse,
}: Props) {
  const [data, setData] = useState<any>(null),
    [tab, setTab] = useState("events"),
    [form, setForm] = useState<any>({}),
    [annotation, setAnnotation] = useState<any>({});
  useEffect(() => {
    setData(null);
    void safe(async () =>
      setData(await api.call("research.get", { project_id: pid })),
    );
  }, [pid]);
  useEffect(() => {
    let active = true;
    const off = api.onEvent(({ event, data }: any) => {
      if (event !== "dependencies.changed" || data.project_id !== pid) return;
      void api
        .call("research.get", { project_id: pid })
        .then((next) => {
          if (active) setData(next);
        })
        .catch((error) => {
          if (active)
            void safe(async () => {
              throw error;
            });
        });
    });
    return () => {
      active = false;
      off();
    };
  }, [pid]);
  const save = async (next: any) => {
    const saved = await api.call("research.set", {
      project_id: pid,
      revision: data._revision,
      data: next,
    });
    setData(saved);
  };
  const nodeIndex = useMemo(() => firstBy(nodes, (n) => n.id), [nodes]);
  const name = (id: string) => nodeIndex.get(id)?.title || "未指定";
  const field = (key: string, label: string, type = "text") => (
    <label>
      {label}
      <input
        aria-label={label}
        type={type}
        value={form[key] || ""}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </label>
  );
  const choose = (key: string, label: string, kind?: string) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={form[key] || ""}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      >
        <option value="">選択</option>
        {nodes
          .filter((n) => !kind || n.kind === kind)
          .map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
      </select>
    </label>
  );
  if (!data) return <p>資料を読み込み中…</p>;
  const add = () =>
    safe(async () => {
      const existingScene =
        tab === "scene_cards" && !form.id
          ? data.scene_cards.find((card: any) => card.node_id === form.node_id)
          : undefined;
      const item = {
        ...existingScene,
        ...form,
        id: form.id || existingScene?.id || crypto.randomUUID(),
      };
      if (tab === "scene_cards" && !form.node_id)
        throw new Error("場面カードのシーンを選択してください");
      if (tab === "knowledge") {
        if (!form.node_id || !form.text?.trim())
          throw new Error("知識の出典と本文を入力してください");
        item.kind = form.kind || "world";
        if (item.kind === "character" && !form.character_id)
          throw new Error("知っている人物を選択してください");
        const doc = await api.call("document.read", {
          project_id: pid,
          node_id: form.node_id,
        });
        item.revision = doc.revision;
        if (item.review_status === "needs_review")
          item.review_status = "confirmed";
      }
      if (tab === "summaries") {
        if (!form.node_id) throw new Error("要約の出典を選択してください");
        const doc = await api.call("document.read", {
          project_id: pid,
          node_id: form.node_id,
        });
        item.revision = doc.revision;
        item.text =
          form.text || doc.content.replace(/[#*_`]/g, "").slice(0, 600);
        item.title = name(form.node_id);
        if (item.review_status === "needs_review")
          item.review_status = "confirmed";
      }
      if (tab === "sources") item.annotations = [];
      await save({
        ...data,
        [tab]: [
          ...data[tab].filter((prior: any) => prior.id !== item.id),
          item,
        ],
      });
      setForm({});
    });
  return (
    <div className="panel-content research-panel">
      <GuideButton section={tab === "scene_cards" ? "06" : ["events", "relationships", "foreshadows"].includes(tab) ? "08" : "09"} label="資料・構成のこの画面の使い方" />
      {planning && (
        <button onClick={planning}>付箋・ノード・時系列を開く</button>
      )}
      <label>
        資料ビュー
        <select
          aria-label="資料ビュー"
          value={tab}
          onChange={(e) => {
            setTab(e.target.value);
            setForm({});
          }}
        >
          <optgroup label="Phase 2：構成・設定整理">
            <option value="events">時系列</option>
            <option value="scene_cards">場面カード・因果関係</option>
            <option value="relationships">人物関係</option>
            <option value="foreshadows">伏線</option>
            <option value="summaries">章・シーンの要約</option>
          </optgroup>
          <optgroup label="Phase 3：取材・知識点検">
            <option value="sources">Web・PDF資料と注釈</option>
            <option value="knowledge">世界の事実・読者と人物の知識</option>
          </optgroup>
        </select>
      </label>
      {tab === "events" && (
        <>
          {field("title", "出来事")}
          {field("date", "物語上の日付・順序")}
          {choose("node_id", "関連シーン")}
        </>
      )}
      {tab === "relationships" && (
        <>
          {choose("from", "人物 A", "character")}
          {choose("to", "人物 B", "character")}
          {field("label", "関係")}
        </>
      )}
      {tab === "foreshadows" && (
        <>
          {field("title", "伏線名")}
          {choose("setup_id", "提示シーン")}
          {choose("payoff_id", "回収シーン")}
          <label>
            状態
            <select
              value={form.state || "未回収"}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
            >
              <option>未回収</option>
              <option>回収済み</option>
            </select>
          </label>
        </>
      )}
      {tab === "sources" && (
        <>
          {field("title", "資料名")}
          {field("url", "Web資料URL")}
          {field("asset", "PDF添付パス（assets/…）")}
          {choose("node_id", "引用元メモ")}
          <button
            onClick={() =>
              safe(async () => {
                const asset = await api.system("import.asset", {
                  project_id: pid,
                });
                if (asset) setForm({ ...form, asset: asset.path });
              })
            }
          >
            PDF・資料ファイルを取り込む
          </button>
        </>
      )}
      {tab === "summaries" && (
        <>
          {choose("node_id", "要約する文書")}
          <label>
            要約
            <textarea
              aria-label="要約"
              value={form.text || ""}
              onChange={(e) => setForm({ ...form, text: e.target.value })}
            />
          </label>
          <p className="muted">
            空欄なら冒頭600文字を抜粋します。AIは承認した文書と版が一致する要約だけを取得できます。
          </p>
        </>
      )}
      {tab === "scene_cards" && (
        <>
          {choose("node_id", "カードのシーン", "scene")}
          {planning && (
            <button onClick={planning}>
              構成ボードで順序と場面カードを確認
            </button>
          )}
          {choose("pov_id", "視点人物", "character")}
          {field("title", "場面の目的")}
          {field("conflict", "葛藤・障害")}
          {field("turn", "変化・転換点")}
          {field("consequence", "次の場面への結果")}
          {field("text", "文体・執筆上の注意")}
          <p className="muted">
            計画・執筆・構成の検討で共有します。本文の事実と計画を区別して記録してください。
          </p>
        </>
      )}
      {tab === "knowledge" && (
        <>
          <label>
            知識の分類
            <select
              aria-label="知識の分類"
              value={form.kind || "world"}
              onChange={(e) => setForm({ ...form, kind: e.target.value })}
            >
              <option value="world">世界の事実（設定）</option>
              <option value="reader">読者に開示した情報</option>
              <option value="character">人物が知っている情報</option>
            </select>
          </label>
          {choose("node_id", "知識の出典・開示シーン")}
          {form.kind === "character" &&
            choose("character_id", "知っている人物", "character")}
          {field("title", "知識の名前")}
          <label>
            知識と本文の根拠
            <textarea
              aria-label="知識と本文の根拠"
              value={form.text || ""}
              onChange={(e) => setForm({ ...form, text: e.target.value })}
            />
          </label>
          <p className="muted">
            出典の版を保存します。本文の変更後はAIの取得から外れます。人物・読者の知識は、AIで指定した焦点場面までを取得します。
          </p>
        </>
      )}
      <button className="primary" onClick={add}>
        {form.id ? "資料項目を更新" : "資料項目を追加"}
      </button>
      {[...data[tab]]
        .sort((a, b) =>
          tab === "events"
            ? String(a.date || "").localeCompare(String(b.date || ""))
            : 0,
        )
        .map((item: any) => (
          <article className="research-card" key={item.id}>
            <strong>{item.title || item.label || "人物関係"}</strong>
            {tab !== "sources" && (
              <button
                aria-label="資料項目を編集"
                onClick={() => setForm({ ...item })}
              >
                編集
              </button>
            )}
            {tab === "scene_cards" && (
              <>
                <p>
                  <button onClick={() => safe(() => open(item.node_id))}>
                    {name(item.node_id)}
                  </button>{" "}
                  · 視点 {name(item.pov_id)}
                </p>
                <p>
                  葛藤: {item.conflict} / 転換: {item.turn} / 結果:{" "}
                  {item.consequence}
                </p>
                <p>{item.text}</p>
              </>
            )}
            {tab === "knowledge" && (
              <>
                {item.review_status === "needs_review" && (
                  <p role="status">
                    出典を移した記録です。原文と開示順を確認して編集・保存するまで、AIの確定した知識には使いません。
                  </p>
                )}
                <small>
                  {
                    (
                      {
                        world: "世界の事実",
                        reader: "読者の知識",
                        character: "人物の知識",
                      } as Record<string, string>
                    )[item.kind]
                  }{" "}
                  · {name(item.node_id)} · 版 {item.revision?.slice(0, 8)}
                </small>
                {item.character_id && <p>{name(item.character_id)}</p>}
                <p>{item.text}</p>
              </>
            )}
            {tab === "events" && (
              <p>
                {item.date} ·{" "}
                <button
                  onClick={() => safe(() => open(item.node_id, "reference"))}
                >
                  {name(item.node_id)}
                </button>
              </p>
            )}
            {tab === "relationships" && (
              <div className="relation-edge">
                <button
                  onClick={() => safe(() => open(item.from, "reference"))}
                >
                  {name(item.from)}
                </button>
                <span>→ {item.label} →</span>
                <button onClick={() => safe(() => open(item.to, "reference"))}>
                  {name(item.to)}
                </button>
              </div>
            )}
            {tab === "foreshadows" && (
              <p>
                {name(item.setup_id)} → {name(item.payoff_id)} ·{" "}
                {item.state || "未回収"}
              </p>
            )}
            {tab === "summaries" && (
              <>
                <small>
                  {name(item.node_id)} · 版 {item.revision?.slice(0, 8)}
                </small>
                <p>{item.text}</p>
              </>
            )}
            {tab === "sources" && (
              <>
                {item.url && (
                  <button onClick={() => browse(item.url)}>
                    Web資料をアプリ内で開く
                  </button>
                )}
                {item.asset?.toLowerCase().endsWith(".pdf") && (
                  <button
                    onClick={() =>
                      pdf(
                        `novel-asset://${pid}/${item.asset.split("/").map(encodeURIComponent).join("/")}`,
                      )
                    }
                  >
                    PDF資料を表示
                  </button>
                )}
                <p>{item.url || item.asset}</p>
                <div className="annotation-form">
                  <label>
                    ページ
                    <input
                      aria-label="注釈ページ"
                      type="number"
                      min="1"
                      value={annotation.page || 1}
                      onChange={(e) =>
                        setAnnotation({ ...annotation, page: +e.target.value })
                      }
                    />
                  </label>
                  <label>
                    引用
                    <textarea
                      aria-label="注釈の引用"
                      value={annotation.quote || ""}
                      onChange={(e) =>
                        setAnnotation({ ...annotation, quote: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    注釈
                    <textarea
                      aria-label="注釈メモ"
                      value={annotation.note || ""}
                      onChange={(e) =>
                        setAnnotation({ ...annotation, note: e.target.value })
                      }
                    />
                  </label>
                  <button
                    onClick={() =>
                      safe(async () => {
                        if (!annotation.note && !annotation.quote)
                          throw new Error("引用または注釈を入力してください");
                        await save({
                          ...data,
                          sources: data.sources.map((s: any) =>
                            s.id === item.id
                              ? {
                                  ...s,
                                  annotations: [
                                    ...s.annotations,
                                    {
                                      ...annotation,
                                      page: annotation.page || 1,
                                      id: crypto.randomUUID(),
                                    },
                                  ],
                                }
                              : s,
                          ),
                        });
                        setAnnotation({});
                      })
                    }
                  >
                    注釈を保存
                  </button>
                </div>
                {item.annotations?.map((a: any) => (
                  <blockquote key={a.id}>
                    <small>
                      p.{a.page} · {item.title}
                    </small>
                    <p>{a.quote}</p>
                    <p>{a.note}</p>
                    <button
                      onClick={() =>
                        safe(async () =>
                          save({
                            ...data,
                            sources: data.sources.map((s: any) =>
                              s.id === item.id
                                ? {
                                    ...s,
                                    annotations: s.annotations.filter(
                                      (v: any) => v.id !== a.id,
                                    ),
                                  }
                                : s,
                            ),
                          }),
                        )
                      }
                    >
                      注釈を削除
                    </button>
                  </blockquote>
                ))}
              </>
            )}
            <button
              onClick={() =>
                safe(async () =>
                  save({
                    ...data,
                    [tab]: data[tab].filter((v: any) => v.id !== item.id),
                  }),
                )
              }
            >
              項目を削除
            </button>
          </article>
        ))}
    </div>
  );
}
