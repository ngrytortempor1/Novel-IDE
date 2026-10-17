import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { spawn } from "node:child_process";
import path from "node:path";

export function publicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 &&
        (b === 168 || (b === 0 && c === 0) || (b === 88 && c === 99))) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (isIP(address) === 6) {
    const s = address.toLowerCase();
    // Global unicast only; exclude documentation, transition and special-use /23.
    const head = s.split(":");
    const first = parseInt(head[0], 16);
    const second = parseInt(head[1] || "0", 16);
    return (
      first >= 0x2000 &&
      first <= 0x3fff &&
      !(first === 0x2001 && second === 0xdb8) &&
      first !== 0x2002 &&
      !(first === 0x2001 && second < 0x200) &&
      !(first === 0x3fff && second < 0x1000)
    );
  }
  return false;
}
export function webURL(raw: string) {
  const url = new URL(raw);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href.length > 4096 ||
    !["", "80", "443"].includes(url.port)
  )
    throw Error("NETWORK: 公開されたHTTP(S)資料を指定してください");
  url.hash = "";
  return url;
}
export class ResearchNetwork {
  constructor(
    private directory: string,
    private searchKey: () => string,
    private resolveAddresses: (
      hostname: string,
    ) => Promise<{ address: string; family: number }[]> = (hostname) =>
      lookup(hostname, { all: true }),
  ) {}
  private async request(
    raw: string,
    signal: AbortSignal,
    headers: Record<string, string> = {},
    redirects = 0,
  ): Promise<{ url: string; body: string; type: string }> {
    const url = webURL(raw);
    signal.throwIfAborted();
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = await new Promise<{ address: string; family: number }[]>(
      (resolve, reject) => {
        const abort = () => reject(signal.reason || Error("CANCELLED"));
        signal.addEventListener("abort", abort, { once: true });
        this.resolveAddresses(hostname)
          .then(resolve, reject)
          .finally(() => signal.removeEventListener("abort", abort));
      },
    );
    signal.throwIfAborted();
    if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
      throw Error("NETWORK: ローカル・予約アドレスは取得できません");
    // Pin the resolved address for the connection, including on every redirect.
    return new Promise((resolve, reject) => {
      const request = (url.protocol === "https:" ? https : http).request(
        url,
        {
          method: "GET",
          signal,
          headers: {
            "User-Agent": "Novel-IDE-Research/1.0",
            Accept: "text/html,text/plain,application/json",
            ...headers,
          },
          lookup: ((_host: any, _opts: any, callback: any) => {
            if (_opts?.all) callback(null, [addresses[0]]);
            else callback(null, addresses[0].address, addresses[0].family);
          }) as any,
        },
        (response) => {
          if ([301, 302, 303, 307, 308].includes(response.statusCode || 0)) {
            response.resume();
            if (redirects >= 3 || !response.headers.location) {
              reject(Error("NETWORK: 転送回数の上限です"));
              return;
            }
            // API credentials must never follow a redirect onto another origin.
            const next = new URL(response.headers.location, url);
            if (Object.keys(headers).length && next.origin !== url.origin) {
              reject(Error("NETWORK: 認証付き検索の転送を拒否しました"));
              return;
            }
            void this.request(next.href, signal, headers, redirects + 1).then(
              resolve,
              reject,
            );
            return;
          }
          if (response.statusCode !== 200) {
            response.resume();
            reject(Error(`NETWORK: 資料の取得失敗 (${response.statusCode})`));
            return;
          }
          const type = String(response.headers["content-type"] || "");
          if (!/(text\/|application\/(json|xhtml\+xml))/.test(type)) {
            response.resume();
            reject(Error("NETWORK: この資料形式は本文を取得できません"));
            return;
          }
          const chunks: Buffer[] = [];
          let bytes = 0;
          response.on("data", (chunk) => {
            bytes += chunk.length;
            if (bytes > 2 * 1024 * 1024) {
              request.destroy(Error("LIMIT: Web資料は2 MiBまでです"));
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => {
            try {
              const bytes = Buffer.concat(chunks);
              const prefix = bytes.subarray(0, 2048).toString("ascii");
              const charset =
                /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ||
                /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(prefix)?.[1] ||
                "utf-8";
              resolve({
                url: url.href,
                body: new TextDecoder(charset, { fatal: true }).decode(bytes),
                type,
              });
            } catch {
              reject(Error("ENCODING: 資料の文字コードを解釈できませんでした"));
            }
          });
          response.on("error", reject);
        },
      );
      request.setTimeout(12000, () =>
        request.destroy(Error("TIMEOUT: 資料の応答期限です")),
      );
      request.on("error", reject);
      request.end();
    });
  }
  async search(query: string, signal: AbortSignal) {
    signal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    const key = this.searchKey();
    if (!key)
      throw Error(
        "SEARCH_NOT_CONFIGURED: Brave検索キーを設定してください。手元資料と指定URLは利用できます",
      );
    const url = new URL("https://api.search.brave.com/res/v1/web/search");
    url.searchParams.set("q", query);
    url.searchParams.set("count", "8");
    url.searchParams.set("search_lang", "ja");
    const response = await this.request(url.href, signal, {
      "X-Subscription-Token": key,
    });
    const data = JSON.parse(response.body);
    return {
      query,
      results: (data.web?.results || []).slice(0, 8).map((r: any) => ({
        title: String(r.title).slice(0, 500),
        url: webURL(r.url).href,
        snippet: String(r.description || "").slice(0, 2000),
      })),
      kind: "search_snippets_not_evidence",
    };
  }
  async fetch(url: string, signal: AbortSignal) {
    signal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    const page = await this.request(url, signal);
    if (!/html/i.test(page.type)) {
      if (!page.body.trim())
        throw Error(
          "READER: 資料の本文が空です。通常表示で内容を確認してください",
        );
      return {
        url: page.url,
        title: new URL(page.url).hostname,
        content: page.body,
      };
    }
    return new Promise<{ url: string; title: string; content: string }>(
      (resolve, reject) => {
        const child = spawn(
          process.execPath,
          [path.join(this.directory, "research-reader-worker.cjs")],
          {
            windowsHide: true,
            env: {
              ELECTRON_RUN_AS_NODE: "1",
              SystemRoot: process.env.SystemRoot,
            },
            stdio: ["pipe", "pipe", "pipe"],
          },
        );
        let output = "",
          settled = false;
        const finish = (error?: Error, value?: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          child.kill();
          error ? reject(error) : resolve(value);
        };
        const abort = () => finish(Error("CANCELLED: 資料取得を中止しました"));
        const timer = setTimeout(
          () => finish(Error("TIMEOUT: 本文抽出の期限です")),
          5000,
        );
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) {
          abort();
          return;
        }
        child.stdout.on("data", (part) => {
          output += part;
          if (Buffer.byteLength(output) > 3 * 1024 * 1024)
            finish(Error("LIMIT: 抽出結果の容量上限"));
        });
        child.stderr.resume();
        child.on("error", (e) => finish(e));
        child.stdin.on("error", (e) => finish(e));
        // stdout may still contain its final Japanese multibyte chunk at exit.
        // Wait for pipe closure before parsing the complete worker response.
        child.on("close", (code) => {
          if (settled) return;
          try {
            const data = JSON.parse(output);
            if (data.error) throw Error(data.error);
            if (
              code !== 0 ||
              typeof data.result?.markdown !== "string" ||
              !data.result.markdown.trim()
            )
              throw Error(
                "READER: 本文抽出が完了しませんでした。通常表示で内容を確認してください",
              );
            finish(undefined, {
              url: page.url,
              title: data.result.title,
              content: data.result.markdown,
            });
          } catch (e) {
            finish(e as Error);
          }
        });
        child.stdin.end(
          JSON.stringify({ url: page.url, html: page.body }) + "\n",
        );
      },
    );
  }
}
