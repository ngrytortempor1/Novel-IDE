import React, { useEffect, useRef, useState } from "react";
import type { ExportToolsStatus } from "./export-tools";

export function ExportToolsPanel({ disabled = false }: { disabled?: boolean }) {
  const [status, setStatus] = useState<ExportToolsStatus>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  const running = useRef(false);

  async function action(method: string) {
    if (running.current || (disabled && method !== "export.tools.status"))
      return;
    running.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await window.novel.system(method, {});
      if (mounted.current && result) {
        setStatus(result);
        if (method !== "export.tools.status")
          setMessage(
            "変換ツールの設定を保存しました。次の出力から使用します。",
          );
      }
    } catch {
      if (mounted.current)
        setError(
          "変換ツールを設定できませんでした。導入先と実行権限を確認し、再度操作してください。",
        );
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  useEffect(() => {
    mounted.current = true;
    void action("export.tools.status");
    return () => {
      mounted.current = false;
    };
  }, []);

  return (
    <section aria-label="LibreOfficeの設定" aria-busy={busy}>
      <h4>LibreOfficeの設定（任意）</h4>
      <p className="muted">
        通常のPDFは同梱Typstで生成できます。DOCX経由のPDFには、導入済みのLibreOfficeを使います。
        Windowsではsoffice.comまたはsoffice.exeを選びます。
      </p>
      <p role="status">
        {busy
          ? "設定を確認しています…"
          : !status
            ? "設定は未確認です。"
            : status.path
              ? `指定した実行ファイル${status.available ? "（利用可能）" : "（利用不可）"}`
              : "自動検出を使用します。"}
        {message && ` ${message}`}
      </p>
      {status?.path && (
        <p style={{ overflowWrap: "anywhere" }}>
          <code>{status.path}</code>
        </p>
      )}
      {status?.error && <p role="alert">{status.error}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="button-row">
        <button
          disabled={disabled || busy}
          onClick={() => void action("export.tools.choose")}
        >
          LibreOfficeを選択
        </button>
        <button
          disabled={disabled || busy || (!status?.path && !status?.error)}
          onClick={() => void action("export.tools.reset")}
        >
          自動検出に戻す
        </button>
        <button
          disabled={disabled || busy}
          onClick={() => void action("export.tools.status")}
        >
          変換ツールを再確認
        </button>
      </div>
      <p className="muted">
        設定はこの端末に保存し、作品や共有プリセットには含めません。実行中の出力は変更しません。
        自動検出では起動環境のNOVEL_LIBREOFFICE、同梱ツール、標準導入先の順で探します。
      </p>
    </section>
  );
}
