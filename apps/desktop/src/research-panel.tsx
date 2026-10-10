import React, { useEffect, useState } from "react";
type Props = {
  pid: string;
  nodes: any[];
  open: (id: string, pane?: string) => Promise<any>;
  safe: (fn: () => Promise<any>) => Promise<any>;
  pdf: (url: string) => void;
  planning: () => void;
};
const api = window.novel;
export function ResearchPanel({ pid, nodes, open, safe, pdf, planning }: Props) {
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
  const save = async (next: any) => {
    const saved = await api.call("research.set", {
      project_id: pid,
      revision: data._revision,
      data: next,
    });
    setData(saved);
  };
  const name = (id: string) =>
    nodes.find((n) => n.id === id)?.title || "未指定";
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
      const item = { ...form, id: crypto.randomUUID() };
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
      }
      if (tab === "sources") item.annotations = [];
      await save({ ...data, [tab]: [...data[tab], item] });
      setForm({});
    });
  return (
    <div className="panel-content research-panel">
      <button onClick={planning}>付箋・ノード・時系列を開く</button>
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
          <option value="events">時系列</option>
          <option value="relationships">人物関係</option>
          <option value="foreshadows">伏線</option>
          <option value="sources">Web・PDF資料と注釈</option>
          <option value="summaries">章・シーンの要約</option>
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
      <button className="primary" onClick={add}>
        資料項目を追加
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
                  <button
                    onClick={() =>
                      safe(() =>
                        api.system("research.browse", { url: item.url }),
                      )
                    }
                  >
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
