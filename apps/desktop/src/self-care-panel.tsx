import { GuideButton } from "./guide-button";
import React from "react";
import { PiProgressMeter } from "./pi-progress";
import type { MemoryState } from "./memory-guard";
import type { CareAIState } from "./pi-harness";
import {
  careActionNames,
  careStatusNames,
  type CareState,
  type CareConfig,
} from "./self-care";

export function SelfCarePanel({
  state,
  configure,
  run,
  memory,
  analysis,
  destination,
  analyze,
  approve,
  reject,
  cancel,
  otherBusy,
}: {
  state: CareState | null;
  configure(config: CareConfig): void;
  run(): void;
  memory: MemoryState | null;
  analysis: CareAIState | null;
  destination: string;
  analyze(): void;
  approve(id: string): void;
  reject(id: string): void;
  cancel(): void;
  otherBusy: boolean;
}) {
  if (!state) return <p className="muted">自己改善の状態を読み込み中…</p>;
  const latest = state.history[0];
  const health = latest?.after || latest?.before;
  return (
    <section className="self-care" aria-label="自己改善ループ">
      <h3>自己改善ループ</h3>
      <GuideButton section="28" label="自己点検とメモリ保護の使い方" />
      <p aria-label="アプリ全体のメモリ">
        アプリ全体:{" "}
        {memory?.sample
          ? `${(memory.sample.totalBytes / 1024 ** 3).toFixed(2)} GiB`
          : "計測中"}{" "}
        / 保護上限 4 GiB
        {memory &&
          !memory.monitorAvailable &&
          " · 全プロセスの計測を確認できません"}
      </p>
      <p className="muted">
        上限到達時は入力停止・原因ログ保存・整理を行います。この保護は常に有効です。
      </p>
      <p className="muted">
        状態を点検し、未使用メモリの整理と停止したCoreの復旧を行って再確認します。
      </p>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={state.config.enabled}
          onChange={(e) =>
            configure({ ...state.config, enabled: e.target.checked })
          }
        />
        自己改善を自動実行
      </label>
      <label>
        自己点検の間隔
        <select
          value={state.config.intervalSeconds}
          onChange={(e) =>
            configure({
              ...state.config,
              intervalSeconds: Number(e.target.value),
            })
          }
        >
          <option value="10">10秒</option>
          <option value="30">30秒</option>
          <option value="60">1分</option>
          <option value="300">5分</option>
        </select>
      </label>
      <label>
        メモリ整理の目安
        <select
          value={state.config.memoryThresholdMiB}
          onChange={(e) =>
            configure({
              ...state.config,
              memoryThresholdMiB: Number(e.target.value),
            })
          }
        >
          {[128, 256, 512, 768, 1024, 2048, 4096].map((v) => (
            <option key={v} value={v}>
              {v} MiB
            </option>
          ))}
        </select>
      </label>
      <p role="status" aria-label="自己改善の状態">
        {careStatusNames[state.status]}
        {state.running &&
          ` · ${{ inspect: "点検", repair: "対処", verify: "再確認", idle: "待機" }[state.phase]}`}
      </p>
      <button disabled={state.running} onClick={run}>
        今すぐ点検・改善
      </button>
      {state.nextRunAt && (
        <p className="muted">
          次回: {new Date(state.nextRunAt).toLocaleTimeString()}
        </p>
      )}
      {state.persistenceError && (
        <p role="alert">
          設定・履歴を保存できませんでした。空き容量と権限を確認してください。
        </p>
      )}
      {health && (
        <dl className="care-metrics">
          <dt>画面のメモリ</dt>
          <dd>
            {health.rendererWorkingSetMiB === null
              ? "取得できません"
              : `${health.rendererWorkingSetMiB.toFixed(1)} MiB`}
          </dd>
          <dt>Core</dt>
          <dd>
            {!health.coreAlive
              ? "停止"
              : health.coreResponsive === true
                ? "応答あり"
                : "動作中・応答確認を待機"}
          </dd>
          <dt>未保存 / 保存失敗 / 競合</dt>
          <dd>
            {health.renderer.unsavedDocuments} / {health.renderer.failedSaves} /{" "}
            {health.renderer.conflicts}
          </dd>
          <dt>開いている原稿 / モデル</dt>
          <dd>
            {health.renderer.openDocuments} / {health.renderer.documentModels}
          </dd>
        </dl>
      )}
      <details>
        <summary>点検・対処履歴（直近32回）</summary>
        {!state.history.length && (
          <p className="muted">まだ点検していません。</p>
        )}
        <ol className="care-history">
          {state.history.map((r, i) => (
            <li key={`${r.id}-${i}`}>
              <strong>{careStatusNames[r.status]}</strong> ·{" "}
              {new Date(r.time).toLocaleTimeString()} ·{" "}
              {r.trigger === "manual" ? "手動" : "自動"}
              {r.actions.length > 0 && (
                <p>
                  {r.actions.map((a) => careActionNames[a] || a).join("、")}
                </p>
              )}
              {r.before?.rendererWorkingSetMiB !== null &&
                r.before?.rendererWorkingSetMiB !== undefined &&
                r.after?.rendererWorkingSetMiB !== null &&
                r.after?.rendererWorkingSetMiB !== undefined && (
                  <p>
                    メモリ: {r.before.rendererWorkingSetMiB.toFixed(1)} →{" "}
                    {r.after.rendererWorkingSetMiB.toFixed(1)} MiB
                  </p>
                )}
              {r.notes.map((note, j) => (
                <p key={j}>{note}</p>
              ))}
            </li>
          ))}
        </ol>
      </details>
      <details className="care-ai">
        <summary>Piで点検数値を分析</summary>
        <p className="muted">
          原稿・執筆会話を渡さず、メモリや保存失敗などの件数を分析します。通常の自動点検はモデルを使いません。
        </p>
        <p>接続先: {destination}</p>
        <button
          disabled={
            state.running || analysis?.busy || otherBusy || !!memory?.locked
          }
          onClick={analyze}
        >
          送信内容を確認して分析
        </button>
        {analysis?.busy && <button onClick={cancel}>分析を中止</button>}
        <p role="status">
          {analysis?.busy ? "点検数値を分析中…" : analysis?.text}
        </p>
        <PiProgressMeter progress={analysis?.progress} />
        {analysis?.error && <p role="alert">{analysis.error}</p>}
        {analysis?.proposals.map((plan) => (
          <div className="proposal-card" key={plan.id}>
            <strong>点検・改善の提案 · 未実行</strong>
            <p>{plan.reason}</p>
            <small>
              現在の入力・保存・Coreの状態を再確認してから、定型の安全な対処を行います。
            </small>
            <button
              disabled={
                !plan.ready ||
                analysis.busy ||
                state.running ||
                !!memory?.locked
              }
              onClick={() => approve(plan.id)}
            >
              現在の状態で点検・改善
            </button>
            <button onClick={() => reject(plan.id)}>却下</button>
          </div>
        ))}
      </details>
      <p className="muted">
        通常の点検は入力・保存中に延期します。未保存本文とUndoは保持します。整理の目安は画面プロセスの値です。4GiB保護はアプリ全体の常駐メモリ合計を1秒間隔で判定するため、瞬間的な超過をOSで強制禁止するものではありません。
      </p>
    </section>
  );
}
