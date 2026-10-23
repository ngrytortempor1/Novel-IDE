import React, { useEffect, useRef, useState } from "react";

type KeyStatus = { configured: boolean; secure: boolean };
export type SecureKeyConfig = {
  id: string;
  title: string;
  keyLabel: string;
  inputLabel: string;
  description: string;
  statusAction: string;
  saveAction: string;
  removeAction: string;
};

/** A credential is submitted once, then removed from the input even on failure. */
export function SecureKeyPanel({
  config,
  disabled = false,
}: {
  config: SecureKeyConfig;
  disabled?: boolean;
}) {
  const [status, setStatus] = useState<KeyStatus>();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const generation = useRef(0);
  const running = useRef<number | undefined>(undefined);
  const changedEvent = `novel-${config.id}-key-changed`;
  const current = (request: number) =>
    mounted.current && generation.current === request;
  const statusError =
    "保存状態を確認できませんでした。「状態を再確認」でやり直してください。";

  async function readStatus(request: number) {
    const value = await window.novel.system(config.statusAction);
    if (
      typeof value?.configured !== "boolean" ||
      typeof value?.secure !== "boolean"
    )
      throw new Error("Invalid credential status");
    if (current(request))
      setStatus({ configured: value.configured, secure: value.secure });
  }
  async function reload() {
    if (running.current !== undefined) return;
    const request = ++generation.current;
    running.current = request;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await readStatus(request);
    } catch {
      if (current(request)) {
        setStatus(undefined);
        setError(statusError);
      }
    } finally {
      if (current(request)) {
        running.current = undefined;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
    setKey("");
    setStatus(undefined);
    void reload();
    const changed = () => void reload();
    window.addEventListener(changedEvent, changed);
    return () => {
      mounted.current = false;
      generation.current++;
      running.current = undefined;
      window.removeEventListener(changedEvent, changed);
    };
  }, [config]);

  async function change(remove: boolean) {
    if (running.current !== undefined || disabled || !status) return;
    if (remove ? !status.configured : !status.secure || !key.trim()) return;
    const request = ++generation.current;
    running.current = request;
    setBusy(true);
    setMessage("");
    setError("");
    const submitted = key.trim();
    setKey("");
    try {
      await window.novel.system(
        remove ? config.removeAction : config.saveAction,
        remove ? {} : { key: submitted },
      );
      if (current(request)) {
        setMessage(
          remove
            ? `${config.keyLabel}を削除しました。`
            : `${config.keyLabel}を暗号化して保存しました。`,
        );
        window.dispatchEvent(new Event(changedEvent));
      }
    } catch {
      // Errors from native encryption or storage may contain the submitted key.
      if (current(request))
        setError(
          remove
            ? `${config.keyLabel}を削除できませんでした。保存状態を確認してやり直してください。`
            : `${config.keyLabel}を保存できませんでした。入力内容とOSの安全な保存領域を確認し、再入力してください。`,
        );
    } finally {
      if (current(request)) {
        try {
          await readStatus(request);
        } catch {
          if (current(request)) {
            setStatus(undefined);
            setError(statusError);
          }
        }
        if (current(request)) {
          running.current = undefined;
          setBusy(false);
        }
      }
    }
  }

  return (
    <section
      className={`${config.id}-key-panel`}
      aria-label={`${config.title}の設定`}
      aria-busy={busy}
    >
      <h4>{config.title}</h4>
      <p role="status" aria-live="polite">
        {busy
          ? "保存状態を確認しています…"
          : !status
            ? "保存状態は未確認です。"
            : status.configured
              ? `${config.keyLabel}を保存済みです。保存したキーは表示しません。`
              : `${config.keyLabel}は未設定です。`}
        {message && ` ${message}`}
      </p>
      <label>
        {status?.configured
          ? `新しい${config.keyLabel}に置き換える`
          : `${config.keyLabel}を入力`}
        <input
          type="password"
          aria-label={config.inputLabel}
          autoComplete="off"
          spellCheck={false}
          maxLength={4096}
          value={key}
          disabled={disabled || busy || !status?.secure}
          onChange={(event) => setKey(event.target.value)}
        />
      </label>
      <div className="button-row">
        <button
          type="button"
          disabled={disabled || busy || !status?.secure || !key.trim()}
          onClick={() => void change(false)}
        >
          {config.keyLabel}{status?.configured ? "を置き換える" : "を保存"}
        </button>
        <button
          type="button"
          disabled={disabled || busy || !status?.configured}
          onClick={() => void change(true)}
        >
          {config.keyLabel}を削除
        </button>
        <button type="button" disabled={disabled || busy} onClick={() => void reload()}>
          状態を再確認
        </button>
      </div>
      {status && !status.secure && (
        <p role="alert">
          OSの安全な保存領域を利用できないため、新しいキーは保存できません。OSの資格情報ストアを有効にして、状態を再確認してください。保存済みキーの削除はできます。
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <p className="muted">{config.description}</p>
    </section>
  );
}
