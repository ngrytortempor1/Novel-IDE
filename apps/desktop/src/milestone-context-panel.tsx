import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";
import { DiffEditor } from "./editor-adapter";
import { MilestoneResearchChanges } from "./milestone-research-changes";

const labels: Record<string, string> = {
  research: "構成・人物関係・時系列・開示",
  metadata: "項目と文書の絞り込み",
  aliases: "人物や用語の別名",
  series: "シリーズ設定の参照版と巻ごとの差分",
  memory: "執筆方針と採否理由",
  pronunciation: "読み方",
  annotations: "注釈",
  goals: "目標と締め切り",
  policy: "作業方針",
};
const label = (key: string) =>
  labels[key] ||
  (key.startsWith("series-base:") ? "参照した共通設定の内容" : key);
type Props = {
  projectId: string;
  milestoneId: string;
  nodes: { id: string; title: string }[];
  prepare: () => Promise<{
    structure_revision: string;
    document_revisions: Record<string, string>;
  }>;
  restore: (params: any) => Promise<void>;
  restoreLabel?: string;
  open: (id: string) => void;
  restored: () => void;
};

export function MilestoneContextPanel(p: Props) {
  const [context, setContext] = useState<any>(),
    [page, setPage] = useState<any>();
  const [section, setSection] = useState(""),
    [offset, setOffset] = useState(0);
  const [impact, setImpact] = useState<any>(),
    [params, setParams] = useState<any>();
  const [selected, setSelected] = useState<string[]>([]),
    [busy, setBusy] = useState(false);
  const [sectionPage, setSectionPage] = useState(0),
    [reviewPage, setReviewPage] = useState(0);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const call = (method: string, args: any = {}) =>
    window.novel.call(method, {
      project_id: p.projectId,
      milestone_id: p.milestoneId,
      ...args,
    });
  useEffect(() => {
    const gen = ++generation.current;
    setContext(undefined);
    setPage(undefined);
    setImpact(undefined);
    setParams(undefined);
    setError("");
    setSelected([]);
    setSection("");
    setOffset(0);
    setSectionPage(0);
    setReviewPage(0);
    void call("milestone.context")
      .then((result) => {
        if (generation.current === gen) setContext(result);
      })
      .catch((e) => {
        if (generation.current === gen) setError(e.message);
      });
    return () => {
      generation.current++;
    };
  }, [p.projectId, p.milestoneId]);
  useEffect(() => {
    if (!section) {
      setPage(undefined);
      return;
    }
    let active = true;
    setPage(undefined);
    void call("milestone.context", { section, offset, limit: 4000 })
      .then((result) => {
        if (active) setPage(result);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [p.projectId, p.milestoneId, section, offset]);
  async function work(action: () => Promise<void>) {
    if (busy) return;
    const gen = generation.current;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e: any) {
      if (gen === generation.current) setError(e.message || String(e));
    } finally {
      if (gen === generation.current) setBusy(false);
    }
  }
  return (
    <section className="writing-card" aria-label="固定版の周辺情報と復元前点検">
      <h4>原稿と一緒に残した情報</h4>
      <GuideButton guide="16-07" label="復元前点検の使い方" />
      {error && <p role="alert">{error}</p>}
      {context?.available === false && (
        <p>
          この旧版には周辺情報の記録がありません。当時の設定を確認できないため、現在の設定と照合してから復元してください。
        </p>
      )}
      {context?.available && (
        <>
          <MilestoneResearchChanges
            key={p.milestoneId}
            projectId={p.projectId}
            milestoneId={p.milestoneId}
            open={p.open}
          />
          <ul>
            {context.sections
              .slice(sectionPage * 50, sectionPage * 50 + 50)
              .map((s: any) => (
                <li key={s.section}>
                  {label(s.section)}：
                  {s.changed ? "現在との差があります" : "同じ内容"}
                  <button
                    disabled={busy}
                    onClick={() => {
                      setSection(s.section);
                      setOffset(0);
                    }}
                  >
                    比較を見る
                  </button>
                </li>
              ))}
          </ul>
          {context.sections.length > 50 && (
            <div>
              <button
                disabled={sectionPage === 0}
                onClick={() => setSectionPage(sectionPage - 1)}
              >
                前の情報
              </button>
              <span>
                {sectionPage * 50 + 1}〜
                {Math.min(context.sections.length, sectionPage * 50 + 50)} /{" "}
                {context.sections.length}件
              </span>
              <button
                disabled={(sectionPage + 1) * 50 >= context.sections.length}
                onClick={() => setSectionPage(sectionPage + 1)}
              >
                次の情報
              </button>
            </div>
          )}
          {page && (
            <>
              <h4>{label(section)} — 保存時と現在</h4>
              <p>
                左が保存時、右が現在です。記録がなかった側は空欄になります。
              </p>
              <DiffEditor
                original={page.captured.text}
                modified={page.current.text}
                language="plaintext"
                height="240px"
                options={{
                  readOnly: true,
                  renderSideBySide: true,
                  wordWrap: "on",
                }}
              />
              <p>{offset + 1}文字目から表示</p>
              <button
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - 4000))}
              >
                前の部分
              </button>
              <button
                disabled={
                  offset + 4000 >=
                  Math.max(page.captured.total, page.current.total)
                }
                onClick={() => setOffset(offset + 4000)}
              >
                続き
              </button>
            </>
          )}
        </>
      )}
      <button
        disabled={busy}
        onClick={() =>
          work(async () => {
            setImpact(undefined);
            setParams(undefined);
            const versions = await p.prepare();
            const result = await call("milestone.preflight");
            setContext({
              available: result.context_available,
              sections: result.context,
            });
            setPage(undefined);
            setSection("");
            setParams({ ...versions, operation_id: crypto.randomUUID() });
            setImpact(result);
            setSelected(result.review_node_ids.slice(0, 10000));
            setReviewPage(0);
          })
        }
      >
        保存して復元の影響を点検
      </button>
      {impact && (
        <>
          <h4>復元前の確認</h4>
          <p>
            本文が変わる文書：
            {impact.documents.filter((d: any) => d.changed).length}
            件。確認が必要な注釈：{impact.affected_annotations.length}件。
          </p>
          {!!impact.removed_nodes.length && (
            <p>
              構成から外れる項目：
              {impact.removed_nodes.map((n: any) => n.title).join("、")}
            </p>
          )}
          <p>
            現在の注釈・構成カード・シリーズ設定は保持します。保存時との違いは、この画面で比較できます。
          </p>
          {!impact.context_available && (
            <p>
              この固定版には当時の周辺情報がなく、設定版の差を確認できません。
            </p>
          )}
          {impact.setting_documents?.some((d: any) => !d.captured) && (
            <p>
              この文書の固定版には、周辺の設定文書の本文を保存していないものがあります。設定文書を含めて比較する場合は、作品全体の固定版を使ってください。
            </p>
          )}
          <p>
            次の文書を、復元後に点検する作業へ追加します。不要なものは外してください。
          </p>
          <p>{selected.length}文書を選択中</p>
          <button
            disabled={busy}
            onClick={() => setSelected(impact.review_node_ids.slice(0, 10000))}
          >
            すべて選択
          </button>
          <button disabled={busy} onClick={() => setSelected([])}>
            選択を外す
          </button>
          {impact.review_node_ids
            .slice(reviewPage * 50, reviewPage * 50 + 50)
            .map((id: string) => (
              <label key={id}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={selected.includes(id)}
                  onChange={(e) =>
                    setSelected((ids) =>
                      e.target.checked
                        ? [...ids, id]
                        : ids.filter((n) => n !== id),
                    )
                  }
                />
                {p.nodes.find((n) => n.id === id)?.title || "復元対象の文書"}
                <button disabled={busy} onClick={() => p.open(id)}>
                  原文を開く
                </button>
              </label>
            ))}
          {impact.review_node_ids.length > 50 && (
            <div>
              <button
                disabled={reviewPage === 0}
                onClick={() => setReviewPage(reviewPage - 1)}
              >
                前の文書
              </button>
              <span>
                {reviewPage * 50 + 1}〜
                {Math.min(impact.review_node_ids.length, reviewPage * 50 + 50)}{" "}
                / {impact.review_node_ids.length}件
              </span>
              <button
                disabled={
                  (reviewPage + 1) * 50 >= impact.review_node_ids.length
                }
                onClick={() => setReviewPage(reviewPage + 1)}
              >
                次の文書
              </button>
            </div>
          )}
          <button
            disabled={busy || !params}
            onClick={() =>
              work(async () => {
                await p.restore({
                  project_id: p.projectId,
                  milestone_id: p.milestoneId,
                  ...params,
                  preflight_revision: impact.revision,
                  recheck_node_ids: selected,
                });
                p.restored();
              })
            }
          >
            {p.restoreLabel || "影響を確認して復元"}
          </button>
        </>
      )}
    </section>
  );
}
