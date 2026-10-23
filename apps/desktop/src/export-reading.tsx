import { GuideButton } from "./guide-button";
import React, { useEffect, useMemo, useState } from "react";
import { MarkdownProse, renderNavigableManuscript } from "./manuscript-preview";
type Request = {
  project_id: string;
  node_ids: string[];
  selection_order: boolean;
  range?: any;
};
export type ExportReadingRequest = {
  request: Request;
  preset: any;
  created: number;
};

function useIndex(request: Request) {
  const [index, setIndex] = useState<any>(),
    [error, setError] = useState("");
  const [epoch, setEpoch] = useState(0);
  const key = JSON.stringify(request);
  const [loadedKey, setLoadedKey] = useState("");
  useEffect(() => {
    let live = true;
    setIndex(undefined);
    setError("");
    void window.novel
      .call("export.preview", request)
      .then((value) => {
        if (live) {
          setIndex(value);
          setLoadedKey(key);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [key, epoch]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }: any) => {
        if (
          data.project_id === request.project_id &&
          ["document.saved", "project.changed"].includes(event)
        )
          setEpoch((n) => n + 1);
      }),
    [request.project_id],
  );
  return { index: loadedKey === key ? index : undefined, error };
}
export function ExportReading(p: {
  value: ExportReadingRequest;
  dirtyIds: string[];
  close(): void;
  pdf?(): void;
}) {
  const { request, preset } = p.value;
  const { index, error } = useIndex(request);
  const [page, setPage] = useState(0),
    [content, setContent] = useState(""),
    [readError, setReadError] = useState("");
  const totalChunks = useMemo(
    () =>
      (index?.documents || []).reduce(
        (sum: number, d: any) => sum + Math.ceil((d.end - d.start) / 4096),
        0,
      ),
    [index],
  );
  const current = useMemo(() => {
    let offset = Math.min(page, Math.max(0, totalChunks - 1));
    for (const d of index?.documents || []) {
      const count = Math.ceil((d.end - d.start) / 4096);
      if (offset < count)
        return {
          ...d,
          start: d.start + offset * 4096,
          end: Math.min(d.end, d.start + (offset + 1) * 4096),
        };
      offset -= count;
    }
  }, [index, page, totalChunks]);
  const currentPage = Math.min(page, Math.max(0, totalChunks - 1));
  useEffect(() => setPage(0), [JSON.stringify(request)]);
  useEffect(() => {
    let live = true;
    setContent("");
    setReadError("");
    if (current)
      void window.novel
        .call("document.read_range", {
          project_id: request.project_id,
          node_id: current.node_id,
          revision: current.revision,
          start: current.start,
          end: current.end,
        })
        .then((d) => {
          if (live) setContent(d.content);
        })
        .catch((e) => {
          if (live) setReadError(e.message);
        });
    return () => {
      live = false;
    };
  }, [current, request.project_id]);
  const html = useMemo(
    () =>
      current
        ? renderNavigableManuscript(content, request.project_id, current.path)
        : "",
    [content, current, request.project_id],
  );
  return (
    <aside
      className="markdown-preview reading-preview export-reading"
      aria-label="出力対象の簡易確認"
    >
      <div className="panel-heading">
        出力対象の簡易確認
        <GuideButton guide="25-12" label="出力前通読の使い方" />
        <button onClick={p.close} aria-label="出力確認を閉じる">
          ×
        </button>
      </div>
      <p>
        対象：{index?.documents.map((d: any) => d.title).join("、") || "読込中"}
        。保存済み本文を4096文字ずつ確認します。
      </p>
      <p>
        プリセット：{preset.name || preset.id}／
        {preset.writing_mode === "vertical" ? "縦書き" : "横書き"}／
        {preset.font} {preset.font_size}pt
      </p>
      <p>
        簡易表示は禁則・改ページ・余白・表紙を再現しません。PDFを生成して確認してください。
      </p>
      {p.dirtyIds.some((id) =>
        index?.documents.some((d: any) => d.node_id === id),
      ) && (
        <p role="status">
          未保存の編集があります。簡易表示は保存済み本文です。
        </p>
      )}
      {(error || readError) && <p role="alert">{error || readError}</p>}
      <nav>
        <button
          disabled={!currentPage}
          onClick={() => setPage(Math.max(0, currentPage - 1))}
        >
          前の範囲
        </button>
        {Math.min(currentPage + 1, totalChunks)}/{totalChunks}：{current?.title}
        <button
          disabled={currentPage + 1 >= totalChunks}
          onClick={() => setPage(currentPage + 1)}
        >
          次の範囲
        </button>
        {p.pdf && <button onClick={p.pdf}>同じ対象・設定でPDFを生成して確認</button>}
      </nav>
      <div
        className="reading-preview-content"
        data-direction={preset.writing_mode || "horizontal"}
        style={{
          fontFamily: preset.font,
          fontSize: `${preset.font_size || 11}pt`,
        }}
      >
        <MarkdownProse html={html} />
      </div>
    </aside>
  );
}
export function GeneratedExportInfo(p: { job: any; dirtyIds: string[] }) {
  const { job } = p;
  const { index, error } = useIndex({
    project_id: job.project_id,
    node_ids: job.node_ids || [],
    selection_order: !!job.selection_order,
    ...(job.range && { range: job.range }),
  });
  const changed =
    index &&
    (index.structure_revision !== job.structure_revision ||
      index.documents.some(
        (d: any) => job.source_revisions?.[d.node_id] !== d.revision,
      ));
  return (
    <section aria-label="生成物の対象と版">
      <GuideButton guide="25-16" label="生成物の版の確認方法" />
      <p>
        {new Date(job.created_at).toLocaleString("ja-JP")}生成／
        {job.preset?.name || "標準"}／
        {job.preset?.writing_mode === "vertical" ? "縦書き" : "横書き"}
      </p>
      <p>
        対象：{Object.keys(job.source_revisions || {}).length}
        文書。生成時の本文版を記録しています。
      </p>
      {!index && !error && (
        <p role="status">生成時の版と現在の保存版を照合中…</p>
      )}
      {(error ||
        changed ||
        p.dirtyIds.some((id) => job.source_revisions?.[id])) && (
        <p role="status">
          生成後に原稿が変更されています。または現在版を確認できません。出力設定から再生成してください。
        </p>
      )}
    </section>
  );
}
