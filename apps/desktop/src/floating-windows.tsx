import React, { useMemo, useRef, useState } from "react";
import {
  ExternalLink,
  Minus,
  Pin,
  PinOff,
  Plus,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { MarkdownProse } from "./manuscript-preview";
import type {
  FloatingWindowKind,
  FloatingWindowSpec,
  ScratchpadNote,
} from "./ui-themes";
import type { WorkbenchDoc, WorkbenchNode } from "./workbench-types";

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

export function ScratchpadView(p: {
  notes: ScratchpadNote[];
  change(next: ScratchpadNote[]): void;
  onInsert?(text: string): void;
}) {
  const [selectedId, setSelectedId] = useState<string>(
    () => p.notes[0]?.id || "",
  );
  const current =
    p.notes.find((n) => n.id === selectedId) || p.notes[0] || null;

  const addNote = () => {
    const note: ScratchpadNote = {
      id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      title: `メモ ${p.notes.length + 1}`,
      body: "",
      updatedAt: Date.now(),
    };
    p.change([note, ...p.notes].slice(0, 30));
    setSelectedId(note.id);
  };

  const updateCurrent = (patch: Partial<ScratchpadNote>) => {
    if (!current) return;
    p.change(
      p.notes.map((n) =>
        n.id === current.id
          ? { ...n, ...patch, updatedAt: Date.now() }
          : n,
      ),
    );
  };

  const removeCurrent = () => {
    if (!current) return;
    const remaining = p.notes.filter((n) => n.id !== current.id);
    p.change(remaining);
    setSelectedId(remaining[0]?.id || "");
  };

  return (
    <div className="scratchpad-panel">
      <div className="scratchpad-tabs">
        <div className="scratchpad-tab-list" role="tablist" aria-label="一時メモ一覧">
          {p.notes.map((n) => (
            <button
              key={n.id}
              type="button"
              role="tab"
              aria-selected={current?.id === n.id}
              className={current?.id === n.id ? "active" : ""}
              onClick={() => setSelectedId(n.id)}
            >
              {n.title || "無題メモ"}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="scratchpad-add-btn"
          title="新しいメモを追加"
          aria-label="新しいメモを追加"
          onClick={addNote}
        >
          <Plus size={13} />
          追加
        </button>
      </div>
      {current ? (
        <div className="scratchpad-editor">
          <div className="scratchpad-editor-head">
            <input
              type="text"
              aria-label="メモのタイトル"
              value={current.title}
              maxLength={120}
              placeholder="メモの題名（セリフ案・設定・ボツ段落など）"
              onChange={(e) => updateCurrent({ title: e.target.value })}
            />
            {p.onInsert && (
              <button
                type="button"
                disabled={!current.body.trim()}
                title="現在のメモ内容をカーソル位置に挿入"
                onClick={() => p.onInsert?.(current.body)}
              >
                本文へ挿入
              </button>
            )}
            <button
              type="button"
              aria-label="このメモを削除"
              title="削除"
              onClick={removeCurrent}
            >
              <Trash2 size={13} />
            </button>
          </div>
          <textarea
            aria-label="メモ本文"
            value={current.body}
            placeholder="思いついたセリフ、削った段落、設定メモなどを気軽に置いておけます。"
            onChange={(e) => updateCurrent({ body: e.target.value })}
          />
          <div className="scratchpad-meta">
            <span>{current.body.replace(/\s+/g, "").length} 字</span>
          </div>
        </div>
      ) : (
        <div className="scratchpad-empty">
          <StickyNote size={22} aria-hidden="true" />
          <p className="muted">
            思いついたセリフや削除した段落を退避できる一時メモです。
          </p>
          <button type="button" className="primary" onClick={addNote}>
            最初のメモを作成
          </button>
        </div>
      )}
    </div>
  );
}

export function FloatingWindowsLayer(p: {
  windows: FloatingWindowSpec[];
  containerRef: React.RefObject<HTMLElement | null>;
  docs: Record<string, WorkbenchDoc>;
  nodes: WorkbenchNode[];
  activeDoc?: WorkbenchDoc;
  previewHtml: string;
  previewUpdating: boolean;
  fontSize: number;
  defaultDirection?: "horizontal" | "vertical";
  scratchpad: ScratchpadNote[];
  onChangeWindows(next: FloatingWindowSpec[]): void;
  onChangeScratchpad(next: ScratchpadNote[]): void;
  onOpenNode(nodeId: string, line?: number): void;
  onLoadReference?(nodeId: string): void;
  onInsertText(text: string): void;
  onDetach(kind: FloatingWindowKind, nodeId?: string): void;
}) {
  const dragRef = useRef<{
    id: string;
    mode: "move" | "resize";
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    maxW: number;
    maxH: number;
  } | null>(null);
  const [previewDirections, setPreviewDirections] = useState<
    Record<string, "horizontal" | "vertical">
  >({});

  const readableNodes = useMemo(
    () => p.nodes.filter((n) => n.kind !== "folder" && n.kind !== "chapter"),
    [p.nodes],
  );

  if (!p.windows.length) return null;

  const bringToFront = (id: string) => {
    const maxZ = p.windows.reduce((acc, w) => Math.max(acc, w.z), 10);
    const target = p.windows.find((w) => w.id === id);
    if (!target || target.z === maxZ) return;
    p.onChangeWindows(
      p.windows.map((w) => (w.id === id ? { ...w, z: maxZ + 1 } : w)),
    );
  };

  const patchWindow = (id: string, patch: Partial<FloatingWindowSpec>) => {
    p.onChangeWindows(
      p.windows.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    );
  };

  const removeWindow = (id: string) => {
    p.onChangeWindows(p.windows.filter((w) => w.id !== id));
  };

  const visibleWindows = p.windows.filter((w) => !w.minimized);
  const minimizedWindows = p.windows.filter((w) => w.minimized);

  return (
    <div className="floating-windows-layer" aria-label="子ウィンドウ（画面内）">
      {visibleWindows.map((win) => {
        const direction =
          previewDirections[win.id] || p.defaultDirection || "vertical";
        const refNodeId =
          win.nodeId ||
          readableNodes.find((n) => n.id !== p.activeDoc?.id)?.id ||
          readableNodes[0]?.id ||
          "";
        const refDoc = refNodeId ? p.docs[refNodeId] : undefined;
        const refNode = refNodeId
          ? p.nodes.find((n) => n.id === refNodeId)
          : undefined;

        return (
          <section
            key={win.id}
            className={`floating-window${win.pinned ? " is-pinned" : " is-translucent"}`}
            aria-label={win.title}
            style={{
              left: win.x,
              top: win.y,
              width: win.width,
              height: win.height,
              zIndex: win.z,
            }}
            onPointerDown={() => bringToFront(win.id)}
          >
            <header
              className="floating-window-header"
              onPointerDown={(e) => {
                if (e.button !== 0 || (e.target as HTMLElement).closest("button"))
                  return;
                e.preventDefault();
                bringToFront(win.id);
                const rect = p.containerRef.current?.getBoundingClientRect();
                dragRef.current = {
                  id: win.id,
                  mode: "move",
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: win.x,
                  origY: win.y,
                  origW: win.width,
                  origH: win.height,
                  maxW: rect ? Math.max(300, rect.width - 40) : 1400,
                  maxH: rect ? Math.max(200, rect.height - 40) : 900,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = dragRef.current;
                if (!d || d.id !== win.id || d.mode !== "move") return;
                const nextX = Math.max(
                  0,
                  Math.min(d.maxW, Math.round(d.origX + (e.clientX - d.startX))),
                );
                const nextY = Math.max(
                  0,
                  Math.min(d.maxH, Math.round(d.origY + (e.clientY - d.startY))),
                );
                patchWindow(win.id, { x: nextX, y: nextY });
              }}
              onPointerUp={(e) => {
                if (dragRef.current?.id === win.id) dragRef.current = null;
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  e.currentTarget.releasePointerCapture(e.pointerId);
              }}
              onPointerCancel={() => {
                dragRef.current = null;
              }}
            >
              <span className="floating-window-title">{win.title}</span>
              <div className="floating-window-actions">
                <button
                  type="button"
                  title={win.pinned ? "非フォーカス時に半透明化" : "常に不透明に固定"}
                  aria-label="表示固定を切り替え"
                  aria-pressed={win.pinned}
                  onClick={() => patchWindow(win.id, { pinned: !win.pinned })}
                >
                  {win.pinned ? <Pin size={12} /> : <PinOff size={12} />}
                </button>
                <button
                  type="button"
                  title="独立した別ウィンドウで開く"
                  aria-label="別ウィンドウで開く"
                  onClick={() => p.onDetach(win.kind, refNodeId || win.nodeId)}
                >
                  <ExternalLink size={12} />
                </button>
                <button
                  type="button"
                  title="最小化"
                  aria-label="最小化"
                  onClick={() => patchWindow(win.id, { minimized: true })}
                >
                  <Minus size={12} />
                </button>
                <button
                  type="button"
                  title="閉じる"
                  aria-label="閉じる"
                  onClick={() => removeWindow(win.id)}
                >
                  <X size={12} />
                </button>
              </div>
            </header>

            <div className="floating-window-body">
              {win.kind === "reference" && (
                <div className="floating-reference">
                  <div className="floating-reference-bar">
                    <select
                      aria-label="参照する文書を選択"
                      value={refNodeId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        patchWindow(win.id, { nodeId: nextId });
                        (p.onLoadReference || p.onOpenNode)(nextId);
                      }}
                    >
                      {readableNodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.title}
                        </option>
                      ))}
                    </select>
                    {refNodeId && (
                      <button
                        type="button"
                        onClick={() => p.onOpenNode(refNodeId)}
                      >
                        タブで開く
                      </button>
                    )}
                  </div>
                  <div className="floating-reference-content">
                    {refDoc ? (
                      <pre>{refDoc.content}</pre>
                    ) : refNode ? (
                      <div className="floating-reference-empty">
                        <p className="muted">
                          「{refNode.title}」の内容をまだ読み込んでいません。
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            (p.onLoadReference || p.onOpenNode)(refNode.id)
                          }
                        >
                          読み込んで参照する
                        </button>
                      </div>
                    ) : (
                      <p className="muted">参照できる文書がありません。</p>
                    )}
                  </div>
                </div>
              )}

              {win.kind === "preview" && (
                <div className="floating-preview">
                  <div className="floating-preview-bar">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDirections((prev) => ({
                          ...prev,
                          [win.id]:
                            direction === "vertical"
                              ? "horizontal"
                              : "vertical",
                        }))
                      }
                    >
                      {direction === "vertical" ? "横書きにする" : "縦書きにする"}
                    </button>
                    <span className="muted">
                      {p.previewUpdating
                        ? "更新中…"
                        : "段落クリックで編集位置へ移動"}
                    </span>
                  </div>
                  <div
                    className="reading-preview-content"
                    data-direction={direction}
                    style={{ fontSize: p.fontSize }}
                    onClick={(e) => {
                      const block = (e.target as HTMLElement).closest<HTMLElement>(
                        "[data-source-line]",
                      );
                      if (block && p.activeDoc)
                        p.onOpenNode(
                          p.activeDoc.id,
                          Number(block.dataset.sourceLine),
                        );
                    }}
                  >
                    {p.previewHtml ? (
                      <MarkdownProse html={p.previewHtml} />
                    ) : (
                      <p className="muted">原稿を開くとリアルタイムに反映されます。</p>
                    )}
                  </div>
                </div>
              )}

              {win.kind === "scratchpad" && (
                <ScratchpadView
                  notes={p.scratchpad}
                  change={p.onChangeScratchpad}
                  onInsert={p.activeDoc ? p.onInsertText : undefined}
                />
              )}

              {win.kind === "outline" && (
                <div className="floating-outline">
                  {p.nodes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      className={`floating-outline-item${p.activeDoc?.id === n.id ? " active" : ""}`}
                      onClick={() =>
                        n.kind !== "folder" && p.onOpenNode(n.id)
                      }
                      disabled={n.kind === "folder"}
                    >
                      <span className="floating-outline-kind">
                        {OUTLINE_KIND_LABELS[n.kind] || n.kind}
                      </span>
                      <span className="floating-outline-title">{n.title}</span>
                      {n.status && (
                        <span className="floating-outline-status">
                          {n.status}
                        </span>
                      )}
                    </button>
                  ))}
                  {!p.nodes.length && (
                    <p className="muted">章・シーンがありません。</p>
                  )}
                </div>
              )}
            </div>

            <div
              className="floating-window-resize"
              role="presentation"
              title="ドラッグでサイズ変更"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                dragRef.current = {
                  id: win.id,
                  mode: "resize",
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: win.x,
                  origY: win.y,
                  origW: win.width,
                  origH: win.height,
                  maxW: 960,
                  maxH: 820,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = dragRef.current;
                if (!d || d.id !== win.id || d.mode !== "resize") return;
                patchWindow(win.id, {
                  width: Math.max(
                    240,
                    Math.min(960, Math.round(d.origW + (e.clientX - d.startX))),
                  ),
                  height: Math.max(
                    180,
                    Math.min(820, Math.round(d.origH + (e.clientY - d.startY))),
                  ),
                });
              }}
              onPointerUp={(e) => {
                if (dragRef.current?.id === win.id) dragRef.current = null;
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  e.currentTarget.releasePointerCapture(e.pointerId);
              }}
              onPointerCancel={() => {
                dragRef.current = null;
              }}
            />
          </section>
        );
      })}

      {!!minimizedWindows.length && (
        <div className="floating-window-tray" aria-label="最小化した子ウィンドウ">
          {minimizedWindows.map((win) => (
            <button
              key={win.id}
              type="button"
              onClick={() => {
                const maxZ = p.windows.reduce((acc, w) => Math.max(acc, w.z), 10);
                p.onChangeWindows(
                  p.windows.map((w) =>
                    w.id === win.id
                      ? { ...w, minimized: false, z: maxZ + 1 }
                      : w,
                  ),
                );
              }}
            >
              {win.title} を戻す
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
