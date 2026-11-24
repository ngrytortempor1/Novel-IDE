import React, { useEffect, useState } from "react";
import {
  Cpu,
  Globe,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Check,
  Copy,
  Eye,
  EyeOff,
  X,
  AlertTriangle,
} from "lucide-react";

export type CustomHarnessConfig = {
  id: string;
  name: string;
  kind: "stdio" | "http";
  description?: string;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
};

export type HarnessRegistryState = {
  schema_version: 1;
  activeId: string;
  harnesses: CustomHarnessConfig[];
};

export type LocalApiStatus = {
  enabled: boolean;
  running: boolean;
  host: string;
  port: number;
  baseUrl: string;
  token: string;
  error?: string;
};

type Props = {
  open: boolean;
  initialTab?: "harnesses" | "api";
  projectId?: string;
  onChanged?: (state: HarnessRegistryState) => void;
  onClose: () => void;
};

const api = window.novel;

const STDIO_SAMPLE = `// Dovel 最小自前ハーネス (Node.js STDIO / JSONL)
// 例: command に node、args にこのスクリプトのパスを指定
import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const req = JSON.parse(line);
  if (req.type !== "prompt") return;
  console.log(JSON.stringify({ type: "delta", text: "自前ハーネス受信: " + req.prompt }));
  console.log(JSON.stringify({ type: "done" }));
});`;

const HTTP_SAMPLE = `# Dovel 自前ハーネス & ローカルAPI連携 (Python FastAPI / Flask 例)
# POST http://127.0.0.1:8080/dovel へリクエストが届きます
from flask import Flask, request, jsonify
app = Flask(__name__)

@app.post("/dovel")
def run():
    data = request.get_json()
    prompt = data["prompt"]
    docs = data.get("documents", [])
    return jsonify({
        "text": f"文書 {len(docs)} 件を受信。応答: {prompt}",
        # "proposals": [{"node_id": docs[0]["id"], "rationale": "提案", "patches": [...]}]
    })

app.run("127.0.0.1", 8080)`;

