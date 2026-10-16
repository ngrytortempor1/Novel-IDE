import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

function Report(p: { report: any; open: (id: string) => void }) {
  const [page, setPage] = useState(0);
  const r = p.report;
  const before = Array.from(r.change.before as string),
    after = Array.from(r.change.after as string);
  const pages = Math.max(
    1,
    Math.ceil(Math.max(before.length, after.length) / 2000),
  );
  return (
    <section className="writing-card" aria-label="根拠付き比較票">
      <h4>
        {r.title} · {r.milestone_name}からの改稿
      </h4>
      <p>
        比較元：<code>{r.before_revision}</code>
        <br />
        比較先：<code>{r.after_revision}</code>
      </p>
      <p>
        変更を囲む範囲（コードポイント） {r.change.start}–{r.change.before_end}{" "}
        → {r.change.start}–{r.change.after_end}
        。範囲内に変わらない文字が含まれる場合があります。
      </p>
      <p>変更前</p>
      <pre style={{ whiteSpace: "pre-wrap" }}>
        {before.slice(page * 2000, (page + 1) * 2000).join("") || "（空）"}
      </pre>
      <p>変更後</p>
      <pre style={{ whiteSpace: "pre-wrap" }}>
        {after.slice(page * 2000, (page + 1) * 2000).join("") || "（空）"}
      </pre>
      <button disabled={!page} onClick={() => setPage(page - 1)}>
        前の部分
      </button>
      <span>
        {" "}
        {page + 1}/{pages}{" "}
      </span>
      <button disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
        次の部分
      </button>
      <p>採用理由：{r.reason}</p>
      <h5>影響する設定</h5>
      {r.settings.length === 0 && <p>指定なし</p>}
      {r.settings.map((s: any) => (
        <section key={s.node_id}>
          <button onClick={() => p.open(s.node_id)}>
            {s.title}の現在の原文を開く
          </button>
          <p>
            記録時の版：<code>{s.revision}</code>
            {s.excerpt_only ? "（冒頭2048文字の抜粋）" : ""}
          </p>
          <blockquote>{s.excerpt}</blockquote>
        </section>
      ))}
      <h5>根拠の注釈</h5>
      {r.evidence.length === 0 && <p>指定なし</p>}
      {r.evidence.map((a: any) => (
        <section key={a.id}>
          <blockquote>{a.exact}</blockquote>
          <p>{a.note}</p>
          <small>
            注釈 {a.id} · 本文版 {a.body_revision} · 位置 {a.start}–{a.end}
          </small>
        </section>
      ))}
      {r.id && (
        <p>
          保存した比較票です。現在の原稿・設定がこの版のままであることは意味しません。
        </p>
      )}
    </section>
  );
}

