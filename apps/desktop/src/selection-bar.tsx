import React from "react";
import { BookOpen, Sparkles, StickyNote, X } from "lucide-react";

export function FloatingSelectionBar(p: {
  selectedText: string;
  aiEnabled: boolean;
  researchEnabled: boolean;
  onAction(id: string): void;
  onLookup(): void;
  onSaveScratchpad(): void;
  onDismiss(): void;
}) {
  if (!p.selectedText) return null;
  return (
    <div
      className="selection-floating-bar"
      role="toolbar"
      aria-label="選択範囲のクイック操作"
    >
      <button type="button" onClick={() => p.onAction("dialogue")}>
        「」
      </button>
      <button type="button" onClick={() => p.onAction("ruby")}>
        ルビ
      </button>
      <button type="button" onClick={() => p.onAction("bouten")}>
        傍点
      </button>
      <button type="button" onClick={() => p.onAction("annotation")}>
        注釈
      </button>
      {p.researchEnabled && (
        <button type="button" onClick={p.onLookup} title="資料から選択語を検索">
          <BookOpen size={12} />
          覗き見
        </button>
      )}
      <button
        type="button"
        onClick={p.onSaveScratchpad}
        title="選択範囲を一時メモへ退避"
      >
        <StickyNote size={12} />
        メモへ退避
      </button>
      {p.aiEnabled && (
        <button type="button" onClick={() => p.onAction("consult")}>
          <Sparkles size={12} />
          AI相談
        </button>
      )}
      <button
        type="button"
        className="selection-dismiss"
        aria-label="選択メニューを隠す"
        onClick={p.onDismiss}
      >
        <X size={12} />
      </button>
    </div>
  );
}
