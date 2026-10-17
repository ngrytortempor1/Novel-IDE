import { GuideButton } from "./guide-button";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { describeError } from "./errors";
const names: Record<string, string> = {
  annotation: "注釈",
  task: "作業と手順",
  link: "関連付け",
  metadata: "文書の項目",
  memory: "執筆方針の候補",
  snippet: "スニペット",
};
const statuses: Record<string, string> = {
  pending: "確認待ち",
  applied: "登録済み",
  rejected: "見送り",
  interrupted: "中断・要確認",
};
function ProposalText(p: { value: string; label: string }) {
  const [page, setPage] = useState(0);
  const chars = useMemo(() => Array.from(p.value), [p.value]);
  const total = Math.max(1, Math.ceil(chars.length / 4000));
  const currentPage = Math.min(page, total - 1);
  useEffect(() => setPage(0), [p.value]);
  return (
    <div>
      <pre
        aria-label={p.label}
        style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
      >
        {chars.slice(currentPage * 4000, currentPage * 4000 + 4000).join("") ||
          "（なし）"}
      </pre>
      {total > 1 && (
        <nav aria-label={`${p.label}の続き`}>
          <button
            disabled={!currentPage}
            onClick={() => setPage(currentPage - 1)}
          >
            前の部分
          </button>
          <span>
            {currentPage + 1} / {total}
          </span>
          <button
            disabled={currentPage + 1 >= total}
            onClick={() => setPage(currentPage + 1)}
          >
            次の部分
          </button>
        </nav>
      )}
    </div>
  );
}
export function ExtensionProposalsPanel(p: {
  projectId: string;
  locked: boolean;
  open: (id: string) => Promise<any>;
  decide: (method: string, params: any) => Promise<any>;
}) {
  const [list, setList] = useState<any>(),
    [selected, setSelected] = useState<any>(),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false),
    [checked, setChecked] = useState(false),
    [sourcePage, setSourcePage] = useState(0);
  const alive = useRef(true),
    generation = useRef(0),
    working = useRef(false);
  const call = (method: string, args: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...args });
  const refresh = async (offset = 0, revision?: string) => {
    const gen = ++generation.current;
    const result = await call("extension.proposals.list", {
      offset,
      limit: 20,
      ...(revision ? { revision } : {}),
    });
    if (alive.current && gen === generation.current) setList(result);
  };
  useEffect(() => {
    alive.current = true;
    void refresh().catch((e) => {
      if (alive.current) setError(describeError(e).message);
    });
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, [p.projectId]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }: any) => {
        if (
          event === "extension.proposals.changed" &&
          data.project_id === p.projectId &&
          !working.current
        )
          void refresh().catch((e) => {
            if (alive.current) setError(describeError(e).message);
          });
      }),
    [p.projectId],
  );
  const work = async (fn: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      if (alive.current) setError(describeError(e).message);
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const inspect = async (id: string) => {
    const value = await call("extension.proposal.get", { proposal_id: id });
    if (alive.current) {
      setSelected(value);
      setChecked(false);
      setSourcePage(0);
    }
  };
  const decide = async (decision: "apply" | "reject") => {
    if (!selected || !checked) return;
    const result = await p.decide("extension.proposal.decide", {
      project_id: p.projectId,
      proposal_id: selected.proposal.id,
      proposal_digest: selected.digest,
      revision: selected.revision,
      decision,
      approved: true,
    });
    if (!alive.current) return;
    setMessage(
      result.replayed
        ? "この判断は完了済みです。現在の保存内容を保持しました。"
        : decision === "apply"
          ? "確認した内容を登録しました。"
          : "この提案を見送りました。",
    );
    await inspect(selected.proposal.id);
    await refresh();
  };
  return (
    <details className="extension-proposals">
      <summary>拡張から届いた提案を確認</summary>
      <GuideButton guide="27-06" label="拡張提案の確認方法" />
      <p className="muted">
        内容と出典の版を確認して、一件ずつ登録します。執筆方針は候補に追加し、採用は執筆管理で別に決めます。
      </p>
      <button
        disabled={busy || p.locked}
        onClick={() => void work(() => refresh())}
      >
        提案一覧を読み直す
      </button>
      {list?.recovery && (
        <div role="status">
          <p>
            登録途中の提案があります。保存内容を自動で巻き戻さずに、状況を確認できます。
          </p>
          <button
            disabled={busy || p.locked}
            onClick={() => void work(() => inspect(list.recovery.proposal_id))}
          >
            登録途中の提案を開く
          </button>
        </div>
      )}
      {list?.items?.map((item: any) => (
        <div key={item.id} className="plugin-card">
          <strong>
            {names[item.kind]} · {statuses[item.status]}
          </strong>
          <small>{item.plugin_id}</small>
          <p>{item.reason}</p>
          <button
            disabled={busy || p.locked}
            onClick={() => void work(() => inspect(item.id))}
          >
            内容と出典を確認
          </button>
        </div>
      ))}
      {list?.items?.length === 0 && <p>提案はまだありません。</p>}
      {list?.total > 20 && (
        <nav aria-label="拡張提案のページ">
          <button
            disabled={busy || p.locked || !list.offset}
            onClick={() =>
              void work(() =>
                refresh(Math.max(0, list.offset - 20), list.revision),
              )
            }
          >
            前の提案
          </button>
          <span>
            {Math.floor(list.offset / 20) + 1} / {Math.ceil(list.total / 20)}
          </span>
          <button
            disabled={busy || p.locked || list.next_offset === null}
            onClick={() =>
              void work(() => refresh(list.next_offset, list.revision))
            }
          >
            次の提案
          </button>
        </nav>
      )}
      {selected && (
        <section key={selected.digest}>
          <h3>
            {names[selected.proposal.kind]}の提案 · {statuses[selected.status]}
          </h3>
          <p>
            {selected.proposal.plugin_id} / {selected.proposal.plugin_version} /{" "}
            {selected.proposal.publisher}
          </p>
          <p>{selected.proposal.reason}</p>
          {selected.proposal.preview.map((change: any, index: number) => (
            <section key={index}>
              <h4>{change.label}</h4>
              <details>
                <summary>変更前</summary>
                <ProposalText
                  key={`${selected.digest}:${index}:before`}
                  label={`${change.label}の変更前`}
                  value={change.before}
                />
              </details>
              <ProposalText
                key={`${selected.digest}:${index}:after`}
                label={`${change.label}の提案`}
                value={change.after}
              />
            </section>
          ))}
          <h4>根拠の文書と保存版（{selected.proposal.sources.length}件）</h4>
          {selected.proposal.sources
            .slice(sourcePage * 20, sourcePage * 20 + 20)
            .map((source: any) => (
              <div key={source.node_id}>
                <button
                  disabled={busy || p.locked}
                  onClick={() =>
                    void work(async () => {
                      await p.open(source.node_id);
                    })
                  }
                >
                  {source.title}
                </button>
                <small>入力版 {source.revision.slice(0, 12)}</small>
              </div>
            ))}
          {selected.proposal.sources.length > 20 && (
            <nav aria-label="提案の出典ページ">
              <button
                disabled={busy || !sourcePage}
                onClick={() => setSourcePage(sourcePage - 1)}
              >
                前の出典
              </button>
              <span>
                {sourcePage + 1} /{" "}
                {Math.ceil(selected.proposal.sources.length / 20)}
              </span>
              <button
                disabled={
                  busy ||
                  (sourcePage + 1) * 20 >= selected.proposal.sources.length
                }
                onClick={() => setSourcePage(sourcePage + 1)}
              >
                次の出典
              </button>
            </nav>
          )}
          {!selected.proposal.sources.length && (
            <p className="muted">
              文書の出典はありません。提案の内容自体を確認してください。
            </p>
          )}
          {(selected.status === "pending" ||
            selected.recovery?.proposal_id === selected.proposal.id) && (
            <label className="checkbox">
              <input
                disabled={busy || p.locked}
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              提案の内容と出典を確認しました
            </label>
          )}
          {selected.status === "pending" && (
            <>
              <button
                disabled={busy || p.locked || !checked || !!selected.recovery}
                onClick={() => void work(() => decide("apply"))}
              >
                確認した一件を登録
              </button>
              <button
                disabled={busy || p.locked || !checked || !!selected.recovery}
                onClick={() => void work(() => decide("reject"))}
              >
                この提案を見送る
              </button>
            </>
          )}
          {selected.recovery?.proposal_id === selected.proposal.id && (
            <div>
              <p>
                登録が終わったか確定できない場合も、現在の保存内容を保持できます。中断した提案は自動で再登録しません。
              </p>
              <small>
                登録前{" "}
                {selected.recovery.before_revision.slice(0, 12) || "未作成"} /
                登録予定 {selected.recovery.after_revision.slice(0, 12)} / 現在{" "}
                {selected.recovery.current_revision.slice(0, 12) || "未作成"}
              </small>
              <button
                disabled={busy || p.locked || !checked}
                onClick={() =>
                  void work(async () => {
                    await p.decide("extension.proposal.interrupt", {
                      project_id: p.projectId,
                      proposal_id: selected.proposal.id,
                      proposal_digest: selected.digest,
                      current_revision: selected.recovery.current_revision,
                      approved: true,
                    });
                    await inspect(selected.proposal.id);
                    await refresh();
                  })
                }
              >
                現在の保存内容を保持して中断
              </button>
            </div>
          )}
        </section>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
