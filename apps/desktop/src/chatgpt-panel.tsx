import { GuideButton } from "./guide-button";
import React, { useEffect, useState, useRef } from "react";

type Status = {
  busy: boolean;
  connected: boolean;
  planUsageEnabled: boolean;
  account: { id: string; email: string | null } | null;
};
type Profile = {
  id: string;
  label: string;
  status: string;
  identity?: { email?: string };
  pending?: boolean;
};
type Model = { slug: string; displayName: string };
export function ChatGPTPanel({
  model,
  onModel,
  disabled,
}: {
  model: string;
  onModel: (value: string) => void;
  disabled: boolean;
}) {
  const [status, setStatus] = useState<Status>();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState("");
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const requests = useRef(0),
    running = useRef(false),
    selectedModel = useRef(model);
  selectedModel.current = model;
  const system = window.novel.system;
  async function refresh() {
    const request = ++requests.current;
    try {
      const next = await system("auth.chatgpt.status");
      const nextProfiles = await system("auth.chatgpt.profiles");
      if (!mounted.current || request !== requests.current) return;
      if (next.planUsageEnabled) {
        const available: Model[] = await system("auth.chatgpt.models");
        const verified = await system("auth.chatgpt.status");
        if (!mounted.current || request !== requests.current) return;
        if (
          verified.account?.id !== next.account?.id ||
          !verified.planUsageEnabled
        )
          throw Error(
            "STALE: ChatGPTのアカウントが変わりました。モデル一覧を再読込してください",
          );
        setStatus(next);
        setProfiles(nextProfiles);
        setModels(available);
        if (!available.some((item) => item.slug === selectedModel.current))
          onModel(available[0]?.slug ?? "");
      } else {
        setStatus(next);
        setProfiles(nextProfiles);
        setModels([]);
        onModel("");
      }
    } catch (cause) {
      // A late failure from an older lookup must not replace a newer result.
      if (!mounted.current || request !== requests.current) return;
      throw cause;
    }
  }
  useEffect(() => {
    mounted.current = true;
    void refresh().catch(() => {
      if (mounted.current && !running.current)
        setError(
          "ChatGPTの接続を確認できません。「接続状態を再確認」でやり直してください。",
        );
    });
    return () => {
      mounted.current = false;
      requests.current++;
    };
  }, []);
  async function run(action: string, params = {}) {
    if (running.current) return;
    running.current = true;
    requests.current++;
    setError("");
    setBusy(true);
    setOperation(action);
    try {
      await system(action, params);
    } catch (cause) {
      const message = String(cause);
      if (mounted.current && !message.includes("CANCELLED"))
        setError(
          action.endsWith("signout")
            ? "サインアウトの確認に失敗しました。ChatGPTの設定でも接続を確認してください。"
            : "ChatGPTに接続できませんでした。ブラウザーのログインとプラン利用の許可を確認してください。",
        );
    } finally {
      try {
        await refresh();
      } catch {
        if (mounted.current) {
          setModels([]);
          setError(
            "モデル一覧を取得できません。接続とプラン利用を確認し、再読込してください。",
          );
        }
      }
      running.current = false;
      if (mounted.current) {
        setBusy(false);
        setOperation("");
      }
    }
  }
  return (
    <section className="chatgpt-account" aria-label="ChatGPTアカウント">
      <GuideButton section="19" label="ChatGPT接続の使い方" />
      <strong>ChatGPT</strong>
      <p role="status">
        {busy
          ? operation === "auth.chatgpt.signin"
            ? "ブラウザーでのログイン・接続確認を待っています…"
            : "接続状態とモデル一覧を確認しています…"
          : status?.connected
            ? `${status.account?.email ?? "接続済みアカウント"} · ${status.planUsageEnabled ? "ChatGPTプラン利用が有効" : "プラン利用の許可が必要"}`
            : "ChatGPTプランでAIを利用できます。"}
      </p>
      {profiles.filter((profile) => !profile.pending).length > 1 && (
        <select
          aria-label="ChatGPTアカウントを選択"
          disabled={disabled || busy}
          value={status?.account?.id ?? ""}
          onChange={(event) =>
            void run("auth.chatgpt.select", { profileId: event.target.value })
          }
        >
          {!status?.account && <option value="">アカウントを選択</option>}
          {profiles
            .filter((profile) => !profile.pending)
            .map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.identity?.email ?? profile.label}
              </option>
            ))}
        </select>
      )}
      {!busy && (
        <button
          disabled={disabled}
          onClick={() =>
            void run(
              "auth.chatgpt.signin",
              status?.connected ? { reconsent: true } : {},
            )
          }
        >
          {status?.connected ? "ChatGPTへ再接続" : "Sign in with ChatGPT"}
        </button>
      )}
      {busy && operation === "auth.chatgpt.signin" && (
        <button
          onClick={() =>
            void system("auth.chatgpt.cancel").catch(() => {
              if (mounted.current)
                setError(
                  "ログインを中止できませんでした。接続を確認して、もう一度中止してください。",
                );
            })
          }
        >
          ログインを中止
        </button>
      )}
      {profiles.length > 0 && (
        <button
          disabled={disabled || busy}
          onClick={() => void run("auth.chatgpt.signin", { newProfile: true })}
        >
          アカウントを追加
        </button>
      )}
      {status?.connected && (
        <>
          <button
            disabled={disabled || busy}
            onClick={() => void run("auth.chatgpt.signout")}
          >
            ChatGPTからサインアウト
          </button>
        </>
      )}
      {status?.planUsageEnabled && (
        <>
          <select
            aria-label="ChatGPTモデル"
            disabled={disabled || busy || !models.length}
            value={model}
            onChange={(event) => onModel(event.target.value)}
          >
            {!models.length && (
              <option value={model}>
                {model
                  ? `${model}（保存値・モデル一覧未確認）`
                  : "モデルを確認してください"}
              </option>
            )}
            {models.map((item) => (
              <option value={item.slug} key={item.slug}>
                {item.displayName}
              </option>
            ))}
          </select>
          <button
            disabled={disabled || busy}
            onClick={() => void run("auth.chatgpt.status")}
          >
            モデル一覧を再読込
          </button>
        </>
      )}
      <button
        disabled={disabled || busy}
        onClick={() => void run("auth.chatgpt.status")}
      >
        接続状態を再確認
      </button>
      <button
        onClick={() =>
          void system("auth.chatgpt.usage").catch(() =>
            setError("利用状況を開けませんでした。"),
          )
        }
      >
        ChatGPTの利用状況
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
