import React, { useEffect, useRef, useState } from "react";
import { Command } from "lucide-react";
import { UI_PHASE_META, type UIPhase } from "./ui-phases";

export type PaletteItem = {
  id: string;
  name: string;
  key: string;
  description?: string;
  phase?: UIPhase;
  run(): void;
};

export function CommandPalette(p: {
  mode: string;
  query: string;
  items: PaletteItem[];
  composing: React.RefObject<boolean>;
  changeQuery(value: string): void;
  close(): void;
  search(query: string): void;
}) {
  const [index, setIndex] = useState(0);
  const results = useRef<HTMLDivElement>(null);
  const selected = Math.min(index, p.items.length - 1);
  const emptyLabel =
    p.mode === "command"
      ? "コマンド"
      : p.mode === "heading"
        ? "見出し"
        : "定型文";
  useEffect(() => setIndex(0), [p.mode, p.query]);
  useEffect(() => {
    results.current
      ?.querySelector<HTMLElement>('button[data-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [index, p.mode, p.query]);
  return (
    <div className="overlay palette-overlay" onMouseDown={p.close}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="コマンド・文書を検索"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="palette-input">
          <Command size={18} />
          <input
            autoFocus
            role="combobox"
            aria-label="コマンドパレット"
            aria-autocomplete="list"
            aria-expanded={true}
            aria-haspopup="listbox"
            aria-controls="palette-results-list"
            aria-activedescendant={
              p.items[selected] ? `palette-option-${selected}` : undefined
            }
            value={p.query}
            placeholder={
              p.mode === "command"
                ? "> コマンドを入力"
                : p.mode === "file"
                  ? "文書名から開く"
                  : "スニペットを挿入"
            }
            onChange={(e) => p.changeQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || p.composing.current) return;
              if (e.key === "Escape") p.close();
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((value) =>
                  Math.max(
                    0,
                    Math.min(
                      p.items.length - 1,
                      value + (e.key === "ArrowDown" ? 1 : -1),
                    ),
                  ),
                );
              }
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                p.close();
                if (p.items[selected]) p.items[selected].run();
                else if (p.mode === "file") p.search(p.query);
              }
            }}
          />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-results" ref={results}>
          <div id="palette-results-list" role="listbox" aria-label="検索候補">
            {p.items.map((item, i) => (
              <button
                key={item.id}
                id={`palette-option-${i}`}
                role="option"
                aria-selected={i === selected}
                data-active={i === selected}
                onPointerEnter={() => setIndex(i)}
                onClick={() => {
                  p.close();
                  item.run();
                }}
              >
                <span className="palette-item-label">
                  <span className="palette-item-heading">
                    <span>{item.name}</span>
                    {item.phase && (
                      <span
                        className="palette-phase-badge"
                        data-phase={item.phase}
                      >
                        {UI_PHASE_META[item.phase].shortBadge}
                      </span>
                    )}
                  </span>
                  {item.description && <small>{item.description}</small>}
                </span>
                <kbd>{item.key}</kbd>
              </button>
            ))}
          </div>
          {!p.items.length && p.mode === "file" && (
            <button
              onClick={() => {
                p.search(p.query);
                p.close();
              }}
            >
              本文から「{p.query}」を検索
            </button>
          )}
          {!p.items.length && p.mode !== "file" && (
            <div className="palette-empty" role="status">
              <strong>
                {p.query
                  ? `「${p.query}」に一致する${emptyLabel}はありません`
                  : `${emptyLabel}はありません`}
              </strong>
              <small>別の言葉で検索するか、Escで閉じます。</small>
            </div>
          )}
        </div>
        <div className="palette-footer" aria-hidden="true">
          <span>{p.items.length}件</span>
          <span className="palette-footer-keys">
            <kbd>↑</kbd>
            <kbd>↓</kbd> 移動
            <kbd>Enter</kbd> 実行
          </span>
        </div>
      </div>
    </div>
  );
}
