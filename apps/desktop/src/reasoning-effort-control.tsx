import React, { useEffect, useState } from "react";
import {
  reasoningEffortLabels,
  type ReasoningEffort,
} from "./reasoning-effort";
export function ReasoningEffortControl(p: {
  provider: string;
  model: string;
  value: ReasoningEffort;
  disabled?: boolean;
  change(value: ReasoningEffort): void;
}) {
  const [available, setAvailable] = useState<{
    key: string;
    levels: ReasoningEffort[];
    failed?: boolean;
  }>();
  const [retry, setRetry] = useState(0);
  const key = `${p.provider}/${p.model}`;
  useEffect(() => {
    let current = true;
    window.novel
      .system("ai.reasoning-options", { provider: p.provider, model: p.model })
      .then(
        (levels) => {
          if (current) setAvailable({ key, levels });
        },
        () => {
          if (current) setAvailable({ key, levels: [], failed: true });
        },
      );
    return () => {
      current = false;
    };
  }, [key, retry]);
  const ready = available?.key === key;
  const levels = ready ? available.levels : [];
  const unlisted = p.value !== "default" && !levels.includes(p.value);
  const unsupported = ready && !available.failed && unlisted;
  return (
    <div className="reasoning-effort-control">
      <label>
        Reasoning Effort（推論の強さ）
        <select
          aria-label="Reasoning Effort"
          value={p.value}
          disabled={p.disabled || !ready || !levels.length}
          onChange={(event) => p.change(event.target.value as ReasoningEffort)}
        >
          <option value="default">{reasoningEffortLabels.default}</option>
          {levels.map((level) => (
            <option key={level} value={level}>
              {p.provider === "local" && level === "off"
                ? "Off · 推論パラメーターを送らない"
                : reasoningEffortLabels[level]}
            </option>
          ))}
          {unlisted && (
            <option value={p.value}>
              {reasoningEffortLabels[p.value]}
              {unsupported ? "（保存値・このモデルでは標準）" : "（保存値）"}
            </option>
          )}
        </select>
      </label>
      {ready && available.failed && (
        <button
          type="button"
          disabled={p.disabled}
          onClick={() => {
            setAvailable(undefined);
            setRetry((value) => value + 1);
          }}
        >
          推論設定を再取得
        </button>
      )}
      {p.value !== "default" && (
        <button
          type="button"
          disabled={p.disabled}
          onClick={() => p.change("default")}
        >
          推論設定を標準に戻す
        </button>
      )}
      <p className="muted">
        {!ready
          ? "対応する推論設定を確認中…"
          : available.failed
            ? "推論設定を取得できませんでした。「推論設定を再取得」で再試行できます。"
            : !levels.length
              ? "この接続先・モデルは推論の強さの変更に対応していません。"
              : "高くすると応答時間やトークン使用量が増える場合があります。変更は次のAI実行から反映されます。"}
        {ready &&
          unsupported &&
          " 保存した選択は保持し、このモデルでは標準で実行します。"}
        {p.provider === "local" &&
          " ローカルサーバー側の reasoning_effort 対応が必要です。標準・Offでは指定せず、推論の有無はサーバー側の設定に従います。"}
      </p>
    </div>
  );
}
