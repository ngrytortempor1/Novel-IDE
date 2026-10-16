import React, { useEffect, useState } from "react";
import { GuideButton } from "./guide-button";
export function ReferencesPanel(p: {
  projectId: string;
  currentId?: string;
  nodes: { id: string; title: string }[];
  open: (id: string) => void;
}) {
  const [aliases, setAliases] = useState<any>(),
    [names, setNames] = useState(""),
    [links, setLinks] = useState<any>(),
    [mentions, setMentions] = useState<any>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const name = (id: string) =>
    p.nodes.find((n) => n.id === id)?.title || "文書が見つかりません";
  const call = (method: string, params: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  useEffect(() => {
    let alive = true;
    setLinks(undefined);
    setMentions(undefined);
    void call("aliases.get")
      .then((s) => {
        if (alive) {
          setAliases(s);
          setNames(
            s.data.items
              .find((v: any) => v.node_id === p.currentId)
              ?.names.join("\n") || "",
          );
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [p.projectId, p.currentId]);
  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="逆リンクと別名">
      <GuideButton guide="08-09" label="逆リンクの使い方" />
      <p className="muted">
        正式な内部リンクと、別名による未リンクの言及候補を別に表示します。同名の人物は自動で選びません。
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <label>
          この文書の別名（1行に1つ）
          <textarea
            value={names}
            maxLength={8192}
            onChange={(e) => setNames(e.target.value)}
          />
        </label>
        <button
          disabled={!p.currentId || !aliases}
          onClick={() =>
            work(async () => {
              setAliases(
                await call("aliases.update", {
                  node_id: p.currentId,
                  revision: aliases.revision,
                  names: names.split(/\r?\n/).filter((s) => s.trim()),
                }),
              );
            })
          }
        >
          別名を保存
        </button>
        <button
          disabled={!p.currentId}
          onClick={() =>
            work(async () => {
              setLinks(
                await call("links.backlinks", { target_id: p.currentId }),
              );
            })
          }
        >
          この文書へのリンク
        </button>
        <button
          onClick={() =>
            work(async () => {
              setMentions(await call("mentions.query"));
            })
          }
        >
          未リンクの言及候補を検索
        </button>
      </fieldset>
      {links && (
        <>
          <h3>正式なリンク</h3>
          {links.items.map((r: any, i: number) => (
            <button
              className="writing-result"
              key={i}
              onClick={() => p.open(r.node_id)}
            >
              {name(r.node_id)} · 版 {r.revision.slice(0, 8)}
            </button>
          ))}
          {links.next_cursor != null && (
            <button
              onClick={() =>
                work(async () => {
                  const next = await call("links.backlinks", {
                    target_id: p.currentId,
                    cursor: links.next_cursor,
                  });
                  setLinks({ ...next, items: [...links.items, ...next.items] });
                })
              }
            >
              リンクの続きを表示
            </button>
          )}
        </>
      )}
      {mentions && (
        <>
          <h3>未リンクの候補</h3>
          {mentions.truncated&&<p>候補が多いため最初の約1万件までです。文書の範囲を絞って検索してください。</p>}
          {mentions.items.map((r: any, i: number) => (
            <section key={i} className="writing-card">
              <button onClick={() => p.open(r.node_id)}>
                {name(r.node_id)}
              </button>
              <p>
                {r.alias} ·{" "}
                {r.ambiguous ? "同名の候補が複数あります" : "言及の候補"}
              </p>
              <p>{r.candidate_ids.map(name).join("、")}</p>
              {r.position_status === "needs_review" && (
                <small>原稿上の位置を確認してください</small>
              )}
            </section>
          ))}
          {mentions.next_cursor != null && (
            <button
              onClick={() =>
                work(async () => {
                  const next = await call("mentions.query", {
                    cursor: mentions.next_cursor,
                  });
                  setMentions({
                    ...next,
                    items: [...mentions.items, ...next.items],
                  });
                })
              }
            >
              言及の続きを表示
            </button>
          )}
        </>
      )}
    </section>
  );
}
