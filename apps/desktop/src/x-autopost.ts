import { createHmac, randomBytes } from "node:crypto";
import {
  DEFAULT_X_TEMPLATES,
  buildXIntentUrl,
  countXWeightedLength,
  renderXProgressPost,
  truncateForX,
  type XDeliveryMode,
  type XPostEventKind,
  type XPostMetricsVars,
} from "./crunch-engine";

export {
  DEFAULT_X_TEMPLATES,
  buildXIntentUrl,
  countXWeightedLength,
  renderXProgressPost,
  truncateForX,
  type XPostMetricsVars,
};

export const X_CREDENTIAL_REFS = [
  "X_API_KEY",
  "X_API_SECRET",
  "X_ACCESS_TOKEN",
  "X_ACCESS_TOKEN_SECRET",
  "X_OAUTH2_ACCESS_TOKEN",
  "X_WEBHOOK_URL",
] as const;

export type XPostLogEntry = {
  id: string;
  ts: number;
  event: XPostEventKind;
  mode: XDeliveryMode;
  ok: boolean;
  dryRun?: boolean;
  tweetId?: string;
  text: string;
  error?: string;
};

export type XPostResult = {
  ok: boolean;
  mode: XDeliveryMode;
  dryRun?: boolean;
  text: string;
  weightedLength: number;
  intentUrl?: string;
  tweetId?: string;
  statusCode?: number;
  error?: string;
};

export function percentEncodeRFC3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function signOAuth1Header(params: {
  method: string;
  url: string;
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  accessTokenSecret: string;
  nonce?: string;
  timestamp?: string;
}): string {
  const method = params.method.toUpperCase();
  const parsedUrl = new URL(params.url);
  const baseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;
  const nonce = params.nonce || randomBytes(16).toString("hex");
  const timestamp =
    params.timestamp || String(Math.floor(Date.now() / 1000));

  const oauthParams: Array<[string, string]> = [
    ["oauth_consumer_key", params.apiKey],
    ["oauth_nonce", nonce],
    ["oauth_signature_method", "HMAC-SHA1"],
    ["oauth_timestamp", timestamp],
    ["oauth_token", params.accessToken],
    ["oauth_version", "1.0"],
  ];

  const signaturePairs: Array<[string, string]> = [...oauthParams];
  for (const [k, v] of parsedUrl.searchParams.entries()) {
    signaturePairs.push([k, v]);
  }
  const encodedPairs = signaturePairs
    .map(
      ([k, v]) =>
        [percentEncodeRFC3986(k), percentEncodeRFC3986(v)] as [string, string],
    )
    .sort((a, b) =>
      a[0] === b[0]
        ? a[1] < b[1]
          ? -1
          : a[1] > b[1]
            ? 1
            : 0
        : a[0] < b[0]
          ? -1
          : 1,
    );

  const paramString = encodedPairs.map(([k, v]) => `${k}=${v}`).join("&");
  const baseString = [
    percentEncodeRFC3986(method),
    percentEncodeRFC3986(baseUrl),
    percentEncodeRFC3986(paramString),
  ].join("&");
  const signingKey = `${percentEncodeRFC3986(params.apiSecret)}&${percentEncodeRFC3986(params.accessTokenSecret)}`;
  const signature = createHmac("sha1", signingKey)
    .update(baseString)
    .digest("base64");

  const headerPairs = [
    ...oauthParams,
    ["oauth_signature", signature] as [string, string],
  ].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  return (
    "OAuth " +
    headerPairs
      .map(
        ([k, v]) =>
          `${percentEncodeRFC3986(k)}="${percentEncodeRFC3986(v)}"`,
      )
      .join(", ")
  );
}

export function validateWebhookUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("AUTH: X_WEBHOOK_URL が設定されていません");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("SCHEMA: Webhook URL の形式が不正です");
  }
  if (parsed.username || parsed.password) {
    throw new Error("SECURITY: URL にユーザー情報を含めないでください");
  }
  const isLoopback =
    parsed.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !isLoopback) {
    throw new Error(
      "SECURITY: Webhook URL は https://（またはローカル検証用 http://localhost）のみ許可されています",
    );
  }
  return parsed.toString();
}

function sameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function evaluateAutoPostGuard(
  history: readonly XPostLogEntry[],
  opts: {
    cooldownSec: number;
    maxPerDay: number;
    text: string;
    nowMs: number;
    bypassGuard?: boolean;
  },
): { allowed: boolean; reason?: string } {
  if (opts.bypassGuard) return { allowed: true };

  const successful = history.filter((entry) => entry.ok && !entry.dryRun);
  const todayCount = successful.filter((entry) =>
    sameLocalDay(entry.ts, opts.nowMs),
  ).length;
  if (todayCount >= opts.maxPerDay) {
    return {
      allowed: false,
      reason: `本日のX自動投稿上限（${opts.maxPerDay}件）に達しています`,
    };
  }

  const latest = successful.reduce<XPostLogEntry | undefined>(
    (acc, cur) => (!acc || cur.ts > acc.ts ? cur : acc),
    undefined,
  );
  if (latest) {
    const elapsedSec = (opts.nowMs - latest.ts) / 1000;
    if (elapsedSec < opts.cooldownSec) {
      return {
        allowed: false,
        reason: `クールダウン中（あと ${Math.ceil(opts.cooldownSec - elapsedSec)}秒）`,
      };
    }
    if (elapsedSec < 3600 && latest.text.trim() === opts.text.trim()) {
      return {
        allowed: false,
        reason: "直前と同じ本文の連続投稿を抑止しました",
      };
    }
  }
  return { allowed: true };
}

