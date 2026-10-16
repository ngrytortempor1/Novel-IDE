import React, { useEffect, useState } from "react";
import { GuideButton } from "./guide-button";
import { type StoryProps, useStoryWork } from "./story-inspection";

export function ChangeImpactPanel(p: StoryProps) {
  const { busy, error, call, saved, work, alive } = useStoryWork(p);
  const [list, setList] = useState<any>(),
    [change, setChange] = useState<any>();
  const [setting, setSetting] = useState(""),
    [context, setContext] = useState<any>();
  const [target, setTarget] = useState(""),
    [note, setNote] = useState("");
  const [offset, setOffset] = useState(0);
  const title = (id: string) =>
    p.nodes.find((n) => n.id === id)?.title || "削除された文書";
  const refresh = async () => {
    const value = await call("impact.list");
    if (alive.current) setList(value);
  };
  useEffect(() => {
    void work(refresh);
  }, [p.projectId]);
  const invalidate = () => {
    setContext(undefined);
    setChange((c: any) =>
      c
        ? {
            ...c,
            targets: c.targets.map((t: any) => ({ ...t, checked: false })),
            outdated: true,
          }
        : c,
    );
  };
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }: any) => {
        if (
          data.project_id === p.projectId &&
          [
            "document.saved",
            "dependencies.changed",
            "story.sources.changed",
          ].includes(event)
        )
          invalidate();
      }),
    [p.projectId],
  );
  useEffect(() => {
    if (p.current?.dirty) invalidate();
  }, [p.current?.id, p.current?.content, p.current?.dirty]);
  const scan = async (id: string) => {
    await saved();
    const value = await call("impact.scan", { id });
    if (alive.current) {
      setChange(value);
      setContext(undefined);
      setTarget("");
      setNote("");
    }
    await refresh();
  };
  return (
    <section className="writing-card" aria-label="設定変更の影響点検">
      <h3>設定変更の影響を追う</h3>
      <GuideButton section="13" label="影響点検の使い方" />
      <p>
        変更前を記録 → 元の設定・原稿を編集 → 再探索 →
        周辺原稿を確認します。関連の存在から修正の必要性までは断定しません。
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <label>
          変更する設定
          <select value={setting} onChange={(e) => setSetting(e.target.value)}>
            <option value="">選択してください</option>
            {p.nodes
              .filter((n) => ["character", "world"].includes(n.kind))
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
          </select>
        </label>
        <button
          disabled={!setting || !list}
          onClick={() =>
            void work(async () => {
              await saved();
              const doc = await call("document.read", { node_id: setting });
              const value = await call("impact.begin", {
                revision: list.revision,
                node_id: setting,
                source_revision: doc.revision,
                id: crypto.randomUUID(),
              });
              if (alive.current) {
                setChange(value);
                setContext(undefined);
                setNote("");
              }
              await refresh();
            })
          }
        >
          変更前を記録
        </button>
        <button onClick={() => void work(refresh)}>変更一覧を再読込</button>
        <ul aria-label="保存した設定変更">
          {list?.items.map((r: any) => (
            <li key={r.id}>
              <button onClick={() => void work(() => scan(r.id))}>
                {title(r.node_id)}の変更を開く
              </button>
              <button
                aria-label={`${title(r.node_id)}の変更記録を削除`}
                onClick={() =>
                  void work(async () => {
                    await call("impact.remove", {
                      id: r.id,
                      revision: list.revision,
                    });
                    if (change?.id === r.id) {
                      setChange(undefined);
                      setContext(undefined);
                    }
                    await refresh();
                  })
                }
              >
                記録を削除
              </button>
            </li>
          ))}
        </ul>
        {change && (
          <>
            {change.outdated && (
              <p role="status">
                表示後に原稿・構成が変わりました。再探索してください。
              </p>
            )}
            <button onClick={() => p.open(change.node_id)}>
              元の設定を編集
            </button>
            <button onClick={() => void work(() => scan(change.id))}>
              保存して影響先を再探索
            </button>
            <p>
              {change.changed
                ? "変更前と現在の設定が異なります"
                : "設定は変更前と同じです"}
            </p>
            <details>
              <summary>設定の前後を比較</summary>
              <p>変更前（版 {change.before_revision.slice(0, 12)}）</p>
              <pre>{change.before.slice(0, 8000)}</pre>
              <p>現在（版 {change.after_revision.slice(0, 12)}）</p>
              <pre>{change.after.slice(0, 8000)}</pre>
              <p>各8,000文字まで表示。現在の全文は元の設定で確認できます。</p>
            </details>
            <p>
              {change.coverage.documents}文書・{change.coverage.edges}
              参照を探索。{change.coverage.scope}
              。意味上の依存関係は未確認です。
            </p>
            <h4>明示的な参照経路がある場面：{change.targets.length}件</h4>
            <ul aria-label="影響先">
              {change.targets.map((t: any) => (
                <li key={t.node_id}>
                  <strong>{t.title}</strong> —{" "}
                  {t.path_origin === "before_change" && (
                    <span>変更前にあった参照 / </span>
                  )}
                  {t.checked ? "この版で著者確認済み" : "未確認・再確認が必要"}
                  {t.last_check?.note && (
                    <p>前回の確認結果：{t.last_check.note}</p>
                  )}
                  <p>
                    {t.path
                      .map(
                        (edge: any) =>
                          `${title(edge.from)} → ${title(edge.to)}（${edge.reason}）`,
                      )
                      .join(" / ")}
                  </p>
                  <button onClick={() => p.open(t.node_id)}>原稿を編集</button>
                  <button
                    onClick={() =>
                      void work(async () => {
                        await saved();
                        const c = await call("impact.context", {
                          id: change.id,
                          node_id: t.node_id,
                          token: change.token,
                        });
                        if (alive.current) {
                          setContext(c);
                          setTarget(t.node_id);
                          setNote("");
                          setOffset(0);
                        }
                      })
                    }
                  >
                    周辺原稿を再確認
                  </button>
                </li>
              ))}
            </ul>
            <h4>追加候補（依存未確認）：{change.candidates.length}件</h4>
            <ul>
              {change.candidates.map((c: any) => (
                <li key={c.node_id}>
                  <button onClick={() => p.open(c.node_id)}>{c.title}</button>：
                  {c.reason}
                </li>
              ))}
            </ul>
            {context && (
              <section aria-label="再確認する周辺原稿">
                <p>
                  対象・設定・参照経路・前後の場面を確認してください。本文や構成、資料が変わると確認は失効します。
                </p>
                {context.documents.map((doc: any) => (
                  <details key={doc.node_id} open>
                    <summary>
                      {doc.title}（版 {doc.revision.slice(0, 12)}）
                    </summary>
                    <pre>
                      {Array.from(doc.content as string)
                        .slice(offset, offset + 4000)
                        .join("")}
                    </pre>
                    <button onClick={() => p.open(doc.node_id)}>
                      この原文を開く
                    </button>
                  </details>
                ))}
                <p>{offset + 1}文字目から各4,000文字を表示</p>
                <button
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - 4000))}
                >
                  前の範囲
                </button>
                <button
                  disabled={
                    !context.documents.some(
                      (d: any) => Array.from(d.content).length > offset + 4000,
                    )
                  }
                  onClick={() => setOffset(offset + 4000)}
                >
                  次の範囲
                </button>
                <label>
                  確認結果
                  <textarea
                    value={note}
                    maxLength={1000}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                <button
                  disabled={!note.trim()}
                  onClick={() =>
                    void work(async () => {
                      await saved();
                      const value = await call("impact.confirm", {
                        id: change.id,
                        revision: change.revision,
                        node_id: target,
                        token: context.token,
                        note,
                      });
                      if (alive.current) {
                        setChange(value);
                        setContext(undefined);
                        setNote("");
                      }
                      await refresh();
                    })
                  }
                >
                  この版の確認結果を保存
                </button>
              </section>
            )}
          </>
        )}
      </fieldset>
    </section>
  );
}
