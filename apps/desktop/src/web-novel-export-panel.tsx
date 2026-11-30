import React, { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import {
  WEB_NOVEL_TARGETS,
  convertForWebNovel,
  type WebNovelTarget,
} from "./web-novel-export";

export function WebNovelExportPanel(p: {
  content: string;
  title: string;
  onNotify?(message: string): void;
}) {
  const [target, setTarget] = useState<WebNovelTarget>("narou");
  const [autoIndent, setAutoIndent] = useState(false);
  const [convertHeadings, setConvertHeadings] = useState(true);
  const [copied, setCopied] = useState(false);

  const meta =
    WEB_NOVEL_TARGETS.find((item) => item.id === target) ||
    WEB_NOVEL_TARGETS[0];

  const result = useMemo(
    () =>
      convertForWebNovel(p.content, target, {
        autoIndent,
        convertHeadings,
        convertHr: convertHeadings,
      }),
    [p.content, target, autoIndent, convertHeadings],
  );

  async function copyConverted() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(result.text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const ta = document.createElement("textarea");
      ta.value = result.text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand("copy");
      } finally {
        ta.remove();
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      p.onNotify?.(
        `「${p.title || "現在の原稿"}」を${meta.label}向けに変換してコピーしました（${result.outputChars.toLocaleString()}字）。`,
      );
    } else {
      p.onNotify?.("クリップボードへのコピーに失敗しました。");
    }
  }

  return (
    <div className="web-novel-export">
      <label>
        投稿先サイト
        <select
          aria-label="投稿先サイト"
          value={target}
          onChange={(e) => setTarget(e.target.value as WebNovelTarget)}
        >
          {WEB_NOVEL_TARGETS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <small className="muted">{meta.note}</small>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={autoIndent}
          onChange={(e) => setAutoIndent(e.target.checked)}
        />
        段落頭を自動字下げ（会話行除外）
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={convertHeadings}
          onChange={(e) => setConvertHeadings(e.target.checked)}
        />
        見出し・区切り線も変換
      </label>
      <div className="web-novel-metrics">
        変換後 {result.outputChars.toLocaleString()}字 · ルビ {result.rubyCount} ·
        傍点 {result.boutenCount}
      </div>
      <textarea
        className="web-novel-preview"
        readOnly
        rows={5}
        value={result.text}
        aria-label="変換結果プレビュー"
      />
      <button
        type="button"
        className="primary"
        onClick={() => void copyConverted()}
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        <span>{copied ? "コピーしました" : `${meta.label}向けに変換してコピー`}</span>
      </button>
    </div>
  );
}
