import { GuideButton } from "./guide-button";
import React, { useEffect, useState } from "react";
import type { ReclamationLedger } from "./reclamation-metrics";
type Snapshot = ReturnType<ReclamationLedger["status"]>;
const kinds: Record<string, string> = {
  "saved-ranges": "通読の保存済み範囲",
  browser: "資料ブラウザ",
  reader: "Reader処理",
  "core-index": "Coreの参照索引",
  "source-display": "工程の資料表示",
};
const reasons: Record<string, string> = {
  saved: "保存後",
  step: "工程の区切り",
  "view-closed": "表示を閉じた",
  closed: "資源の終了",
  refresh: "表示の再読込",
  capacity: "保持上限",
  automatic: "少量整理",
  "core-trim": "索引の整理",
};
const size = (bytes: number | null) =>
  bytes === null ? "未計測" : `${(bytes / 1024 ** 2).toFixed(2)} MiB`;

export function ReclamationPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot>(),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true,
      pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const result = await window.novel.system(
          "resources.reclamation.status",
        );
        if (live) {
          setSnapshot(result);
          setError("");
        }
      } catch {
        if (live)
          setError("整理の計測を取得できません。原稿の編集は継続できます。");
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <details aria-label="資源の整理と再取得の計測">
      <summary>資源の整理と再取得の計測</summary>
      <GuideButton guide="28-07" label="整理の記録の読み方" />
      <p>
        保持参照の破棄確認とOSの常駐量を分けて記録します。RSSの差は他の作業やGCにも左右され、整理の効果だけを表す値ではありません。この記録から自動で設定を変更しません。
      </p>
      {error && <p role="status">{error}</p>}
      {!snapshot?.operations.length && <p>整理の観測記録はまだありません。</p>}
      {snapshot && (
        <>
          <p>
            Core接続の区切り {snapshot.epoch} ·
            整理は直近32件、取得は直近64件を保持します。
          </p>
          <p>
            不足・不完全な計測 {snapshot.incomplete_samples}件 ·
            記録を省略した整理 {snapshot.dropped_operations}件 / 取得{" "}
            {snapshot.dropped_retrievals}件
          </p>
          <div style={{ overflowX: "auto" }}>
            <table>
              <caption>整理の完了と後続の常駐量</caption>
              <thead>
                <tr>
                  <th>操作と契機</th>
                  <th>破棄確認 / 要求</th>
                  <th>保持見積りの前後</th>
                  <th>1秒以降</th>
                  <th>5秒以降</th>
                  <th>15秒以降</th>
                </tr>
              </thead>
              <tbody>
                {[...snapshot.operations].reverse().map((op) => (
                  <tr key={op.id}>
                    <th scope="row">
                      {kinds[op.kind]} · {reasons[op.reason]}
                      <small>
                        {" "}
                        {op.id} ·{" "}
                        {new Date(op.finished_at).toLocaleTimeString("ja-JP")}
                      </small>
                    </th>
                    <td>
                      {op.confirmed} / {op.attempted}
                      {op.failed ? " · 整理は未完了" : ""}
                    </td>
                    <td>
                      {size(op.estimated_before_bytes)} →{" "}
                      {size(op.estimated_after_bytes)}
                    </td>
                    {op.after.map((point) => (
                      <td key={point.delay_ms}>
                        {point.sample ? (
                          <>
                            実測{" "}
                            {(
                              (point.sample.time - op.finished_at) /
                              1000
                            ).toFixed(1)}
                            秒後 · {size(point.sample.total_bytes)}
                            {op.before && (
                              <small>
                                {" "}
                                / 前との差{" "}
                                {(
                                  (point.sample.total_bytes -
                                    op.before.total_bytes) /
                                  1024 ** 2
                                ).toFixed(2)}{" "}
                                MiB
                              </small>
                            )}
                          </>
                        ) : (
                          "未観測"
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            目標時刻から5秒以内の完全な計測を使います。整理前5秒以内の計測がなければ差を計算しません。保持量は文字列の見積りで、OSへ返却したbyte数ではありません。
          </p>
          {[...snapshot.operations]
            .reverse()
            .slice(0, 4)
            .map((op) => (
              <details key={op.id}>
                <summary>{op.id}のプロセス別RSS</summary>
                {[
                  { label: "整理前", sample: op.before },
                  ...op.after.map((p) => ({
                    label: `${p.delay_ms / 1000}秒以降`,
                    sample: p.sample,
                  })),
                ].map((point) => (
                  <div key={point.label}>
                    <strong>{point.label}</strong>
                    {point.sample ? (
                      <>
                        <ul>
                          {point.sample.processes.map((process) => (
                            <li key={process.pid}>
                              {process.role} · PID {process.pid}:{" "}
                              {size(process.resident_bytes)}
                            </li>
                          ))}
                        </ul>
                        {!!point.sample.omitted_processes && (
                          <p>
                            ほか{point.sample.omitted_processes}
                            プロセスは表示件数のため省略。合計RSSには含めます。
                          </p>
                        )}
                      </>
                    ) : (
                      <p>完全な計測を確認できません。</p>
                    )}
                  </div>
                ))}
              </details>
            ))}
          <table>
            <caption>後続の取得・再取得</caption>
            <thead>
              <tr>
                <th>資源</th>
                <th>時間</th>
                <th>取得量</th>
                <th>状態</th>
                <th>時間上の対応</th>
              </tr>
            </thead>
            <tbody>
              {[...snapshot.retrievals]
                .reverse()
                .slice(0, 16)
                .map((r, index) => (
                  <tr key={index}>
                    <th scope="row">
                      {kinds[r.kind]} ·{" "}
                      {r.reacquired
                        ? "保持参照を外した後の再取得"
                        : "初回・通常の取得"}
                    </th>
                    <td>{r.duration_ms.toFixed(1)} ms</td>
                    <td>
                      {size(r.bytes)}
                      {r.byte_basis === "ipc-bytes"
                        ? "（IPC応答）"
                        : r.byte_basis === "utf16-estimate"
                          ? "（文字列見積り）"
                          : ""}
                    </td>
                    <td>
                      {r.outcome === "succeeded"
                        ? "応答済み"
                        : r.outcome === "cancelled"
                          ? "取消・表示終了"
                          : "失敗"}
                    </td>
                    <td>{r.temporal_operation_id ?? "対応する整理は未特定"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p>
            通読の取得時間は待機枠とIPC、Readerは解析処理の終了までを含みます。同種資源の整理との時間上の対応は、再取得の原因を証明しません。本文・URL・例外文はこの計測に含めません。
          </p>
        </>
      )}
    </details>
  );
}
