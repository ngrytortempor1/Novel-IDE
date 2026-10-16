import { GuideButton } from "./guide-button";
import React, { useEffect, useState } from "react";
import type { UpdateStatus } from "./updater";
export function UpdatePanel({
  safe,
}: {
  safe: (fn: () => Promise<any>) => Promise<any>;
}) {
  const [status, setStatus] = useState<UpdateStatus>();
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [configured, setConfigured] = useState(false);
  useEffect(() => {
    void safe(async () =>
      setConfigured(
        (await window.novel.system("update.token-status")).configured,
      ),
    );
  }, []);
  const run = (action: string) =>
    void safe(async () => {
      setBusy(true);
      if (action === "update.check") setStatus(undefined);
      try {
        setStatus(await window.novel.system(action));
      } finally {
        setBusy(false);
      }
    });
  return (
    <section className="update-panel">
      <h3>アプリの更新</h3>
      <GuideButton section="29" label="アプリ更新の使い方" />
      <p className="muted">
        正式版をGitHubで確認します。ダウンロード後にSHA-256を検証します。
      </p>
      <details>
        <summary>非公開リポジトリへの接続</summary>
        <p className="muted">
          このリポジトリのContents読取権限を持つGitHubトークンを設定できます。OSで暗号化し、GitHub
          APIだけに送ります。AI接続とは別の設定です。
        </p>
        <p>{configured ? "更新用の接続を保存済み" : "更新用の接続は未設定"}</p>
        <label>
          更新用GitHubトークン
          <input
            aria-label="更新用GitHubトークン"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
        <button
          disabled={busy || !token}
          onClick={() =>
            void safe(async () => {
              await window.novel.system("update.token-save", { token });
              setToken("");
              setConfigured(true);
            })
          }
        >
          更新用の接続を保存
        </button>
        <button
          disabled={busy || !configured}
          onClick={() =>
            void safe(async () => {
              await window.novel.system("update.token-clear");
              setConfigured(false);
            })
          }
        >
          更新用の接続を削除
        </button>
      </details>
      <button disabled={busy} onClick={() => run("update.check")}>
        {busy ? "更新処理中…" : "更新を確認"}
      </button>
      {status && (
        <>
          <p>
            現在 {status.current} / 最新 {status.latest || "未確認"}
          </p>
          <p role="status">
            {status.available
              ? "新しいバージョンがあります。"
              : "現在のバージョンは最新です。"}{" "}
            {status.reason}
          </p>
          {status.notes && (
            <details>
              <summary>変更内容</summary>
              <pre style={{ whiteSpace: "pre-wrap" }}>{status.notes}</pre>
            </details>
          )}
          {status.downloadable && (
            <button
              disabled={busy || status.downloaded}
              onClick={() => run("update.download")}
            >
              更新をダウンロード
            </button>
          )}
          {status.downloaded && (
            <button disabled={busy} onClick={() => run("update.reveal")}>
              検証済み更新ファイルを表示
            </button>
          )}
        </>
      )}
      <button disabled={busy} onClick={() => run("update.release")}>
        GitHubのリリースを開く
      </button>
      <p className="muted">
        原稿を保存し、アプリを終了してから更新ファイルを開いてください。非公開リポジトリではGitHubへのログインが必要です。
      </p>
    </section>
  );
}
