import React, { useEffect, useState } from "react";
import type { PiProgress } from "./pi-harness";

export function PiProgressMeter({ progress }: { progress?: PiProgress }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (progress?.state !== "running") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [progress?.run_id, progress?.state]);
  if (!progress) return null;
  const active = progress.state === "running";
  const state = {
    running: progress.phase,
    done: "処理完了",
    error: "エラーで停止",
    cancelled: "中止済み",
  }[progress.state];
  const seconds = Math.max(0, Math.ceil((progress.expires_at - now) / 1000));
  return (
    <section
      className="pi-progress"
      aria-label="Piの実行状況"
      data-state={progress.state}
    >
      <div className="pi-progress-heading">
        <strong>{state}</strong>
        {active && <span>残り最大 {seconds}秒</span>}
      </div>
      <div className="pi-progress-counts">
        <span>
          モデル {progress.turns}/{progress.limits.turns}回
        </span>
        <span>
          ツール {progress.tools}/{progress.limits.tools}回
        </span>
        <span title="応答、推論、ツール引数を合わせた生成データの容量">
          生成 {(progress.generated_bytes / 1024).toFixed(1)}/
          {progress.limits.textBytes / 1024}KiB
        </span>
      </div>
      <meter
        min={0}
        max={progress.limits.textBytes}
        value={Math.min(progress.generated_bytes, progress.limits.textBytes)}
        aria-label="Piの生成容量"
      />
      {!!progress.sources.length && (
        <details>
          <summary>読み取った原稿と版（{progress.sources.length}件）</summary>
          <ul>
            {progress.sources.map((source) => (
              <li
                key={`${source.node_id}:${source.revision}:${source.start}:${source.end}`}
              >
                <strong>{source.title}</strong>
                <span>
                  {source.complete
                    ? "全文"
                    : source.start === source.end
                      ? `空の範囲（位置${source.start}）`
                      : `${source.start + 1}〜${source.end}文字`}{" "}
                  · 版 <code>{source.revision.slice(0, 12)}</code>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