export function RevisionReportPanel(p: {
  projectId: string;
  comparison: any;
  currentId: string;
  nodes: { id: string; title: string; kind: string }[];
  save: () => Promise<boolean>;
  open: (id: string) => void;
  saved: () => void;
}) {
  const [reason, setReason] = useState("");
  const [settings, setSettings] = useState<string[]>([]),
    [selected, setSelected] = useState<string[]>([]);
  const [annotations, setAnnotations] = useState<any[]>([]),
    [prepared, setPrepared] = useState<any>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const scope = useRef(0),
    working = useRef(false),
    request = useRef<any>(undefined);
  const call = (method: string, params: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  function invalidate() {
    setPrepared(undefined);
    request.current = undefined;
  }
  useEffect(() => {
    const epoch = ++scope.current;
    void call("annotations.list")
      .then((s) => {
        if (epoch === scope.current)
          setAnnotations(
            s.data.items.filter(
              (a: any) =>
                a.node_id === p.currentId &&
                [p.comparison.old.revision, p.comparison.now.revision].includes(
                  a.body_revision,
                ),
            ),
          );
      })
      .catch((e) => {
        if (epoch === scope.current) setError(e.message);
      });
    const off = window.novel.onEvent(({ event, data }) => {
      if (
        data.project_id === p.projectId &&
        [
          "document.saved",
          "annotations.changed",
          "project.changed",
          "dependencies.changed",
        ].includes(event)
      ) {
        invalidate();
        setError(
          "参照した記録が更新されました。比較と比較票を開き直してください。",
        );
      }
    });
    return () => {
      scope.current++;
      off();
    };
  }, [p.projectId, p.currentId, p.comparison]);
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
  return (
    <section aria-label="比較票を作成">
      <h3>根拠付き比較票を作成</h3>
      <GuideButton guide="15-10" label="比較票の作成方法" />
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <label>
          採用理由
          <textarea
            value={reason}
            maxLength={16384}
            onChange={(e) => {
              setReason(e.target.value);
              invalidate();
            }}
          />
        </label>
        <label>
          影響する設定（最大32文書）
          <select
            multiple
            value={settings}
            onChange={(e) => {
              setSettings(Array.from(e.target.selectedOptions, (o) => o.value));
              invalidate();
            }}
          >
            {p.nodes
              .filter((n) =>
                ["character", "world", "term", "note", "location"].includes(
                  n.kind,
                ),
              )
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title}
                </option>
              ))}
          </select>
        </label>
        <label>
          根拠の注釈（最大32件）
          <select
            multiple
            value={selected}
            onChange={(e) => {
              setSelected(Array.from(e.target.selectedOptions, (o) => o.value));
              invalidate();
            }}
          >
            {annotations.map((a) => (
              <option key={a.id} value={a.id}>
                {a.note.slice(0, 100)} · {a.exact.slice(0, 60)}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={
            !reason.trim() || settings.length > 32 || selected.length > 32
          }
          onClick={() =>
            void work(async () => {
              invalidate();
              const epoch = scope.current;
              if (!(await p.save()))
                throw Error("原稿の保存を確認してください");
              if (epoch !== scope.current) return;
              const params = {
                node_id: p.currentId,
                milestone_id: p.comparison.m.id,
                milestone_revision: p.comparison.m.revision,
                body_revision: p.comparison.now.revision,
                reason,
                setting_ids: settings,
                annotation_ids: selected,
              };
              const result = await call("revision.report.preview", params);
              if (epoch !== scope.current) return;
              request.current = {
                ...params,
                report_id: crypto.randomUUID(),
                preview_digest: result.digest,
              };
              setPrepared(result.data);
            })
          }
        >
          比較票の内容を確認
        </button>
        {prepared && (
          <>
            <Report report={prepared} open={p.open} />
            <button
              onClick={() =>
                void work(async () => {
                  const params = request.current;
                  if (!params) throw Error("比較票を再確認してください");
                  const epoch = scope.current;
                  await call("revision.report.save", params);
                  if (epoch !== scope.current) return;
                  invalidate();
                  setReason("");
                  p.saved();
                })
              }
            >
              確認した比較票を保存
            </button>
          </>
        )}
      </fieldset>
    </section>
  );
}

export function RevisionReportArchive(p: {
  projectId: string;
  refreshKey: number;
  open: (id: string) => void;
}) {
  const [rows, setRows] = useState<any[]>([]),
    [report, setReport] = useState<any>();
  const [error, setError] = useState(""),
    [offset, setOffset] = useState(0);
  const generation = useRef(0);
  useEffect(() => {
    const gen = ++generation.current;
    setReport(undefined);
    setError("");
    setRows([]);
    setOffset(0);
    void window.novel
      .call("revision.report.list", { project_id: p.projectId })
      .then((r) => {
        if (gen === generation.current) setRows(r);
      })
      .catch((e) => {
        if (gen === generation.current) setError(e.message);
      });
    return () => {
      generation.current++;
    };
  }, [p.projectId, p.refreshKey]);
  return (
    <section aria-label="保存した比較票">
      <h3>保存した比較票</h3>
      <GuideButton guide="15-11" label="比較票の読み方" />
      {error && <p role="alert">{error}</p>}
      {rows.slice(offset, offset + 20).map((r) => (
        <button
          key={r.id}
          onClick={() => {
            const gen = ++generation.current;
            setReport(undefined);
            setError("");
            void window.novel
              .call("revision.report.read", {
                project_id: p.projectId,
                report_id: r.id,
              })
              .then((value) => {
                if (gen === generation.current) setReport(value);
              })
              .catch((e) => {
                if (gen === generation.current) setError(e.message);
              });
          }}
        >
          {r.title} · {new Date(r.created_at).toLocaleString("ja-JP")}
        </button>
      ))}
      <button
        disabled={!offset}
        onClick={() => setOffset(Math.max(0, offset - 20))}
      >
        比較票の前ページ
      </button>
      <button
        disabled={offset + 20 >= rows.length}
        onClick={() => setOffset(offset + 20)}
      >
        比較票の次ページ
      </button>
      {report && (
        <>
          <Report key={report.id} report={report} open={p.open} />
          <button onClick={() => setReport(undefined)}>比較票を閉じる</button>
        </>
      )}
    </section>
  );
}
