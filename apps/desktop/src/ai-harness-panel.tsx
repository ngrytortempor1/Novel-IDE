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
  KeyRound,
  FolderSearch,
  Terminal,
  Download,
} from "lucide-react";
import {
  HARNESS_PRESETS,
  type CliOutputMode,
  type CliPromptDelivery,
  type CustomHarnessKind,
  type HarnessPreset,
} from "./harness-registry";
import {
  DSH_API_PROTOCOLS,
  DSH_API_PROTOCOL_LABELS,
  DSH_PROVIDER_PRESETS,
  type ApiProfile,
  type DshApiProtocol,
  type DshProviderPreset,
} from "./dsh-api-profiles";

export type CustomHarnessConfig = {
  id: string;
  name: string;
  kind: CustomHarnessKind;
  description?: string;
  command?: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  promptDelivery?: CliPromptDelivery;
  outputMode?: CliOutputMode;
  passHostEnv?: boolean;
  url?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
};

export type HarnessRegistryState = {
  schema_version: 1;
  activeId: string;
  harnesses: CustomHarnessConfig[];
};

export type CredentialInfoView = {
  ref: string;
  configured: boolean;
  source?: string;
  masked?: string;
  writable: boolean;
};

export type DshSyncInfo = {
  found: boolean;
  path: string;
  syncedCount: number;
  defaultModel?: { provider?: string; model?: string; reasoningEffort?: string } | null;
};

export type ApiProfileWithKeyStatus = ApiProfile & {
  hasKey?: boolean;
  keySource?: string;
  keyMasked?: string;
};

