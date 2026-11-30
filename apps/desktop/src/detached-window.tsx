import React, { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, FileText, FolderTree, RefreshCw, StickyNote } from "lucide-react";
import {
  MarkdownProse,
  renderNavigableManuscript,
} from "./manuscript-preview";
import { ScratchpadView } from "./floating-windows";
import type { ScratchpadNote, UIThemeStyle } from "./ui-themes";
import type { WorkbenchNode } from "./workbench-types";

type DetachedSnapshot = {
  theme?: "dark" | "light";
  uiStyle?: UIThemeStyle;
  density?: string;
  reduceMotion?: boolean;
  customStyles?: string;
  uiScale?: number;
  fontSize?: number;
  projectId?: string;
  projectName?: string;
  activeId?: string;
  activeTitle?: string;
  activePath?: string;
  activeContent?: string;
  nodes?: WorkbenchNode[];
  docsById?: Record<string, { title: string; content: string }>;
  scratchpad?: ScratchpadNote[];
};

const OUTLINE_KIND_LABELS: Record<string, string> = {
  part: "部",
  chapter: "章",
  scene: "場面",
  folder: "フォルダ",
  character: "人物",
  world: "世界観",
  worldbuilding: "世界観",
  term: "用語",
  note: "メモ",
  reference: "資料",
};

const api = window.novel;

