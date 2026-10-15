import React, { useEffect, useState } from "react";

const groups = {
  relationships: "人物関係",
  events: "出来事と時系列",
  scene_cards: "場面カード",
  knowledge: "知識と開示",
  cards: "構成の付箋",
  links: "構成の関連線",
  foreshadows: "伏線",
};
export function MilestoneResearchChanges(p: {
  projectId: string;
  milestoneId: string;
  open: (id: string) => void;
}) {
  const [group, setGroup] = useState<keyof typeof groups>("relationships");
  const [cursor, setCursor] = useState<{ offset: number; revision?: string }>({
    offset: 0,
  });
  const [result, setResult] = useState<any>(),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setResult(undefined);
    setError("");
    void window.novel
      .call("milestone.context.changes", {
        project_id: p.projectId,
        milestone_id: p.milestoneId,
        group,
        offset: cursor.offset,
        limit: 20,
        ...(cursor.revision ? { comparison_revision: cursor.revision } : {}),
      })
      .then((value) => {
        if (active) setResult(value);
      })
      .catch((e) => {
        if (active) setError(e.message || String(e));
      });
    return () => {
      active = false;
    };
  }, [p.projectId, p.milestoneId, group, cursor]);
  return (
    <section aria-label="固定版からの構成と関係の変化">
      <h4>変わった記録から原文へ</h4>
      <label>
        比較する情報
        <select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value as keyof typeof groups);
            setCursor({ offset: 0 });
          }}
        >
          {Object.entries(groups).map(([value, title]) => (
            <option key={value} value={value}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <button onClick={() => setCursor({ offset: 0 })}>
        現在の内容で比較し直す
      </button>
      {error && <p role="alert">{error}</p>}
      {!error && !result && <p role="status">変更点を読み込み中…</p>}
      {result?.available === false && (
        <p>当時の構成情報がないため、変更点を確定できません。</p>
      )}
      {result?.available && (
        <>
          <p>
            {result.total}件の変更。引用や知識の正しさは原文で確認してください。
          </p>
          {result.items.map((row: any) => (
            <article className="writing-card" key={row.key}>
              <strong>
                {row.change === "added"
                  ? "追加した記録"
                  : row.change === "removed"
                    ? "削除した記録"
                    : "変更した記録"}
              </strong>
              <h5>保存時</h5>
              <pre style={{ whiteSpace: "pre-wrap" }}>
                {row.captured.text || "記録なし"}
              </pre>
              <h5>現在</h5>
              <pre style={{ whiteSpace: "pre-wrap" }}>
                {row.current.text || "記録なし"}
              </pre>
              {(row.captured.truncated || row.current.truncated) && (
                <p>
                  長い記録は冒頭だけ表示しています。全体は周辺情報の比較から確認できます。
                </p>
              )}
              {row.nodes.map((node: any) => (
                <button
                  key={node.id}
                  disabled={!node.exists}
                  onClick={() => p.open(node.id)}
                >
                  {node.title}
                  {node.exists ? "を開く" : "（現在の構成にはありません）"}
                </button>
              ))}
            </article>
          ))}
          <button
            disabled={cursor.offset === 0}
            onClick={() =>
              setCursor({
                offset: Math.max(0, cursor.offset - 20),
                revision: result.revision,
              })
            }
          >
            前の変更
          </button>
          <button
            disabled={result.next_offset === null}
            onClick={() =>
              setCursor({
                offset: result.next_offset,
                revision: result.revision,
              })
            }
          >
            次の変更
          </button>
        </>
      )}
    </section>
  );
}
