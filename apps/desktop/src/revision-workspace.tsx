import { GuideButton } from "./guide-button";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { japaneseIssues } from "./japanese";
import { countCodePoints } from "./text-metrics";
import { describeError } from "./errors";
import type { WorkbenchDoc } from "./workbench-types";

type Candidate = {
  key: string;
  kind: string;
  nodeId: string;
  basis: string;
  revision: string;
  label: string;
  state?: string;
  uncertain?: boolean;
  start?: number;
  end?: number;
  line?: number;
  proposal?: any;
};
type Decision = { key: string; basis: string; state: string };
const labels: Record<string, string> = {
  annotations: "注釈",
  japanese: "日本語点検",
  ai: "AI・取込差分",
};
function excerpt(text: string, start: number, end: number) {
  let index = 0,
    out = "";
  for (const char of text) {
    if (index >= Math.min(start + 400, end + 100)) break;
    if (index >= Math.max(0, start - 80)) out += char;
    index++;
  }
  return out;
}
export function RevisionWorkspace(p: {
  projectId: string;
  current?: WorkbenchDoc;
  documents: Record<string, WorkbenchDoc>;
  nodes: { id: string; title: string }[];
  aiEnabled: boolean;
  locked: boolean;
  locate(
    id: string,
    range?: { start: number; end: number },
    line?: number,
  ): Promise<void>;
  review(proposal: any): void;
  legacy(): void;
  close(): void;
}) {
  const [tab, setTab] = useState("annotations"),
    [filter, setFilter] = useState("pending");
  const [annotations, setAnnotations] = useState<any>(),
    [proposals, setProposals] = useState<any[]>([]);
  const [decisions, setDecisions] = useState<any>();
  const [japanese, setJapanese] = useState<{
    nodeId: string;
    source: string;
    revision: string;
    hash: string;
    items: ReturnType<typeof japaneseIssues>;
  }>();
  const [selected, setSelected] = useState(""),
    [page, setPage] = useState(0);
  const [context, setContext] = useState(""),
    [stale, setStale] = useState(false),
    [loading, setLoading] = useState(false);
  const [proposalRange, setProposalRange] = useState<{
    start: number;
    end: number;
  }>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [epoch, setEpoch] = useState(0);
  const requests = useRef(0);
  const working = useRef(false);
  useEffect(() => {
    setSelected("");
    setAnnotations(undefined);
    setProposals([]);
    setDecisions(undefined);
    setJapanese(undefined);
    setError("");
  }, [p.projectId]);
  const call = (method: string, params = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }) => {
        if (
          data.project_id === p.projectId &&
          [
            "annotations.changed",
            "document.saved",
            "dependencies.changed",
          ].includes(event)
        ) {
          requests.current++;
          setStale(true);
          setEpoch((v) => v + 1);
        }
      }),
    [p.projectId],
  );
  useEffect(() => {
    let live = true;
    void Promise.all([
      call("annotations.list"),
      call("revision.ui.get"),
      p.aiEnabled ? window.novel.call("ai.proposals", {}) : Promise.resolve([]),
    ])
      .then(([a, d, props]) => {
        if (!live) return;
        if (
          !Array.isArray(d.data.items) ||
          d.data.items.length > 1000 ||
          d.data.items.some(
            (i: any) =>
              typeof i.key !== "string" ||
              typeof i.basis !== "string" ||
              !["pending", "held", "resolved"].includes(i.state),
          )
        )
          throw new Error(
            "推敲の表示記録を確認できません。元の記録は保持しています。",
          );
        setAnnotations(a);
        setDecisions(d);
        setProposals(
          props.filter((item: any) => item.project_id === p.projectId),
        );
      })
      .catch((e) => {
        if (live) setError(describeError(e).message);
      });
    return () => {
      live = false;
    };
  }, [p.projectId, p.aiEnabled, epoch]);
  const rows = useMemo<Candidate[]>(() => {
    if (tab === "annotations")
      return (annotations?.data.items || []).map((a: any) => ({
        key: `annotation:${a.id}`,
        kind: tab,
        nodeId: a.node_id,
        basis: `${a.body_revision}:${a.start}:${a.end}`,
        revision: a.body_revision,
        start: a.start,
        end: a.end,
        label: a.note || a.exact,
        uncertain: a.status === "needs_review",
        state: a.status === "resolved" ? "resolved" : "pending",
      }));
    if (tab === "japanese")
      return (japanese?.items || []).map((issue, i) => ({
        key: `japanese:${japanese!.nodeId}:${issue.rule}:${issue.line}:${i}`,
        kind: tab,
        nodeId: japanese!.nodeId,
        basis: japanese!.hash,
        revision: japanese!.revision,
        label: `${issue.line}行：${issue.message}`,
        line: issue.line,
      }));
    return proposals.map((prop) => ({
      key: `ai:${prop.id}`,
      kind: "ai",
      nodeId: prop.node_id,
      basis: prop.revision,
      revision: prop.revision,
      label: prop.reason || "修正差分",
      proposal: prop,
    }));
  }, [tab, annotations, japanese, proposals]);
  const statusOf = (row: Candidate) =>
    row.state === "resolved"
      ? "resolved"
      : decisions?.data.items.find(
          (d: Decision) => d.key === row.key && d.basis === row.basis,
        )?.state || "pending";
  const filtered = rows.filter(
    (row) => filter === "all" || statusOf(row) === filter,
  );
  const candidate = rows.find((row) => row.key === selected);
  const local = candidate && p.documents[candidate.nodeId];
  const hasChanged =
    candidate?.kind === "japanese" &&
    japanese &&
    p.documents[japanese.nodeId]?.pid === p.projectId &&
    p.documents[japanese.nodeId].content !== japanese.source;
  useEffect(() => {
    const token = ++requests.current;
    setContext("");
    setProposalRange(undefined);
    setStale(false);
    setLoading(!!candidate);
    if (!candidate) return;
    void (async () => {
      const doc =
        local?.pid === p.projectId
          ? local
          : await call("document.read", { node_id: candidate.nodeId });
      const changed =
        candidate.uncertain ||
        (candidate.kind === "japanese"
          ? doc.content !== japanese?.source
          : doc.revision !== candidate.revision || !!doc.dirty);
      let start = candidate.start || 0,
        end = candidate.end || start + 120;
      if (candidate.line) {
        let line = 1,
          offset = 0;
        while (line < candidate.line && offset < doc.content.length)
          if (doc.content[offset++] === "\n") line++;
        start = countCodePoints(doc.content, offset);
        end = start + 120;
      }
      if (candidate.kind === "ai") {
        let offset = 0;
        while (
          offset < candidate.proposal.before.length &&
          candidate.proposal.before[offset] === candidate.proposal.after[offset]
        )
          offset++;
        start = countCodePoints(candidate.proposal.before, offset);
        end = start + 120;
      }
      if (requests.current === token) {
        setContext(excerpt(doc.content, start, end));
        setStale(changed);
        if (candidate.kind === "ai")
          setProposalRange({
            start,
            end: Math.min(end, countCodePoints(doc.content)),
          });
      }
    })()
      .catch((e) => {
        if (requests.current === token) {
          setError(describeError(e).message);
          setStale(true);
        }
      })
      .finally(() => {
        if (requests.current === token) setLoading(false);
      });
    return () => {
      requests.current++;
    };
  }, [
    selected,
    candidate?.basis,
    local?.content,
    local?.revision,
    local?.dirty,
    p.projectId,
  ]);
  const work = async (fn: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const decide = async (state: string) => {
    if (!candidate || stale || hasChanged || loading || p.locked || !decisions)
      return;
    const source =
      candidate.kind === "japanese" && local?.dirty
        ? {}
        : {
            [candidate.nodeId]:
              candidate.kind === "japanese" && local?.pid === p.projectId
                ? local.revision
                : candidate.revision,
          };
    if (candidate.kind === "annotations" && state !== "held") {
      await call("bridge.sources.check", { source_revisions: source });
      setAnnotations(
        await call("annotations.resolve", {
          revision: annotations.revision,
          annotation_id: candidate.key.slice("annotation:".length),
          resolved: state === "resolved",
        }),
      );
    }
    const items = decisions.data.items.filter(
      (d: Decision) => d.key !== candidate.key,
    );
    if (items.length >= 1000)
      throw new Error(
        "推敲の表示記録は1,000件までです。確認済みの記録を整理してください。",
      );
    setDecisions(
      await call("revision.ui.set", {
        revision: decisions.revision,
        source_revisions: source,
        data: {
          schema_version: 1,
          items: [
            ...items,
            { key: candidate.key, basis: candidate.basis, state },
          ],
        },
      }),
    );
  };
  const select = (row: Candidate) => {
    setSelected(row.key);
    // Loading context validates the source. Explicit navigation is performed by the button below.
  };
  return (
    <aside className="revision-workspace writing-panel" aria-label="統合推敲">
      <div className="panel-heading">
        統合推敲
        <GuideButton guide="15-08" label="統合推敲の使い方" />
        <button aria-label="統合推敲を閉じる" onClick={p.close}>
          ×
        </button>
      </div>
      <nav aria-label="推敲候補の種類">
        {Object.entries(labels)
          .filter(([id]) => id !== "ai" || p.aiEnabled)
          .map(([id, label]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                setTab(id);
                setSelected("");
                setPage(0);
              }}
            >
              {label}
            </button>
          ))}
      </nav>
      <label>
        候補の状態
        <select
          aria-label="推敲候補の状態"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
        >
          <option value="pending">未確認</option>
          <option value="held">保留</option>
          <option value="resolved">確認済み・解決済み</option>
          <option value="all">すべて</option>
        </select>
      </label>
      {tab === "japanese" && (
        <>
          <p>
            括弧・約物の規則による候補です。作風に合わせて判断してください。
          </p>
          <button
            disabled={!p.current || busy || p.locked}
            onClick={() =>
              void work(async () => {
                const doc = p.current!;
                const hash = [
                  ...new Uint8Array(
                    await crypto.subtle.digest(
                      "SHA-256",
                      new TextEncoder().encode(doc.content),
                    ),
                  ),
                ]
                  .map((v) => v.toString(16).padStart(2, "0"))
                  .join("");
                setJapanese({
                  nodeId: doc.id,
                  source: doc.content,
                  revision: doc.revision,
                  hash,
                  items: japaneseIssues(doc.content),
                });
                setSelected("");
                setPage(0);
              })
            }
          >
            開いている原稿を点検
          </button>
          {japanese && (
            <small>
              {japanese.items.length}
              件（最大120件）。本文変更後は再点検してください。
            </small>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="revision-candidate-list">
        {filtered.slice(page * 50, page * 50 + 50).map((row) => (
          <button
            key={row.key}
            aria-pressed={selected === row.key}
            onClick={() => select(row)}
          >
            <small>
              {p.nodes.find((n) => n.id === row.nodeId)?.title || "原稿"} ·{" "}
              {labels[row.kind]}
            </small>
            {row.label.slice(0, 300)}
          </button>
        ))}
        {!filtered.length && <p>この条件の候補はありません。</p>}
      </div>
      <nav aria-label="推敲候補のページ">
        <button disabled={!page} onClick={() => setPage(page - 1)}>
          前ページ
        </button>
        {page + 1}
        <button
          disabled={(page + 1) * 50 >= filtered.length}
          onClick={() => setPage(page + 1)}
        >
          次ページ
        </button>
      </nav>
      <nav aria-label="候補を順に確認">
        {[-1, 1].map((delta) => {
          const index =
            filtered.findIndex((row) => row.key === selected) + delta;
          return (
            <button
              key={delta}
              disabled={index < 0 || index >= filtered.length}
              onClick={() => {
                select(filtered[index]);
                setPage(Math.floor(index / 50));
              }}
            >
              {delta < 0 ? "前の候補" : "次の候補"}
            </button>
          );
        })}
      </nav>
      {candidate && (
        <section className="revision-context">
          <h3>本文と前後</h3>
          <pre>
            {context || (loading ? "確認中…" : "本文の範囲を確認してください")}
          </pre>
          {(stale || hasChanged) && (
            <p role="status">
              本文が変わっています。再点検または注釈の位置を再確認してください。
            </p>
          )}
          <button
            disabled={loading || stale || !!hasChanged || p.locked}
            onClick={() =>
              void work(async () => {
                if (candidate.kind === "annotations") {
                  const result = await call("annotations.locate", {
                    annotation_id: candidate.key.slice("annotation:".length),
                  });
                  if (result.status !== "current") {
                    setStale(true);
                    throw new Error(
                      "注釈の位置を執筆管理で再確認してください。",
                    );
                  }
                }
                await p.locate(
                  candidate.nodeId,
                  candidate.start != null && candidate.end != null
                    ? { start: candidate.start, end: candidate.end }
                    : proposalRange,
                  candidate.line,
                );
              })
            }
          >
            本文の位置を確認
          </button>
          {candidate.proposal && (
            <button
              disabled={stale || p.locked || loading}
              onClick={() => p.review(candidate.proposal)}
            >
              既存の差分画面で確認
            </button>
          )}
          <div>
            <button
              disabled={busy || stale || !!hasChanged || loading || p.locked}
              onClick={() => void work(() => decide("held"))}
            >
              保留にする
            </button>
            <button
              disabled={busy || stale || !!hasChanged || loading || p.locked}
              onClick={() => void work(() => decide("resolved"))}
            >
              {candidate.kind === "annotations"
                ? "解決にする"
                : "確認済みにする（本文変更なし）"}
            </button>
            <button
              disabled={busy || stale || !!hasChanged || loading || p.locked}
              onClick={() => void work(() => decide("pending"))}
            >
              未確認に戻す
            </button>
          </div>
          <small>
            規則・注釈・AIの候補を区別します。ここから本文を一括修正しません。
          </small>
        </section>
      )}
      <button disabled={busy} onClick={() => setEpoch((v) => v + 1)}>
        候補と状態を再読込
      </button>
      <button
        disabled={busy || p.locked || !decisions}
        onClick={() =>
          void work(async () => {
            setDecisions(
              await call("revision.ui.set", {
                revision: decisions.revision,
                source_revisions: {},
                data: {
                  schema_version: 1,
                  items: decisions.data.items.filter(
                    (item: Decision) => item.state !== "resolved",
                  ),
                },
              }),
            );
          })
        }
      >
        確認済みの表示記録を整理（本文・注釈は保持）
      </button>
      <button onClick={p.legacy}>
        注釈の追加・位置の再確認・改稿記録を開く
      </button>
    </aside>
  );
}