function formatXApiError(status: number, detail: string): string {
  const hint =
    status === 401
      ? "認証エラー（トークンを確認してください）"
      : status === 403
        ? "権限不足または重複投稿"
        : status === 429
          ? "レート制限に達しました"
          : "";
  return `X API エラー (${status}${hint ? `・${hint}` : ""}): ${detail}`;
}

export async function postToX(params: {
  mode: XDeliveryMode;
  text: string;
  event: XPostEventKind;
  metrics?: Partial<XPostMetricsVars>;
  credentials?: {
    apiKey?: string;
    apiSecret?: string;
    accessToken?: string;
    accessTokenSecret?: string;
    oauth2AccessToken?: string;
    webhookUrl?: string;
  };
  dryRun?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<XPostResult> {
  const text = truncateForX(params.text, 280);
  if (!text) {
    return {
      ok: false,
      mode: params.mode,
      dryRun: params.dryRun,
      text: "",
      weightedLength: 0,
      error: "投稿本文が空です",
    };
  }
  const weightedLength = countXWeightedLength(text);
  const creds = params.credentials || {};
  const fetchFn = params.fetchImpl || globalThis.fetch;

  if (params.mode === "intent") {
    return {
      ok: true,
      mode: "intent",
      dryRun: params.dryRun,
      text,
      weightedLength,
      intentUrl: buildXIntentUrl(text),
    };
  }

  if (params.mode === "oauth1") {
    const apiKey = (creds.apiKey || "").trim();
    const apiSecret = (creds.apiSecret || "").trim();
    const accessToken = (creds.accessToken || "").trim();
    const accessTokenSecret = (creds.accessTokenSecret || "").trim();
    if (!apiKey || !apiSecret || !accessToken || !accessTokenSecret) {
      return {
        ok: false,
        mode: "oauth1",
        dryRun: params.dryRun,
        text,
        weightedLength,
        error:
          "AUTH: X API OAuth 1.0a 認証情報（X_API_KEY / X_API_SECRET / X_ACCESS_TOKEN / X_ACCESS_TOKEN_SECRET）が不足しています",
      };
    }
    const endpoint = "https://api.x.com/2/tweets";
    const authHeader = signOAuth1Header({
      method: "POST",
      url: endpoint,
      apiKey,
      apiSecret,
      accessToken,
      accessTokenSecret,
    });
    if (params.dryRun) {
      return { ok: true, mode: "oauth1", dryRun: true, text, weightedLength };
    }
    try {
      const resp = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(15_000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          mode: "oauth1",
          text,
          weightedLength,
          statusCode: resp.status,
          error: formatXApiError(
            resp.status,
            String(json?.detail || json?.title || resp.statusText).slice(0, 180),
          ),
        };
      }
      return {
        ok: true,
        mode: "oauth1",
        text,
        weightedLength,
        statusCode: resp.status,
        tweetId: typeof json?.data?.id === "string" ? json.data.id : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        mode: "oauth1",
        text,
        weightedLength,
        error: `X API 送信に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  if (params.mode === "oauth2") {
    const token = (creds.oauth2AccessToken || "").trim();
    if (!token) {
      return {
        ok: false,
        mode: "oauth2",
        dryRun: params.dryRun,
        text,
        weightedLength,
        error: "AUTH: X_OAUTH2_ACCESS_TOKEN が設定されていません",
      };
    }
    if (params.dryRun) {
      return { ok: true, mode: "oauth2", dryRun: true, text, weightedLength };
    }
    try {
      const resp = await fetchFn("https://api.x.com/2/tweets", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(15_000),
      });
      const json: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          ok: false,
          mode: "oauth2",
          text,
          weightedLength,
          statusCode: resp.status,
          error: formatXApiError(
            resp.status,
            String(json?.detail || json?.title || resp.statusText).slice(0, 180),
          ),
        };
      }
      return {
        ok: true,
        mode: "oauth2",
        text,
        weightedLength,
        statusCode: resp.status,
        tweetId: typeof json?.data?.id === "string" ? json.data.id : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        mode: "oauth2",
        text,
        weightedLength,
        error: `X API 送信に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // webhook mode (IFTTT / Make / Zapier / Discord / custom relay)
  let safeWebhook: string;
  try {
    safeWebhook = validateWebhookUrl(creds.webhookUrl || "");
  } catch (err) {
    return {
      ok: false,
      mode: "webhook",
      dryRun: params.dryRun,
      text,
      weightedLength,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (params.dryRun) {
    return { ok: true, mode: "webhook", dryRun: true, text, weightedLength };
  }
  try {
    const resp = await fetchFn(safeWebhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        content: text,
        value1: text,
        event: params.event,
        metrics: params.metrics || {},
        timestamp: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!resp.ok) {
      return {
        ok: false,
        mode: "webhook",
        text,
        weightedLength,
        statusCode: resp.status,
        error: `Webhook エラー (${resp.status} ${resp.statusText})`,
      };
    }
    return {
      ok: true,
      mode: "webhook",
      text,
      weightedLength,
      statusCode: resp.status,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "webhook",
      text,
      weightedLength,
      error: `Webhook 送信に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