export type ApiProfileState = {
  schema_version: 1;
  activeId: string;
  profiles: ApiProfileWithKeyStatus[];
  credentials?: CredentialInfoView[];
  dshSync?: DshSyncInfo;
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

type DetectedCli = {
  name: string;
  found: boolean;
  path: string;
};

type Props = {
  open: boolean;
  initialTab?: "harnesses" | "providers" | "api";
  projectId?: string;
  onChanged?: (state: HarnessRegistryState) => void;
  onApiProfilesChanged?: (state: ApiProfileState) => void;
  onSelectCustomApiProvider?: () => void;
  onClose: () => void;
};

const api = window.novel;

const STDIO_SAMPLE = `// Novel IDE 最小自前ハーネス (Node.js STDIO / JSONL)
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

function parseEnvLines(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1);
    if (k) out[k] = v;
  }
  return out;
}

function formatEnvLines(env?: Record<string, string>): string {
  if (!env) return "";
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

export function AIHarnessModal(p: Props) {
  const [tab, setTab] = useState<"harnesses" | "providers" | "api">(
    p.initialTab || "harnesses",
  );
  const [state, setState] = useState<HarnessRegistryState>({
    schema_version: 1,
    activeId: "builtin:pi",
    harnesses: [],
  });
  const [detectedClis, setDetectedClis] = useState<DetectedCli[]>([]);
  const [apiProfileState, setApiProfileState] = useState<ApiProfileState>({
    schema_version: 1,
    activeId: "",
    profiles: [],
  });
  const [dshCandidates, setDshCandidates] = useState<Array<Omit<ApiProfile, "id">>>([]);
  const [apiStatus, setApiStatus] = useState<LocalApiStatus | null>(null);
  const [portInput, setPortInput] = useState("18420");
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");

  // Harness Add/Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CustomHarnessKind>("cli");
  const [description, setDescription] = useState("");
  const [command, setCommand] = useState("vibe");
  const [argsText, setArgsText] = useState(
    '--prompt-file "{{prompt_file}}" --output streaming --auto-approve',
  );
  const [cwd, setCwd] = useState("{{project_dir}}");
  const [envText, setEnvText] = useState("");
  const [promptDelivery, setPromptDelivery] = useState<CliPromptDelivery>("file");
  const [outputMode, setOutputMode] = useState<CliOutputMode>("vibe-streaming");
  const [passHostEnv, setPassHostEnv] = useState(true);
  const [url, setUrl] = useState("http://127.0.0.1:8080/dovel");
  const [headersJson, setHeadersJson] = useState("");
  const [timeoutMs, setTimeoutMs] = useState("300000");

  // API Profile form state (DSH compatible)
  const [profEditingId, setProfEditingId] = useState<string | null>(null);
  const [profFormOpen, setProfFormOpen] = useState(false);
  const [profName, setProfName] = useState("");
  const [profProtocol, setProfProtocol] = useState<DshApiProtocol>("openai-completions");
  const [profBaseUrl, setProfBaseUrl] = useState("https://api.deepseek.com/v1");
  const [profModel, setProfModel] = useState("deepseek-chat");
  const [profProviderRoute, setProfProviderRoute] = useState("");
  const [profApiKeyEnv, setProfApiKeyEnv] = useState("");
  const [profApiKey, setProfApiKey] = useState("");
  const [profHasSavedKey, setProfHasSavedKey] = useState(false);
  const [profContextWindow, setProfContextWindow] = useState("128000");
  const [profMaxTokens, setProfMaxTokens] = useState("8192");
  const [profReasoning, setProfReasoning] = useState(false);
  const [profHeadersJson, setProfHeadersJson] = useState("");
  const [credDrafts, setCredDrafts] = useState<Record<string, string>>({});

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refresh = async () => {
    const [hs, as, ap, clis] = await Promise.all([
      api.system("harness.get"),
      api.system("api.server.status"),
      api.system("api_profile.list").catch(() => null),
      api.system("harness.detectCli").catch(() => []),
    ]);
    if (hs) {
      setState(hs);
      p.onChanged?.(hs);
    }
    if (as) {
      setApiStatus(as);
      setPortInput(String(as.port || 18420));
    }
    if (ap) {
      setApiProfileState(ap);
      p.onApiProfilesChanged?.(ap);
    }
    if (Array.isArray(clis)) {
      setDetectedClis(clis);
    }
  };

  useEffect(() => {
    if (!p.open) return;
    setTab(p.initialTab || "harnesses");
    setError("");
    setNotice("");
    setDshCandidates([]);
    void refresh().catch((err) =>
      setError(err instanceof Error ? err.message : String(err)),
    );
  }, [p.open, p.initialTab]);

  useEffect(() => {
    if (!p.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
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

  const detectPathFor = (cliName: string) =>
    detectedClis.find((c) => c.name === cliName);

  const resetForm = (item?: CustomHarnessConfig) => {
    if (item) {
      setEditingId(item.id);
      setName(item.name);
      setKind(item.kind);
      setDescription(item.description || "");
      setCommand(item.command || "node");
      setArgsText((item.args || []).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" "));
      setCwd(item.cwd || "");
      setEnvText(formatEnvLines(item.env));
      setPromptDelivery(item.promptDelivery || "file");
      setOutputMode(item.outputMode || "text");
      setPassHostEnv(item.passHostEnv !== false);
      setUrl(item.url || "http://127.0.0.1:8080/dovel");
      setHeadersJson(item.headers ? JSON.stringify(item.headers, null, 2) : "");
      setTimeoutMs(String(item.timeoutMs || 120000));
    } else {
      setEditingId(null);
      setName("");
      setKind("cli");
      setDescription("");
      setCommand("vibe");
      setArgsText('--prompt-file "{{prompt_file}}" --output streaming --auto-approve');
      setCwd("{{project_dir}}");
      setEnvText("");
      setPromptDelivery("file");
      setOutputMode("vibe-streaming");
      setPassHostEnv(true);
      setUrl("http://127.0.0.1:8080/dovel");
      setHeadersJson("");
      setTimeoutMs("300000");
    }
    setFormOpen(true);
    setError("");
  };

  const applyHarnessPresetToForm = (preset: HarnessPreset) => {
    const detected = detectPathFor(preset.cliName);
    setEditingId(null);
    setName(preset.name);
    setKind(preset.kind);
    setDescription(preset.description || "");
    setCommand(detected?.found && detected.path ? detected.path : preset.command || "");
    setArgsText(
      (preset.args || []).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" "),
    );
    setCwd(preset.cwd || "{{project_dir}}");
    setEnvText(formatEnvLines(preset.env));
    setPromptDelivery(preset.promptDelivery || "file");
    setOutputMode(preset.outputMode || "text");
    setPassHostEnv(preset.passHostEnv !== false);
    setTimeoutMs(String(preset.timeoutMs || 300000));
    setFormOpen(true);
    setError("");
  };

  const quickInstallPreset = async (preset: HarnessPreset) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const detected = detectPathFor(preset.cliName);
      const res = await api.system("harness.save", {
        name: preset.name,
        kind: preset.kind,
        description: preset.description,
        command: detected?.found && detected.path ? detected.path : preset.command,
        args: preset.args,
        cwd: preset.cwd,
        promptDelivery: preset.promptDelivery,
        outputMode: preset.outputMode,
        passHostEnv: preset.passHostEnv,
        timeoutMs: preset.timeoutMs,
      });
      const selected = await api.system("harness.select", { id: res.saved.id });
      setState(selected);
      p.onChanged?.(selected);
      setNotice(
        detected?.found
          ? `「${res.saved.name}」を追加して有効化しました（コマンド検出済み: ${detected.path}）。`
          : `「${res.saved.name}」を追加して有効化しました。PATHに無い場合は「編集」から実行ファイルを参照指定してください。`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePickCommand = async () => {
    try {
      const picked = await api.system("harness.pickCommand");
      if (picked && !picked.cancelled && picked.path) {
        setCommand(picked.path);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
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
        (kind === "stdio" || kind === "cli") && argsText.trim()
          ? argsText.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((s) => s.replace(/^"|"$/g, "")) || []
          : [];
      const envObj = parseEnvLines(envText);
      const res = await api.system("harness.save", {
        ...(editingId ? { id: editingId } : {}),
        name,
        kind,
        description,
        timeoutMs: Number(timeoutMs) || 120000,
        ...(kind === "cli"
          ? {
              command,
              args: parsedArgs,
              cwd: cwd.trim() || undefined,
              ...(Object.keys(envObj).length ? { env: envObj } : {}),
              promptDelivery,
              outputMode,
              passHostEnv,
            }
          : kind === "stdio"
            ? {
                command,
                args: parsedArgs,
                cwd: cwd.trim() || undefined,
                ...(Object.keys(envObj).length ? { env: envObj } : {}),
              }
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
          : "カスタムハーネスに切り替えました。",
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

  // --- API Profile handlers ---
  const resetProfileForm = (item?: ApiProfileWithKeyStatus) => {
    if (item) {
      setProfEditingId(item.id);
      setProfName(item.name);
      setProfProtocol(item.api);
      setProfBaseUrl(item.baseUrl);
      setProfModel(item.model);
      setProfProviderRoute(item.providerRoute || "");
      setProfApiKeyEnv(item.apiKeyEnv || "");
      setProfApiKey("");
      setProfHasSavedKey(Boolean(item.hasKey));
      setProfContextWindow(String(item.contextWindow || 128000));
      setProfMaxTokens(String(item.maxTokens || 8192));
      setProfReasoning(Boolean(item.reasoning));
      setProfHeadersJson(item.headers ? JSON.stringify(item.headers, null, 2) : "");
    } else {
      setProfEditingId(null);
      setProfName("");
      setProfProtocol("openai-completions");
      setProfBaseUrl("https://api.deepseek.com/v1");
      setProfModel("deepseek-chat");
      setProfProviderRoute("");
      setProfApiKeyEnv("");
      setProfApiKey("");
      setProfHasSavedKey(false);
      setProfContextWindow("128000");
      setProfMaxTokens("8192");
      setProfReasoning(false);
      setProfHeadersJson("");
    }
    setProfFormOpen(true);
    setError("");
  };

  const applyApiPreset = (preset: DshProviderPreset) => {
    setProfEditingId(null);
    setProfName(preset.name);
    setProfProtocol(preset.api);
    setProfBaseUrl(preset.baseUrl);
    setProfModel(preset.model);
    setProfProviderRoute(preset.providerRoute || "");
    setProfApiKeyEnv(preset.apiKeyEnv || "");
    setProfApiKey("");
    setProfHasSavedKey(false);
    setProfContextWindow(String(preset.contextWindow || 128000));
    setProfMaxTokens(String(preset.maxTokens || 8192));
    setProfReasoning(Boolean(preset.reasoning));
    setProfHeadersJson("");
    setProfFormOpen(true);
    setError("");
  };

  const handleSaveApiProfile = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      let headers: Record<string, string> | undefined;
      if (profHeadersJson.trim()) {
        headers = JSON.parse(profHeadersJson);
      }
      const res = await api.system("api_profile.save", {
        ...(profEditingId ? { id: profEditingId } : {}),
        name: profName,
        api: profProtocol,
        baseUrl: profBaseUrl,
        model: profModel,
        ...(profProviderRoute.trim() ? { providerRoute: profProviderRoute.trim() } : {}),
        ...(profApiKeyEnv.trim() ? { apiKeyEnv: profApiKeyEnv.trim() } : {}),
        contextWindow: Number(profContextWindow) || 128000,
        maxTokens: Number(profMaxTokens) || 8192,
        reasoning: profReasoning,
        ...(headers ? { headers } : {}),
        ...(profApiKey.trim() ? { apiKey: profApiKey.trim() } : {}),
      });
      setApiProfileState(res.state);
      p.onApiProfilesChanged?.(res.state);
      setProfFormOpen(false);
      setProfApiKey("");
      setNotice(`APIプロファイル「${res.saved.name}」を保存しました。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSyncDsh = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await api.system("api_profile.syncDsh");
      if (next) {
        setApiProfileState(next);
        p.onApiProfilesChanged?.(next);
        setNotice(
          next.dshSync?.found
            ? `DSH設定から ${next.dshSync.syncedCount} 件のモデルを自動同期しました。`
            : "DSH設定 (~/.dsh/profiles/desktop/cordis.patch.yml) は見つかりませんでした。",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCredRef = async (refName: string) => {
    const val = (credDrafts[refName] || "").trim();
    if (!val) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await api.system("credentials.set", { ref: refName, value: val });
      if (next) {
        setApiProfileState(next);
        p.onApiProfilesChanged?.(next);
      }
      setCredDrafts((prev) => ({ ...prev, [refName]: "" }));
      setNotice(`${refName} を OS 暗号化ストレージに保存しました。該当する全モデルに自動適用されます。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnsetCredRef = async (refName: string) => {
    setBusy(true);
    setError("");
    try {
      const next = await api.system("credentials.unset", { ref: refName });
      if (next) {
        setApiProfileState(next);
        p.onApiProfilesChanged?.(next);
      }
      setNotice(`${refName} の個別保存値を削除しました（DSH / 環境変数が残っていればそちらを自動参照します）。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectApiProfile = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const next = await api.system("api_profile.select", { id });
      setApiProfileState(next);
      p.onApiProfilesChanged?.(next);
      p.onSelectCustomApiProvider?.();
      setNotice("使用するAPIプロファイルを切り替えました（AI接続先もカスタムAPIに設定済み）。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteApiProfile = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const next = await api.system("api_profile.delete", { id });
      setApiProfileState(next);
      p.onApiProfilesChanged?.(next);
      setNotice("APIプロファイルを削除しました。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveProfileKey = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await api.system("api_profile.key.remove", { id });
      setProfHasSavedKey(false);
      await refresh();
      setNotice("保存済みAPIキーを削除しました。");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTestApiProfile = async (id: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api.system("api_profile.test", { id });
      if (res.ok) setNotice(res.message);
      else setError(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportFromDsh = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api.system("api_profile.importDsh");
      if (!res?.found) {
        setError(`DSH設定ファイルが見つかりませんでした (${res?.path || "~/.dsh/profiles/desktop/cordis.patch.yml"})`);
      } else if (!res.profiles?.length) {
        setNotice("DSH設定にインポート可能なカスタムプロバイダーが見つかりませんでした。");
      } else {
        setDshCandidates(res.profiles);
        setNotice(`DSH設定から ${res.profiles.length} 件のモデル設定を検出しました（APIキーはOS保護のため取り込まれません。下の候補から選択してください）。`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportCandidate = async (candidate: Omit<ApiProfile, "id">) => {
    setBusy(true);
    setError("");
    try {
      const res = await api.system("api_profile.save", candidate);
      setApiProfileState(res.state);
      p.onApiProfilesChanged?.(res.state);
      setNotice(`「${res.saved.name}」を取り込みました。「編集」からAPIキーを設定すると利用できます。`);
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
        aria-labelledby="ai-harness-title"
        tabIndex={-1}
      >
        <header className="fork-studio-header">
          <div className="fork-studio-title">
            <Cpu size={18} aria-hidden="true" />
            <div>
              <h2 id="ai-harness-title">AIハーネス・外部API設定</h2>
              <p className="muted">
                CLIエージェント接続や互換API形式（5形式）の接続先を管理します。
              </p>
            </div>
          </div>
          <div className="fork-studio-tabs" role="tablist" aria-label="AI設定の切替">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "harnesses"}
              className={tab === "harnesses" ? "active" : ""}
              onClick={() => setTab("harnesses")}
            >
              <Terminal size={14} aria-hidden="true" /> ハーネス (Vibe / CLI)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "providers"}
              className={tab === "providers" ? "active" : ""}
              onClick={() => setTab("providers")}
            >
              <KeyRound size={14} aria-hidden="true" /> API形式 (DSH互換)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "api"}
              className={tab === "api" ? "active" : ""}
              onClick={() => setTab("api")}
            >
              <Globe size={14} aria-hidden="true" /> 外部ローカルAPI
            </button>
            <button
              type="button"
              className="fork-studio-close"
              title="閉じる"
              aria-label="閉じる"
              disabled={busy}
              onClick={p.onClose}
            >
              <X size={16} aria-hidden="true" />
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
          <div className="fork-studio-body" role="tabpanel" aria-label="ハーネス設定">
            <div className="harness-preset-box">
              <div className="harness-preset-header">
                <strong>かんたん1クリック追加（Vibe・外部CLI・自作スクリプト）</strong>
                <span className="muted">
                  ラッパースクリプト不要で、CLIツールをそのままAIハーネスとして呼び出せます。
                </span>
              </div>
              <div className="harness-preset-grid">
                {HARNESS_PRESETS.map((preset) => {
                  const detected = detectPathFor(preset.cliName);
                  return (
                    <div key={preset.presetId} className="harness-preset-card">
                      <div className="harness-preset-card-top">
                        <strong>{preset.badge}</strong>
                        <span
                          className={`harness-cli-pill${detected?.found ? " is-found" : ""}`}
                          title={detected?.path || `${preset.cliName} は PATH に見つかりませんでした`}
                        >
                          {detected?.found ? `${preset.cliName} 検出済み` : `${preset.cliName} 未検出`}
                        </span>
                      </div>
                      <p className="muted">{preset.description}</p>
                      <div className="harness-preset-actions">
                        <button
                          type="button"
                          className="primary"
                          disabled={busy}
                          onClick={() => void quickInstallPreset(preset)}
                        >
                          <Plus size={13} /> 1クリックで追加して使う
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => applyHarnessPresetToForm(preset)}
                        >
                          調整して追加
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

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
                  同梱の Pi SDK エージェント。DSH互換5種APIプロファイル・OpenAI・ChatGPTプラン・ローカルモデルすべてに対応し、原稿読取ツールを使えます。
                </p>
              </div>

              {state.harnesses.map((item) => {
                const active = state.activeId === item.id;
                const kindLabel =
                  item.kind === "cli"
                    ? `CLI (${item.outputMode || "text"})`
                    : item.kind === "stdio"
                      ? "STDIO (JSONL)"
                      : "HTTP (POST)";
                return (
                  <div
                    key={item.id}
                    className={`harness-card${active ? " is-active" : ""}`}
                  >
                    <div className="harness-card-head">
                      <div>
                        <strong>{item.name}</strong>
                        <span className="fork-badge">{kindLabel}</span>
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
                      {item.kind === "http"
                        ? item.url
                        : `${item.command} ${(item.args || []).join(" ")}`}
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
                  <Plus size={14} /> カスタムハーネスを手動で追加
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
                      placeholder="例：Mistral Vibe / 自作Pythonエージェント"
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>接続方式</span>
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value as CustomHarnessKind)}
                    >
                      <option value="cli">CLI（Vibe / Claude / Codex / 汎用コマンド · かんたん）</option>
                      <option value="stdio">STDIO（JSONL 双方向プロトコル）</option>
                      <option value="http">HTTP（POST エンドポイント）</option>
                    </select>
                  </label>
                  <label className="fork-full-span">
                    <span>説明（任意）</span>
                    <input
                      value={description}
                      placeholder="例：Mistral Vibe CLI や自作スクリプト"
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>
                  {kind === "cli" || kind === "stdio" ? (
                    <>
                      <label>
                        <span>実行コマンド</span>
                        <div className="harness-inline-row">
                          <input
                            value={command}
                            placeholder="vibe / python / node / 実行ファイルパス"
                            onChange={(e) => setCommand(e.target.value)}
                          />
                          <button
                            type="button"
                            onClick={() => void handlePickCommand()}
                            title="実行ファイルを参照"
                          >
                            <FolderSearch size={14} /> 参照…
                          </button>
                        </div>
                      </label>
                      <label>
                        <span>引数（スペース区切り · {"{{prompt_file}}"} 等が利用可）</span>
                        <input
                          value={argsText}
                          placeholder='--prompt-file "{{prompt_file}}" --output streaming --auto-approve'
                          onChange={(e) => setArgsText(e.target.value)}
                        />
                      </label>
                      <label>
                        <span>作業ディレクトリ（任意 · {"{{project_dir}}"} で作品フォルダ）</span>
                        <input
                          value={cwd}
                          placeholder="{{project_dir}}"
                          onChange={(e) => setCwd(e.target.value)}
                        />
                      </label>
                      {kind === "cli" && (
                        <>
                          <label>
                            <span>プロンプトの渡し方</span>
                            <select
                              value={promptDelivery}
                              onChange={(e) =>
                                setPromptDelivery(e.target.value as CliPromptDelivery)
                              }
                            >
                              <option value="file">一時ファイル ({"{{prompt_file}}"} · 長文安全)</option>
                              <option value="stdin">標準入力 (stdin)</option>
                              <option value="arg">コマンド引数 ({"{{prompt}}"})</option>
                            </select>
                          </label>
                          <label>
                            <span>出力の読み取り形式</span>
                            <select
                              value={outputMode}
                              onChange={(e) =>
                                setOutputMode(e.target.value as CliOutputMode)
                              }
                            >
                              <option value="vibe-streaming">Mistral Vibe ストリーミング / JSON</option>
                              <option value="json-lines">汎用 JSON Lines</option>
                              <option value="text">プレーンテキスト（標準出力そのまま）</option>
                            </select>
                          </label>
                        </>
                      )}
                      <label className="fork-full-span">
                        <span>追加環境変数（任意 · 1行1件 KEY=VALUE 形式）</span>
                        <textarea
                          rows={2}
                          value={envText}
                          placeholder={"MISTRAL_API_KEY=...\nMY_CUSTOM_FLAG=1"}
                          onChange={(e) => setEnvText(e.target.value)}
                        />
                      </label>
                      {kind === "cli" && (
                        <label className="checkbox fork-full-span">
                          <input
                            type="checkbox"
                            checked={passHostEnv}
                            onChange={(e) => setPassHostEnv(e.target.checked)}
                          />
                          <span>
                            PCのユーザー環境変数（USERPROFILE / ~/.vibe 設定・*_API_KEY）を引き継ぐ（推奨）
                          </span>
                        </label>
                      )}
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
        ) : tab === "providers" ? (
          <div className="fork-studio-body" role="tabpanel" aria-label="API形式設定">
            <div className="harness-preset-box">
              <div className="harness-preset-header">
                <div>
                  <strong>DSH 自動連携・共通APIキー管理（参照名ベース）</strong>
                  <div className="muted">
                    DSH (<code>~/.dsh/</code>)・OS環境変数・<code>.env</code>・暗号化保管庫（Vault）から必要なAPIキーを自動解決します。
                    {apiProfileState.dshSync?.found
                      ? `（DSH自動同期済み: ${apiProfileState.dshSync.syncedCount}モデル）`
                      : ""}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSyncDsh()}
                >
                  <RefreshCw size={13} /> DSH設定を再同期
                </button>
              </div>
              {apiProfileState.credentials && apiProfileState.credentials.length > 0 && (
                <div className="dsh-cred-vault-list">
                  {apiProfileState.credentials.map((c) => {
                    const sourceLabel =
                      c.source === "dsh-credentials"
                        ? "DSH (.credentials.yaml)"
                        : c.source === "novel-vault"
                          ? "暗号化保管庫（Vault）"
                          : c.source === "env"
                            ? "環境変数"
                            : c.source === "workspace-env"
                              ? "作品 .env"
                              : c.source === "dsh-env"
                                ? "DSH .env"
                                : "";
                    return (
                      <div key={c.ref} className="dsh-cred-vault-row">
                        <div className="dsh-cred-vault-meta">
                          <code>{c.ref}</code>
                          <span
                            className={`harness-cli-pill${c.configured ? " is-found" : ""}`}
                          >
                            {c.configured ? `✓ ${sourceLabel}` : "未設定"}
                          </span>
                          {c.masked && <small className="muted">{c.masked}</small>}
                        </div>
                        <div className="dsh-cred-vault-actions">
                          <input
                            type="password"
                            aria-label={`${c.ref} のAPIキー`}
                            autoComplete="off"
                            value={credDrafts[c.ref] || ""}
                            placeholder="上書き・新規保存するキーを入力"
                            onChange={(e) =>
                              setCredDrafts((prev) => ({
                                ...prev,
                                [c.ref]: e.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            disabled={busy || !(credDrafts[c.ref] || "").trim()}
                            onClick={() => void handleSaveCredRef(c.ref)}
                          >
                            保存
                          </button>
                          {c.source === "novel-vault" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUnsetCredRef(c.ref)}
                            >
                              解除
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="harness-preset-box">
              <div className="harness-preset-header">
                <strong>DSH互換 5種API形式プリセット</strong>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleImportFromDsh()}
                >
                  <Download size={13} /> DSH候補を一覧表示
                </button>
              </div>
              <div className="dsh-preset-pills">
                {DSH_PROVIDER_PRESETS.map((preset) => (
                  <button
                    key={preset.presetId}
                    type="button"
                    disabled={busy}
                    title={preset.description}
                    onClick={() => applyApiPreset(preset)}
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>
              {dshCandidates.length > 0 && (
                <div className="dsh-import-list">
                  {dshCandidates.map((cand, idx) => (
                    <div key={`${cand.model}-${idx}`} className="dsh-import-row">
                      <div>
                        <strong>{cand.name}</strong>{" "}
                        <span className="fork-badge">{cand.api}</span>
                        <div className="muted">
                          {cand.baseUrl} · {cand.model}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => void handleImportCandidate(cand)}
                      >
                        取り込む
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="harness-list">
              {apiProfileState.profiles.map((prof) => {
                const isActive = apiProfileState.activeId === prof.id;
                const keyBadgeText = !prof.hasKey
                  ? "キー未設定"
                  : prof.keySource === "dsh-credentials"
                    ? "✓ DSH自動認証"
                    : prof.keySource === "env" ||
                        prof.keySource === "workspace-env" ||
                        prof.keySource === "dsh-env"
                      ? "✓ 環境変数認証"
                      : prof.keySource === "novel-vault"
                        ? "✓ Vault共通キー"
                        : "✓ 個別キー済み";
                return (
                  <div
                    key={prof.id}
                    className={`harness-card${isActive ? " is-active" : ""}`}
                  >
                    <div className="harness-card-head">
                      <div>
                        <strong>{prof.name}</strong>
                        <span className="fork-badge">{prof.api}</span>
                        {prof.source === "dsh-auto" && (
                          <span className="fork-badge">DSH同期</span>
                        )}
                        <span
                          className={`harness-cli-pill${prof.hasKey ? " is-found" : ""}`}
                          title={prof.keyMasked ? `保存済みキー: ${prof.keyMasked}` : undefined}
                        >
                          {keyBadgeText}
                        </span>
                      </div>
                      <div className="harness-card-actions">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTestApiProfile(prof.id)}
                        >
                          <Play size={13} /> テスト
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => resetProfileForm(prof)}
                        >
                          編集
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteApiProfile(prof.id)}
                        >
                          <Trash2 size={13} /> 削除
                        </button>
                        {isActive ? (
                          <span className="harness-active-pill">使用中</span>
                        ) : (
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={() => void handleSelectApiProfile(prof.id)}
                          >
                            これを使う
                          </button>
                        )}
                      </div>
                    </div>
                    <code className="harness-endpoint-preview">
                      {prof.baseUrl} · モデル: {prof.model}
                      {prof.apiKeyEnv ? ` · 参照キー: ${prof.apiKeyEnv}` : ""}
                      {prof.reasoning ? " · 推論対応" : ""}
                    </code>
                  </div>
                );
              })}
              {!apiProfileState.profiles.length && (
                <p className="muted">
                  まだカスタムAPIプロファイルはありません。上のプリセット（DeepSeek / Mistral / Claude / Gemini 等）や DSH取り込みから追加できます。
                </p>
              )}
            </div>

            {!profFormOpen ? (
              <div className="harness-add-bar">
                <button
                  type="button"
                  className="primary"
                  onClick={() => resetProfileForm()}
                >
                  <Plus size={14} /> 新しいAPIプロファイルを追加
                </button>
              </div>
            ) : (
              <div className="harness-form">
                <h3>
                  {profEditingId
                    ? "APIプロファイルを編集"
                    : "新しいAPIプロファイルを作成（DSH互換5形式）"}
                </h3>
                <div className="fork-form-grid">
                  <label>
                    <span>プロファイル名</span>
                    <input
                      value={profName}
                      placeholder="例：DeepSeek V3 / Mistral Devstral / Claude Sonnet"
                      onChange={(e) => setProfName(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>APIプロトコル形式（DSH対応5種）</span>
                    <select
                      value={profProtocol}
                      onChange={(e) =>
                        setProfProtocol(e.target.value as DshApiProtocol)
                      }
                    >
                      {DSH_API_PROTOCOLS.map((proto) => (
                        <option key={proto} value={proto}>
                          {DSH_API_PROTOCOL_LABELS[proto]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Base URL（エンドポイント）</span>
                    <input
                      value={profBaseUrl}
                      placeholder="https://api.deepseek.com/v1"
                      onChange={(e) => setProfBaseUrl(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>モデル ID</span>
                    <input
                      value={profModel}
                      placeholder="deepseek-v4-1-flash-1017 / zai-glm-5-3 / claude-sonnet-4-20250514"
                      onChange={(e) => setProfModel(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>参照APIキー名 / 環境変数（任意 · DSH互換）</span>
                    <input
                      value={profApiKeyEnv}
                      placeholder="例：MISTRAL_API_KEY / DEEPSEEK_API_KEY"
                      onChange={(e) => setProfApiKeyEnv(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>プロバイダールート名（任意）</span>
                    <input
                      value={profProviderRoute}
                      placeholder="例：mistral / deepseek / anthropic"
                      onChange={(e) => setProfProviderRoute(e.target.value)}
                    />
                  </label>
                  <label className="fork-full-span">
                    <span>
                      プロファイル個別APIキー（未入力でも上の共通キー・DSHから自動解決 ·{" "}
                      {profHasSavedKey ? "現在利用可能" : "未設定"}）
                    </span>
                    <div className="harness-inline-row">
                      <input
                        type="password"
                        value={profApiKey}
                        placeholder={
                          profHasSavedKey
                            ? "個別上書きする場合のみ入力（空欄なら共通/DSHキー使用）"
                            : "sk-... (ローカルOllama等なら空欄可)"
                        }
                        onChange={(e) => setProfApiKey(e.target.value)}
                      />
                      {profEditingId && profHasSavedKey && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveProfileKey(profEditingId)}
                        >
                          個別キー削除
                        </button>
                      )}
                    </div>
                  </label>
                  <label>
                    <span>コンテキスト長（Context Window）</span>
                    <input
                      type="number"
                      min={2048}
                      max={4000000}
                      value={profContextWindow}
                      onChange={(e) => setProfContextWindow(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>最大出力トークン（Max Output Tokens）</span>
                    <input
                      type="number"
                      min={256}
                      max={1000000}
                      value={profMaxTokens}
                      onChange={(e) => setProfMaxTokens(e.target.value)}
                    />
                  </label>
                  <label className="checkbox fork-full-span">
                    <input
                      type="checkbox"
                      checked={profReasoning}
                      onChange={(e) => setProfReasoning(e.target.checked)}
                    />
                    <span>推論（Reasoning / Thinking）対応モデルとして扱う</span>
                  </label>
                  <label className="fork-full-span">
                    <span>カスタムHTTPヘッダー JSON（任意）</span>
                    <textarea
                      rows={2}
                      value={profHeadersJson}
                      placeholder='{"HTTP-Referer": "https://example.com"}'
                      onChange={(e) => setProfHeadersJson(e.target.value)}
                    />
                  </label>
                </div>
                <div className="harness-form-actions">
                  <button type="button" onClick={() => setProfFormOpen(false)}>
                    キャンセル
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !profName.trim() || !profBaseUrl.trim() || !profModel.trim()}
                    onClick={() => void handleSaveApiProfile()}
                  >
                    保存する
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="fork-studio-body" role="tabpanel" aria-label="外部ローカルAPI">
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
                        <Copy size={13} aria-hidden="true" />{" "}
                        {copiedKey === "token" ? "コピー済み" : "コピー"}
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
