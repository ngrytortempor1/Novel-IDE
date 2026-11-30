import { GuideButton } from "./guide-button";
import React, { useState } from "react";
import { MarkdownProse } from "./manuscript-preview";

export function ReadingPreview(p: {
  html: string;
  updating: boolean;
  dirty: boolean;
  fontSize: number;
  initialDirection?: "horizontal" | "vertical" | "mobile";
  onFloat?(): void;
  onPopout?(): void;
  edit(line: number): void;
  link(href: string): void;
  close(): void;
}) {
  const [direction, setDirection] = useState<
    "horizontal" | "vertical" | "mobile"
  >(p.initialDirection || "horizontal");
  const [fontSize, setFontSize] = useState(p.fontSize);
  const [line, setLine] = useState(1);
  return (
    <article
      className="markdown-preview reading-preview"
      aria-label="原稿の簡易プレビュー"
    >
      <div className="panel-heading">
        簡易プレビュー
        <GuideButton guide="23-01" label="プレビューの使い方" />
        {p.onFloat && (
          <button type="button" onClick={p.onFloat} title="画面内子ウィンドウで表示">
            子ウィンドウ
          </button>
        )}
        {p.onPopout && (
          <button type="button" onClick={p.onPopout} title="別ウィンドウで開く">
            別ウィンドウ ↗
          </button>
        )}
        <button aria-label="プレビューを閉じる" onClick={p.close}>
          ×
        </button>
      </div>
      <div className="preview-controls">
        <label>
          書字方向
          <select
            aria-label="プレビューの書字方向"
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
            aria-label="プレビューの文字サイズ"
            type="number"
            min={12}
            max={32}
            value={fontSize}
            onChange={(e) =>
              setFontSize(
                Math.max(12, Math.min(32, Number(e.target.value) || 16)),
              )
            }
          />
        </label>
        <button disabled={p.updating} onClick={() => p.edit(line)}>
          選択した段落を編集
        </button>
      </div>
      <p className="muted">
        {p.updating
          ? "表示を更新中…"
          : p.dirty
            ? "未保存あり"
            : "最新"}
        · 段落選択 / Enterで原稿へ移動
      </p>
      {direction === "vertical" && (
        <small>
          ルビ・傍点・縦中横（2桁）を簡易表示します。
        </small>
      )}
      {direction === "mobile" && (
        <small>
          スマホ読者向けの約20字/行で改行位置を確認できます。
        </small>
      )}
      <div
        className="reading-preview-content"
        data-direction={direction}
        style={{ fontSize }}
        onClick={(e) => {
          const target = e.target as HTMLElement,
            link = target.closest("a");
          if (link) {
            e.preventDefault();
            p.link(link.getAttribute("href") || "");
            return;
          }
          const block = target.closest<HTMLElement>("[data-source-line]");
          if (block) setLine(Number(block.dataset.sourceLine));
        }}
        onFocus={(e) => {
          const block = (e.target as HTMLElement).closest<HTMLElement>(
            "[data-source-line]",
          );
          if (block) setLine(Number(block.dataset.sourceLine));
        }}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            !e.nativeEvent.isComposing &&
            !p.updating &&
            (e.target as HTMLElement).matches("[data-source-line]")
          ) {
            e.preventDefault();
            p.edit(Number((e.target as HTMLElement).dataset.sourceLine));
          }
        }}
      >
        <MarkdownProse html={p.html} />
      </div>
    </article>
  );
}