export function AIHarnessModal(p: Props) {
  const [tab, setTab] = useState<"harnesses" | "api">(p.initialTab || "harnesses");
  const [state, setState] = useState<HarnessRegistryState>({
    schema_version: 1,
    activeId: "builtin:pi",
    harnesses: [],
  });
  const [apiStatus, setApiStatus] = useState<LocalApiStatus | null>(null);
  const [portInput, setPortInput] = useState("18420");
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  // Add/Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"stdio" | "http">("stdio");
  const [description, setDescription] = useState("");
  const [command, setCommand] = useState("node");
  const [argsText, setArgsText] = useState("");
  const [cwd, setCwd] = useState("");
  const [url, setUrl] = useState("http://127.0.0.1:8080/dovel");
  const [headersJson, setHeadersJson] = useState("");
  const [timeoutMs, setTimeoutMs] = useState("120000");

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refresh = async () => {
    const [hs, as] = await Promise.all([
      api.system("harness.get"),
      api.system("api.server.status"),
    ]);
    if (hs) {
      setState(hs);
      p.onChanged?.(hs);
    }
    if (as) {
      setApiStatus(as);
      setPortInput(String(as.port || 18420));
    }
  };

  useEffect(() => {
    if (!p.open) return;
    setTab(p.initialTab || "harnesses");
    setError("");
    setNotice("");
    void refresh().catch((err) =>
      setError(err instanceof Error ? err.message : String(err)),
    );
  }, [p.open, p.initialTab]);

  useEffect(() => {
    if (!p.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        e.stopPropagation();
        p.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [p.open, busy, p.onClose]);

  if (!p.open) return null;

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(""), 1600);
  };

  const resetForm = (item?: CustomHarnessConfig) => {
    if (item) {
      setEditingId(item.id);
      setName(item.name);
      setKind(item.kind);
      setDescription(item.description || "");
      setCommand(item.command || "node");
      setArgsText((item.args || []).join(" "));
      setCwd(item.cwd || "");
      setUrl(item.url || "http://127.0.0.1:8080/dovel");
      setHeadersJson(item.headers ? JSON.stringify(item.headers, null, 2) : "");
      setTimeoutMs(String(item.timeoutMs || 120000));
    } else {
      setEditingId(null);
      setName("");
      setKind("stdio");
      setDescription("");
      setCommand("node");
      setArgsText("");
      setCwd("");
      setUrl("http://127.0.0.1:8080/dovel");
      setHeadersJson("");
      setTimeoutMs("120000");
    }
    setFormOpen(true);
    setError("");
  };

  const handleSaveHarness = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let headers: Record<string, string> | undefined;
      if (kind === "http" && headersJson.trim()) {
        headers = JSON.parse(headersJson);
      }
      const parsedArgs =
        kind === "stdio" && argsText.trim()
          ? argsText.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((s) => s.replace(/^"|"$/g, "")) || []
          : [];
      const res = await api.system("harness.save", {
        ...(editingId ? { id: editingId } : {}),
        name,
        kind,
        description,
        timeoutMs: Number(timeoutMs) || 120000,
        ...(kind === "stdio"
          ? { command, args: parsedArgs, cwd: cwd.trim() || undefined }
          : { url, headers }),
      });
      setState(res.state);
      p.onChanged?.(res.state);
      setFormOpen(false);
      setNotice(`ハーネス「${res.saved.name}」を保存しました。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectHarness = async (id: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await api.system("harness.select", { id });
      setState(next);
      p.onChanged?.(next);
      setNotice(
        id === "builtin:pi"
          ? "標準ハーネス（内蔵 Pi）に切り替えました。"
          : "自前ハーネスに切り替えました。",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteHarness = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const next = await api.system("harness.delete", { id });
      setState(next);
      p.onChanged?.(next);
      setNotice("ハーネスを削除しました。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTestHarness = async (id: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api.system("harness.test", { id });
      if (res.ok) setNotice(`疎通成功: ${res.message}`);
      else setError(`接続失敗: ${res.message}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfigureApi = async (enabled: boolean) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const parsedPort = Number(portInput) || 18420;
      const next = await api.system("api.server.configure", {
        enabled,
        port: parsedPort,
      });
      setApiStatus(next);
      setNotice(
        next.running
          ? `ローカルAPIサーバーを ${next.baseUrl} で起動しました。`
          : "ローカルAPIサーバーを停止しました。",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRotateToken = async () => {
    setBusy(true);
    setError("");
    try {
      const next = await api.system("api.server.rotateToken");
      setApiStatus(next);
      setNotice("APIトークンを再生成しました。古いトークンは無効になります。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const baseUrl = apiStatus?.baseUrl || `http://127.0.0.1:${portInput || 18420}`;
  const curlExample = `curl -X POST "${baseUrl}/v1/ai/run" \\
  -H "Authorization: Bearer ${apiStatus?.token || "<TOKEN>"}" \\
  -H "Content-Type: application/json" \\
  -d '{"project_id":"${p.projectId || "<PROJECT_UUID>"}","prompt":"この場面の矛盾を指摘して"}'`;

  return (
    <div
      className="fork-studio-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) p.onClose();
      }}
    >
      <section
        className="fork-studio-modal harness-studio-modal"
        role="dialog"
        aria-modal="true"
        aria-label="AIハーネス・外部API設定"
      >
        <header className="fork-studio-header">
          <div className="fork-studio-title">
            <Cpu size={18} />
            <div>
              <h2>AIハーネス ＆ ローカルHTTP API</h2>
              <p className="muted">
                内蔵 Pi だけでなく自作ハーネス（STDIO / HTTP）への切替と、外部からAI機能を叩くローカルAPIを設定できます。
              </p>
            </div>
          </div>
          <div className="fork-studio-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "harnesses"}
              className={tab === "harnesses" ? "active" : ""}
              onClick={() => setTab("harnesses")}
            >
              <Cpu size={14} /> AIハーネス管理
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "api"}
              className={tab === "api" ? "active" : ""}
              onClick={() => setTab("api")}
            >
              <Globe size={14} /> 外部ローカルAPI
            </button>
            <button
              type="button"
              className="fork-studio-close"
              aria-label="閉じる"
              disabled={busy}
              onClick={p.onClose}
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {error && (
          <div className="fork-studio-error" role="alert">
            <AlertTriangle size={15} /> <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="harness-studio-notice" role="status">
            <Check size={15} /> <span>{notice}</span>
          </div>
        )}

        {tab === "harnesses" ? (
          <div className="fork-studio-body">
            <div className="harness-list">
              <div
                className={`harness-card${state.activeId === "builtin:pi" ? " is-active" : ""}`}
              >
                <div className="harness-card-head">
                  <div>
                    <strong>内蔵 Pi ハーネス（標準）</strong>
                    <span className="fork-badge">標準</span>
                  </div>
                  {state.activeId === "builtin:pi" ? (
                    <span className="harness-active-pill">使用中</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectHarness("builtin:pi")}
                    >
                      これを使う
                    </button>
                  )}
                </div>
                <p className="muted">
                  同梱の Pi SDK エージェント。原稿読み取り・会話圧縮・レビュー提案を標準ツールで実行します。
                </p>
              </div>

              {state.harnesses.map((item) => {
                const active = state.activeId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`harness-card${active ? " is-active" : ""}`}
                  >
                    <div className="harness-card-head">
                      <div>
                        <strong>{item.name}</strong>
                        <span className="fork-badge">
                          {item.kind === "stdio" ? "STDIO (JSONL)" : "HTTP (POST)"}
                        </span>
                      </div>
                      <div className="harness-card-actions">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTestHarness(item.id)}
                        >
                          <Play size={13} /> テスト
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => resetForm(item)}
                        >
                          編集
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteHarness(item.id)}
                        >
                          <Trash2 size={13} /> 削除
                        </button>
                        {active ? (
                          <span className="harness-active-pill">使用中</span>
                        ) : (
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={() => void handleSelectHarness(item.id)}
                          >
                            切替
                          </button>
                        )}
                      </div>
                    </div>
                    {item.description && <p className="muted">{item.description}</p>}
                    <code className="harness-endpoint-preview">
                      {item.kind === "stdio"
                        ? `${item.command} ${(item.args || []).join(" ")}`
                        : item.url}
                    </code>
                  </div>
                );
              })}
            </div>

            {!formOpen ? (
              <div className="harness-add-bar">
                <button
                  type="button"
                  className="primary"
                  onClick={() => resetForm()}
                >
                  <Plus size={14} /> 自前ハーネスを追加
                </button>
              </div>
            ) : (
              <div className="harness-form">
                <h3>{editingId ? "ハーネス設定を編集" : "新しい自前ハーネスを登録"}</h3>
                <div className="fork-form-grid">
                  <label>
                    <span>ハーネス名</span>
                    <input
                      value={name}
                      placeholder="例：俺のエージェント / Claude自作ラッパー"
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>接続方式</span>
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value as "stdio" | "http")}
                    >
                      <option value="stdio">STDIO（コマンド起動 · JSONL通信）</option>
                      <option value="http">HTTP（POST エンドポイント / ストリーム対応）</option>
                    </select>
                  </label>
                  <label className="fork-full-span">
                    <span>説明（任意）</span>
                    <input
                      value={description}
                      placeholder="例：ローカルPythonスクリプトや自作エージェントサーバー"
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>
                  {kind === "stdio" ? (
                    <>
                      <label>
                        <span>実行コマンド</span>
                        <input
                          value={command}
                          placeholder="node / python / 実行ファイルパス"
                          onChange={(e) => setCommand(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>引数（スペース区切り）</span>
                        <input
                          value={argsText}
                          placeholder="C:\scripts\my-harness.mjs"
                          onChange={(e) => setArgsText(e.target.value)}
                        />
                      </label>
                      <label className="fork-full-span">
                        <span>作業ディレクトリ（任意）</span>
                        <input
                          value={cwd}
                          placeholder="空欄なら既定"
                          onChange={(e) => setCwd(e.target.value)}
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="fork-full-span">
                        <span>エンドポイント URL</span>
                        <input
                          value={url}
                          placeholder="http://127.0.0.1:8080/dovel"
                          onChange={(e) => setUrl(e.target.value)}
                        />
                      </label>
                      <label className="fork-full-span">
                        <span>追加HTTPヘッダー JSON（任意）</span>
                        <textarea
                          rows={2}
                          value={headersJson}
                          placeholder='{"Authorization": "Bearer secret"}'
                          onChange={(e) => setHeadersJson(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <label>
                    <span>タイムアウト (ms)</span>
                    <input
                      type="number"
                      min={5000}
                      max={600000}
                      value={timeoutMs}
                      onChange={(e) => setTimeoutMs(e.target.value)}
                    />
                  </label>
                </div>
                <div className="harness-form-actions">
                  <button type="button" onClick={() => setFormOpen(false)}>
                    キャンセル
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !name.trim()}
                    onClick={() => void handleSaveHarness()}
                  >
                    保存する
                  </button>
                </div>
              </div>
            )}

            <details className="harness-samples">
              <summary>自前ハーネス作成テンプレート（Node STDIO / Python HTTP）</summary>
              <div className="harness-sample-block">
                <div className="harness-sample-head">
                  <strong>STDIO 最小ハーネス (Node.js)</strong>
                  <button
                    type="button"
                    onClick={() => copyText("stdio", STDIO_SAMPLE)}
                  >
                    <Copy size={13} />{" "}
                    {copiedKey === "stdio" ? "コピーしました" : "コピー"}
                  </button>
                </div>
                <pre>{STDIO_SAMPLE}</pre>
              </div>
              <div className="harness-sample-block">
                <div className="harness-sample-head">
                  <strong>HTTP エンドポイント最小ハーネス (Python)</strong>
                  <button
                    type="button"
                    onClick={() => copyText("http", HTTP_SAMPLE)}
                  >
                    <Copy size={13} />{" "}
                    {copiedKey === "http" ? "コピーしました" : "コピー"}
                  </button>
                </div>
                <pre>{HTTP_SAMPLE}</pre>
              </div>
            </details>
          </div>
        ) : (
          <div className="fork-studio-body">
            <div className="harness-api-card">
              <div className="harness-api-row">
                <div>
                  <strong>ローカル HTTP API サーバー（127.0.0.1 限定）</strong>
                  <p className="muted">
                    外部スクリプト・CLI・自前ツールから作品読取・検索・AI実行・差分提案登録を行えます。認証トークン必須。
                  </p>
                </div>
                <span
                  className={`harness-status-dot${apiStatus?.running ? " is-running" : ""}`}
                >
                  {apiStatus?.running ? "稼働中" : "停止中"}
                </span>
              </div>

              <div className="harness-api-controls">
                <label>
                  <span>待受ポート (1024–65535)</span>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={portInput}
                    onChange={(e) => setPortInput(e.target.value)}
                  />
                </label>
                {apiStatus?.running ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConfigureApi(true)}
                    >
                      ポート適用・再起動
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConfigureApi(false)}
                    >
                      停止する
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => void handleConfigureApi(true)}
                  >
                    APIサーバーを起動
                  </button>
                )}
              </div>

              {apiStatus && (
                <div className="harness-token-box">
                  <div className="harness-sample-head">
                    <strong>認証トークン (Authorization: Bearer ...)</strong>
                    <div className="harness-card-actions">
                      <button
                        type="button"
                        onClick={() => setShowToken((v) => !v)}
                      >
                        {showToken ? <EyeOff size={13} /> : <Eye size={13} />}{" "}
                        {showToken ? "隠す" : "表示"}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText("token", apiStatus.token)}
                      >
                        <Copy size={13} />{" "}
                        {copiedKey === "token" ? "コピー済" : "コピー"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRotateToken()}
                      >
                        <RefreshCw size={13} /> 再生成
                      </button>
                    </div>
                  </div>
                  <code>
                    {showToken
                      ? apiStatus.token
                      : `${apiStatus.token.slice(0, 10)}••••••••••••••••••••••`}
                  </code>
                </div>
              )}
            </div>

            <div className="harness-sample-block">
              <div className="harness-sample-head">
                <strong>主なエンドポイント（{baseUrl}）</strong>
                <button
                  type="button"
                  onClick={() => copyText("curl", curlExample)}
                >
                  <Copy size={13} />{" "}
                  {copiedKey === "curl" ? "コピーしました" : "curl 例をコピー"}
                </button>
              </div>
              <ul className="harness-endpoints">
                <li><code>GET /v1/health</code> — 稼働状態とハーネス情報</li>
                <li><code>GET /v1/projects</code> — 作品一覧を取得</li>
                <li><code>GET /v1/projects/:id/nodes</code> — 章・場面・設定一覧を取得</li>
                <li><code>GET /v1/projects/:id/documents/:nid</code> — 原稿本文と revision を取得</li>
                <li><code>POST /v1/projects/:id/search</code> — 作品内全文検索</li>
                <li><code>GET /v1/projects/:id/world</code> — 採用済み世界観コンテキスト取得</li>
                <li><code>POST /v1/ai/run</code> — アクティブ（または指定）ハーネスで AI 実行（<code>stream: true</code> で NDJSON）</li>
                <li><code>POST /v1/ai/stop</code> — 実行中の AI を停止</li>
                <li><code>POST /v1/projects/:id/proposals</code> — 原稿への差分提案を登録（著者承認フロー付き）</li>
              </ul>
              <pre>{curlExample}</pre>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
