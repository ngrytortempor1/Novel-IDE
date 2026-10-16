import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

type Anchor = {
  id: string;
  kind: "annotation" | "milestone";
  revision: string;
  label: string;
};
type Reference = {
  artifact_id: string;
  kind: Anchor["kind"];
  anchor_id: string;
  anchor_revision: string;
  active: boolean;
};

/** Adds explicit references without modifying either source schema. Core repeats
 * every anchor/version check and enforces the reference graph during collection. */
export function ArtifactRetentionPanel(p: {
  projectId: string;
  artifactId: string;
  collected?: () => Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<{
      revision: string;
      items: Reference[];
    }>(),
    [anchors, setAnchors] = useState<Anchor[]>([]),
    [reasons, setReasons] = useState<any[]>([]),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const generation = useRef(0),
    scope = useRef(0),
    working = useRef(false);
  async function refresh() {
    const gen = ++generation.current;
    const [references, annotations, milestones, report] = await Promise.all([
      window.novel.call("artifact.retention.list", { project_id: p.projectId }),
      window.novel.call("annotations.list", { project_id: p.projectId }),
      window.novel.call("milestone.list", { project_id: p.projectId }),
      window.novel.call("artifact.retention.report", {
        project_id: p.projectId,
        artifact_id: p.artifactId,
      }),
    ]);
    if (gen !== generation.current) return;
    setSnapshot(references);
    setReasons(report.items[0]?.reasons ?? []);
    setAnchors([
      ...annotations.data.items
        .filter((a: any) => a.status !== "resolved")
        .map((a: any) => ({
          id: a.id,
          kind: "annotation",
          revision: annotations.revision,
          label: `注釈: ${a.note || a.exact || a.id}`,
        })),
      ...milestones.map((m: any) => ({
        id: m.id,
        kind: "milestone",
        revision: m.revision,
        label: `固定版: ${m.name}`,
      })),
    ]);
  }
  useEffect(() => {
    const epoch = ++scope.current;
    setSnapshot(undefined);
    setAnchors([]);
    setReasons([]);
    setQuery("");
    setSelected("");
    setError("");
    void refresh().catch((e) => {
      if (epoch === scope.current) setError(e.message);
    });
    return () => {
      generation.current++;
      scope.current++;
    };
  }, [p.projectId, p.artifactId]);
  async function work(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    const epoch = scope.current;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e: any) {
      if (epoch === scope.current) setError(e.message);
    } finally {
      working.current = false;
      if (epoch === scope.current) setBusy(false);
    }
  }
  async function update(anchor: Anchor, protect: boolean) {
    if (!snapshot) return;
    await window.novel.call("artifact.retention.update", {
      project_id: p.projectId,
      artifact_id: p.artifactId,
      revision: snapshot.revision,
      kind: anchor.kind,
      anchor_id: anchor.id,
      anchor_revision: anchor.revision,
      protect,
    });
    await refresh();
  }
  const matches = anchors.filter((a) =>
      a.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    ),
    candidates = matches.slice(0, 100),
    reference = anchors.find((a) => `${a.kind}:${a.id}` === selected);
  return (
    <section aria-label="成果物の参照と保護">
      <GuideButton guide="21-09" label="成果物の保護と整理の使い方" />
      <h5>成果物の参照と保護</h5>
      <p>
        未解決注釈・固定版・進行中の工程が参照する成果物は、保持期限後も整理から保護します。原稿の版と許可範囲の照合は継続します。
      </p>
      {error && <p role="alert">{error}</p>}
      <label>
        参照元を探す
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected("");
          }}
        />
      </label>
      <label>
        参照元
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">注釈・固定版を選択</option>
          {candidates.map((a) => (
            <option key={`${a.kind}:${a.id}`} value={`${a.kind}:${a.id}`}>
              {a.label.slice(0, 120)}
            </option>
          ))}
        </select>
      </label>
      {matches.length > 100 && (
        <p>一致{matches.length}件のうち100件を表示。検索語で絞り込めます。</p>
      )}
      <button
        disabled={busy || !snapshot || !reference}
        onClick={() => reference && void work(() => update(reference, true))}
      >
        参照を登録して保護
      </button>
      <button disabled={busy} onClick={() => void work(refresh)}>
        参照元を再読込
      </button>
      <ul>
        {snapshot?.items
          .filter((r) => r.artifact_id === p.artifactId)
          .map((r) => (
            <li key={`${r.kind}:${r.anchor_id}`}>
              {r.kind === "annotation" ? "注釈" : "固定版"}{" "}
              {r.anchor_id.slice(0, 8)} ·{" "}
              {r.active ? "保護中" : "参照元は解決・解除済み"}
              <button
                disabled={busy}
                onClick={() =>
                  void work(() =>
                    update(
                      {
                        id: r.anchor_id,
                        kind: r.kind,
                        revision: r.anchor_revision,
                        label: "",
                      },
                      false,
                    ),
                  )
                }
              >
                この参照を解除
              </button>
            </li>
          ))}
      </ul>
      {reasons.some((r) => r.kind === "task") && (
        <p>
          進行中の工程からの参照も保持しています。工程の完了・取消後に再判定します。
        </p>
      )}
      <button
        disabled={busy || !snapshot}
        onClick={() =>
          void work(async () => {
            await window.novel.call("artifact.gc", { project_id: p.projectId });
            await refresh();
            await p.collected?.();
          })
        }
      >
        期限を過ぎた未参照成果物を整理
      </button>
    </section>
  );
}
