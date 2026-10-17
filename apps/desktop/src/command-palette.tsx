import React, { useEffect, useRef, useState } from "react";
import { Command } from "lucide-react";

export type PaletteItem = {
  id: string;
  name: string;
  key: string;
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
  useEffect(() => setIndex(0), [p.mode, p.query]);
  useEffect(() => {
    results.current
      ?.querySelector<HTMLElement>("button[data-active=true]")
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
            aria-label="コマンドパレット"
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
          {p.items.map((item, i) => (
            <button
              key={item.id}
              data-active={i === selected}
              aria-pressed={i === selected}
              onClick={() => {
                p.close();
                item.run();
              }}
            >
              <span>{item.name}</span>
              <kbd>{item.key}</kbd>
            </button>
          ))}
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
        </div>
      </div>
    </div>
  );
}