export function DetachedWindowApp() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const kind = params.get("kind") || "preview";
  const initialNode = params.get("node") || "";
  const rawDir = params.get("direction");
  const initialDir: "horizontal" | "vertical" | "mobile" =
    rawDir === "vertical"
      ? "vertical"
      : rawDir === "mobile"
        ? "mobile"
        : "horizontal";

  const [snapshot, setSnapshot] = useState<DetachedSnapshot>({});
  const [direction, setDirection] = useState<
    "horizontal" | "vertical" | "mobile"
  >(initialDir);
  const [previewSize, setPreviewSize] = useState<number>(17);
  const manualPreviewSizeRef = useRef(false);
  const [selectedRefId, setSelectedRefId] = useState<string>(initialNode);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("メイン画面とリアルタイム同期中");

  useEffect(() => {
    void api
      .detachedAction?.("snapshot", {})
      .then((data: DetachedSnapshot) => {
        if (data && typeof data === "object") setSnapshot(data);
      })
      .catch(() => {});
    return api.onEvent((message: any) => {
      if (message?.event === "detached:sync" && message.data) {
        setSnapshot(message.data);
      }
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = snapshot.theme || "dark";
    document.documentElement.dataset.uiStyle = snapshot.uiStyle || "atelier";
    document.documentElement.dataset.density =
      snapshot.density || "comfortable";
    document.documentElement.dataset.reduceMotion = String(
      !!snapshot.reduceMotion,
    );
    if (typeof snapshot.uiScale === "number") {
      api.setZoomFactor?.(snapshot.uiScale / 100);
    }
    if (typeof snapshot.fontSize === "number" && kind === "preview" && !manualPreviewSizeRef.current) {
      setPreviewSize(snapshot.fontSize);
    }
  }, [
    snapshot.theme,
    snapshot.uiStyle,
    snapshot.density,
    snapshot.reduceMotion,
    snapshot.uiScale,
    snapshot.fontSize,
    kind,
  ]);

  const nodes = snapshot.nodes || [];
  const readableNodes = useMemo(
    () => nodes.filter((n) => n.kind !== "folder" && n.kind !== "chapter"),
    [nodes],
  );
  const effectiveRefId =
    selectedRefId ||
    readableNodes.find((n) => n.id !== snapshot.activeId)?.id ||
    readableNodes[0]?.id ||
    "";
  const refEntry = effectiveRefId
    ? snapshot.docsById?.[effectiveRefId]
    : undefined;

  useEffect(() => {
    if (kind === "reference" && effectiveRefId && !refEntry) {
      void api
        .detachedAction?.("requestReference", { node_id: effectiveRefId })
        .catch(() => {});
    }
  }, [kind, effectiveRefId, refEntry]);

  const previewHtml = useMemo(() => {
    if (kind !== "preview" || !snapshot.activeContent) return "";
    return renderNavigableManuscript(
      snapshot.activeContent,
      snapshot.projectId || "",
      snapshot.activePath || "",
    );
  }, [kind, snapshot.activeContent, snapshot.projectId, snapshot.activePath]);

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        (n.memo || "").toLowerCase().includes(q),
    );
  }, [nodes, query]);

  return (
    <div className="detached-shell" data-detached-kind={kind}>
      {snapshot.customStyles && (
        <style data-ui-customization>{snapshot.customStyles}</style>
      )}
      <header className="detached-header">
        <div className="detached-title-group">
          {kind === "preview" && <BookOpen size={15} aria-hidden="true" />}
          {kind === "reference" && <FileText size={15} aria-hidden="true" />}
          {kind === "scratchpad" && <StickyNote size={15} aria-hidden="true" />}
          {kind === "outline" && <FolderTree size={15} aria-hidden="true" />}
          <strong>
            {snapshot.projectName ? `${snapshot.projectName} · ` : ""}
            {kind === "preview"
              ? `縦横プレビュー（${snapshot.activeTitle || "未選択"}）`
              : kind === "reference"
                ? "別ウィンドウ資料"
                : kind === "scratchpad"
                  ? "別ウィンドウ一時メモ"
                  : "章・シーン一覧"}
          </strong>
        </div>
        <div className="detached-actions">
          <span className="detached-sync-badge">
            <RefreshCw size={11} />
            {status}
          </span>
        </div>
      </header>

      <main className="detached-body">
        {kind === "preview" && (
          <div className="detached-preview">
            <div className="detached-toolbar">
              <label>
                書字方向
                <select
                  aria-label="書字方向"
                  value={direction}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDirection(
                      v === "vertical"
                        ? "vertical"
                        : v === "mobile"
                          ? "mobile"
                          : "horizontal",
                    );
                  }}
                >
                  <option value="horizontal">横書き</option>
                  <option value="vertical">縦書き</option>
                  <option value="mobile">スマホ幅（約20字）</option>
                </select>
              </label>
              <label>
                文字サイズ
                <input
                  type="number"
                  min={12}
                  max={32}
                  value={previewSize}
                  onChange={(e) => {
                    manualPreviewSizeRef.current = true;
                    setPreviewSize(
                      Math.max(12, Math.min(32, Number(e.target.value) || 16)),
                    );
                  }}
                />
              </label>
              <span className="muted">段落クリックでメイン画面を該当行へ移動</span>
            </div>
            <div
              className="reading-preview-content"
              data-direction={direction}
              style={{ fontSize: previewSize }}
              onClick={(e) => {
                const block = (e.target as HTMLElement).closest<HTMLElement>(
                  "[data-source-line]",
                );
                if (!block) return;
                const line = Number(block.dataset.sourceLine);
                void api
                  .detachedAction?.("jumpLine", { line })
                  .then(() => setStatus(`${line}行目へ移動`))
                  .catch(() => {});
              }}
            >
              {previewHtml ? (
                <MarkdownProse html={previewHtml} />
              ) : (
                <p className="muted detached-empty">
                  メイン画面で原稿を開くとここにリアルタイム表示されます。
                </p>
              )}
            </div>
          </div>
        )}

        {kind === "reference" && (
          <div className="detached-reference">
            <div className="detached-toolbar">
              <select
                aria-label="資料を選択"
                value={effectiveRefId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedRefId(id);
                  void api
                    .detachedAction?.("requestReference", { node_id: id })
                    .catch(() => {});
                }}
              >
                {readableNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>
              {effectiveRefId && (
                <button
                  type="button"
                  onClick={() =>
                    void api
                      .detachedAction?.("openNode", { node_id: effectiveRefId })
                      .catch(() => {})
                  }
                >
                  メイン画面で編集
                </button>
              )}
            </div>
            <div className="detached-reference-body">
              {refEntry ? (
                <pre>{refEntry.content}</pre>
              ) : effectiveRefId ? (
                <div className="floating-reference-empty">
                  <p className="muted">
                    メイン画面で一度開くか「読み込みを要求」を押すと表示されます。
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void api
                        .detachedAction?.("requestReference", {
                          node_id: effectiveRefId,
                        })
                        .catch(() => {})
                    }
                  >
                    読み込みを要求
                  </button>
                </div>
              ) : (
                <p className="muted">表示できる文書がありません。</p>
              )}
            </div>
          </div>
        )}

        {kind === "scratchpad" && (
          <ScratchpadView
            notes={snapshot.scratchpad || []}
            change={(notes) => {
              setSnapshot((prev) => ({ ...prev, scratchpad: notes }));
              void api
                .detachedAction?.("updateScratchpad", { notes })
                .then(() => setStatus("メモを同期しました"))
                .catch(() => {});
            }}
            onInsert={
              snapshot.activeId
                ? (text) =>
                    void api
                      .detachedAction?.("insertText", { text })
                      .then(() => setStatus("メイン本文へ挿入しました"))
                      .catch(() => {})
                : undefined
            }
          />
        )}

        {kind === "outline" && (
          <div className="detached-outline">
            <div className="detached-toolbar">
              <input
                type="search"
                aria-label="アウトラインを検索"
                value={query}
                placeholder="シーン名・メモを絞り込む…"
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="floating-outline">
              {filteredNodes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className={`floating-outline-item${snapshot.activeId === n.id ? " active" : ""}`}
                  disabled={n.kind === "folder"}
                  onClick={() =>
                    void api
                      .detachedAction?.("openNode", { node_id: n.id })
                      .catch(() => {})
                  }
                >
                  <span className="floating-outline-kind">
                    {OUTLINE_KIND_LABELS[n.kind] || n.kind}
                  </span>
                  <span className="floating-outline-title">{n.title}</span>
                  {n.status && (
                    <span className="floating-outline-status">{n.status}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
