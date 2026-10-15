import { BrowserWindow, WebContentsView, session, shell } from "electron";
import { randomUUID, createHash } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { z } from "zod";
import {
  ResourceRegistry,
  type Resource,
  type TrimBudget,
} from "./resource-registry";
import type {
  ReclamationOperation,
  ReclamationRetrieval,
} from "./reclamation-metrics";
const LIMIT = 2 * 1024 * 1024;
function clipLabel(text: string, limit = 512) {
  let out = "",
    bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > limit - 3) return out + "…";
    out += char;
    bytes += size;
  }
  return out;
}
export function researchURL(raw: unknown) {
  const url = new URL(z.string().max(4096).parse(raw));
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("NETWORK: HTTP(S)の資料URLを指定してください");
  return url.href;
}
type Tab = {
  id: string;
  owner: string;
  generation: number;
  token: string;
  formToken: string;
  view: WebContentsView;
  attached: boolean;
  loading: boolean;
  error: string;
  lastUsed: number;
  pins: Set<string>;
  disposed: boolean;
  resource?: Resource;
  extracting?: boolean;
  metrics: {
    epoch: number;
    urlKey: string;
    reacquired: boolean;
    closingAt?: number;
    loadingAt?: number;
    begun?: number;
    loadFailed?: boolean;
    cancelled?: boolean;
  };
};
type Capture = {
  id: string;
  tab_id: string;
  generation: number;
  document_token: string;
  project_id: string;
  url: string;
  title: string;
  retrieved_at: number;
  quote: string;
  selector: { type: "TextQuoteSelector"; exact: string };
  content_hash: string;
  source_type: "web_quote" | "web_article";
  markdown?: string;
  quote_truncated?: boolean;
};
// Fixed, isolated-world code. No arbitrary code string is accepted from Renderer.
const quoteScript = `(()=>{const selection=window.getSelection();if(!selection||selection.isCollapsed)return {text:""};let text="",count=0,nodes=0;for(let i=0;i<selection.rangeCount;i++){const range=selection.getRangeAt(i);const walker=document.createTreeWalker(range.commonAncestorContainer,NodeFilter.SHOW_TEXT);let node=range.commonAncestorContainer.nodeType===Node.TEXT_NODE?range.commonAncestorContainer:walker.nextNode();while(node){if(++nodes>30000)throw Error("LIMIT: 選択要素の上限");if(range.intersectsNode(node)&&!node.parentElement?.closest("script,style,form,input,textarea,select,button,template,noscript,[hidden],[aria-hidden=true]")){const start=node===range.startContainer?range.startOffset:0,end=node===range.endContainer?range.endOffset:node.textContent.length;const part=node.textContent.slice(start,Math.min(end,start+65537));count+=new TextEncoder().encode(part).length;if(count>65536)throw Error("LIMIT: 引用は64 KiBまでです");text+=part;}node=walker.nextNode();}}return{text};})()`;
const htmlScript = `(()=>{let bytes=0,nodes=0,out=[];const enc=new TextEncoder();const add=s=>{bytes+=enc.encode(s).length;if(bytes>2097152)throw Error("LIMIT: HTMLは2 MiBまでです");out.push(s);};const esc=s=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));const skip=new Set(["SCRIPT","STYLE","IFRAME","FORM","INPUT","TEXTAREA","SELECT","BUTTON","OBJECT","EMBED","IMG","VIDEO","AUDIO","SVG","CANVAS","NOSCRIPT"]);const stack=[{node:document.documentElement,close:false}];while(stack.length){const item=stack.pop(),n=item.node;if(item.close){add("</"+n.localName+">");continue;}if(++nodes>30000)throw Error("LIMIT: HTML要素の上限です");if(n.nodeType===3){if(n.textContent.length>2097152)throw Error("LIMIT: テキストの上限です");add(esc(n.textContent));continue;}if(n.nodeType!==1||skip.has(n.tagName))continue;const tag=/^[a-z][a-z0-9-]*$/.test(n.localName)?n.localName:"div";let attrs="";for(const key of ["href","title","lang","id","class"]){const val=n.getAttribute(key);if(val&&val.length<=4096)attrs+=" "+key+'="'+esc(val)+'"';}add("<"+tag+attrs+">");stack.push({node:n,close:true});for(let child=n.lastChild;child;child=child.previousSibling)stack.push({node:child,close:false});if(stack.length>30000)throw Error("LIMIT: HTML要素の上限です");}return{html:out.join("")};})()`;
export class ResearchBrowser {
  private resources = new ResourceRegistry(8);
  private tabs = new Map<string, Tab>();
  private captures = new Map<string, Capture>();
  private worker: ChildProcess | null = null;
  private workerCancel: (() => void) | null = null;
  private workerTab: string | undefined;
  private releasedPages = new Map<string, true>();
  private readerPages = new Map<string, true>();
  private metricsEpoch = -1;
  private taskSourceOwner: string | null = null;
  private taskSourceURLs = new Set<string>();
  constructor(
    private window: BrowserWindow,
    private emit: (event: string, data: any) => void,
    private directory: string,
    private metrics?: {
      epoch: () => number;
      operation: (row: ReclamationOperation, epoch: number) => void;
      retrieval: (row: ReclamationRetrieval, epoch: number) => void;
    },
  ) {}
  private epoch() {
    const next = this.metrics?.epoch() ?? 0;
    if (next !== this.metricsEpoch) {
      this.releasedPages.clear();
      this.readerPages.clear();
      this.metricsEpoch = next;
    }
    return next;
  }
  private remember(target: Map<string, true>, key: string) {
    target.delete(key);
    target.set(key, true);
    while (target.size > 64) target.delete(target.keys().next().value!);
  }
  private measuredOperation(row: ReclamationOperation, epoch: number) {
    try {
      this.metrics?.operation(row, epoch);
    } catch {
      /* Never interrupt source handling for telemetry. */
    }
  }
  private measuredRetrieval(row: ReclamationRetrieval, epoch: number) {
    try {
      this.metrics?.retrieval(row, epoch);
    } catch {
      /* Never include arbitrary errors in observations. */
    }
  }
  private public(t: Tab) {
    const wc = t.view.webContents;
    return {
      id: t.id,
      project_id: t.owner,
      generation: t.generation,
      document_token: t.token,
      url: wc.isDestroyed() ? "" : wc.getURL(),
      title: wc.isDestroyed() ? "" : clipLabel(wc.getTitle()),
      loading: !wc.isDestroyed() && wc.isLoading(),
      error: t.error,
      canGoBack: !wc.isDestroyed() && wc.navigationHistory.canGoBack(),
      canGoForward: !wc.isDestroyed() && wc.navigationHistory.canGoForward(),
      pinned: [...t.pins],
    };
  }
  private changed(t: Tab) {
    this.taskSourcePin(t);
    if (t.resource) {
      t.resource.generation = t.generation;
      t.resource.lastUsed = t.lastUsed;
    }
    if (!t.disposed) this.emit("research.browser.state", this.public(t));
  }
  private get(p: any) {
    const id = z.string().uuid().parse(p.tab_id),
      owner = z.string().uuid().parse(p.project_id);
    const t = this.tabs.get(id);
    if (!t || t.owner !== owner || t.disposed)
      throw new Error("NOT_FOUND: 資料タブがありません");
    if (p.generation !== t.generation)
      throw new Error("STALE: 資料の世代が変わっています");
    t.lastUsed = Date.now();
    if (t.resource) t.resource.lastUsed = t.lastUsed;
    return t;
  }
  async open(p: any) {
    const owner = z.string().uuid().parse(p.project_id),
      url = researchURL(p.url);
    const persistent = z.boolean().optional().parse(p.persistent) || false;
    if (this.tabs.size >= 3)
      throw new Error(
        "LIMIT: 資料タブは3件までです。不要なタブを閉じてください",
      );
    const partition = persistent
      ? "persist:novel-research-v1"
      : "novel-research-v1";
    const s = session.fromPartition(partition);
    s.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    s.setPermissionCheckHandler(() => false);
    s.setDevicePermissionHandler(() => false);
    s.webRequest.onBeforeRequest((d, done) => {
      let allow = false;
      try {
        const u = new URL(d.url);
        allow =
          ["http:", "https:"].includes(u.protocol) &&
          !u.username &&
          !u.password;
        if (
          ["data:", "blob:"].includes(u.protocol) &&
          !["mainFrame", "subFrame"].includes(d.resourceType)
        )
          allow = true;
      } catch {}
      done({ cancel: !allow });
    });
    // One bounded partition per profile, reused across open/close; never create per-tab sessions.
    s.removeAllListeners("will-download");
    s.on("will-download", (event) => event.preventDefault());
    const view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
      },
    });
    const t: Tab = {
      id: randomUUID(),
      owner,
      generation: 1,
      token: randomUUID(),
      formToken: randomUUID(),
      view,
      attached: false,
      loading: false,
      error: "",
      lastUsed: Date.now(),
      pins: new Set(),
      disposed: false,
      metrics: {
        epoch: this.epoch(),
        urlKey: createHash("sha256")
          .update(owner + "\0" + url)
          .digest("hex"),
        reacquired: false,
      },
    };
    t.metrics.reacquired = this.releasedPages.has(t.metrics.urlKey);
    this.tabs.set(t.id, t);
    const wc = view.webContents;
    t.resource = {
      id: t.id,
      owner: t.owner,
      generation: t.generation,
      estimatedBytes: 0,
      lastUsed: t.lastUsed,
      reproducible: true,
      pins: t.pins,
      dispose: () =>
        new Promise<boolean>((resolve) => {
          if (t.disposed || wc.isDestroyed()) {
            resolve(true);
            return;
          }
          // A different disposal may have yielded to a newly visible tab,
          // capture, page load or playback since the candidate snapshot.
          if (t.pins.size || t.loading || wc.isCurrentlyAudible()) {
            resolve(false);
            return;
          }
          const done = () => {
            clearTimeout(timer);
            resolve(true);
          };
          const timer = setTimeout(() => {
            wc.removeListener("destroyed", done);
            resolve(false);
          }, 2000);
          wc.once("destroyed", done);
          this.close({
            tab_id: t.id,
            project_id: t.owner,
            generation: t.generation,
          });
        }),
    };
    this.resources.register(t.resource);
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-attach-webview", (e) => e.preventDefault());
    const validate = (event: Electron.Event, raw: string) => {
      try {
        researchURL(raw);
      } catch {
        event.preventDefault();
        t.error = "HTTP(S)以外の移動を拒否しました";
        this.changed(t);
      }
    };
    wc.on("will-navigate", validate);
    wc.on("will-redirect", validate);
    wc.on("will-frame-navigate", (event) => validate(event, event.url));
    wc.on("did-start-navigation", (_e, _url, inPlace, isMainFrame) => {
      if (isMainFrame && !inPlace) {
        t.generation++;
        t.token = randomUUID();
        t.formToken = randomUUID();
        t.pins.delete("edited_form");
        this.invalidate(t);
      }
    });
    wc.on("did-navigate", () => this.changed(t));
    wc.on("did-navigate-in-page", (_e, _url, isMainFrame) => {
      if (isMainFrame) {
        t.generation++;
        t.token = randomUUID();
        this.invalidate(t);
        this.changed(t);
      }
    });
    wc.on("page-title-updated", () => this.changed(t));
    wc.on("did-start-loading", () => {
      if (!t.loading) {
        t.metrics.epoch = this.epoch();
        t.metrics.loadingAt = Date.now();
        t.metrics.begun = performance.now();
        t.metrics.loadFailed = false;
        t.metrics.cancelled = false;
      }
      t.loading = true;
      this.changed(t);
    });
    wc.on("did-stop-loading", () => {
      if (t.metrics.loadingAt !== undefined && t.metrics.begun !== undefined) {
        this.measuredRetrieval(
          {
            kind: "browser",
            started_at: t.metrics.loadingAt,
            finished_at: Math.max(t.metrics.loadingAt, Date.now()),
            duration_ms: performance.now() - t.metrics.begun,
            bytes: null,
            byte_basis: "unknown",
            reacquired: t.metrics.reacquired,
            outcome: t.metrics.cancelled
              ? "cancelled"
              : t.metrics.loadFailed
                ? "failed"
                : "succeeded",
          },
          t.metrics.epoch,
        );
        t.metrics.loadingAt = undefined;
        t.metrics.begun = undefined;
        t.metrics.reacquired = false;
        t.metrics.urlKey = createHash("sha256")
          .update(t.owner + "\0" + wc.getURL())
          .digest("hex");
      }
      t.loading = false;
      this.changed(t);
    });
    wc.on("did-fail-load", (_e, code, description, _url, main) => {
      if (main) {
        if (code === -3) t.metrics.cancelled = true;
        else t.metrics.loadFailed = true;
      }
      if (main && code !== -3) {
        t.error = description.slice(0, 512);
        this.changed(t);
      }
    });
    wc.on("render-process-gone", () => {
      t.error = "資料ページが停止しました。再読込してください";
      this.changed(t);
    });
    wc.on("will-prevent-unload", () => {
      if (t.metrics.closingAt !== undefined) {
        this.measuredOperation(
          {
            kind: "browser",
            reason: "closed",
            started_at: t.metrics.closingAt,
            finished_at: Math.max(t.metrics.closingAt, Date.now()),
            attempted: 1,
            confirmed: 0,
            estimated_before_bytes: null,
            estimated_after_bytes: null,
            failed: true,
          },
          t.metrics.epoch,
        );
        t.metrics.closingAt = undefined;
      }
      t.pins.add("edited_form");
      t.error =
        "資料ページが閉じる操作を保留しました。入力を破棄するか確認してください";
      this.changed(t);
    });
    wc.on("destroyed", () => {
      const ended = Date.now();
      if (t.metrics.epoch === this.epoch())
        this.remember(this.releasedPages, t.metrics.urlKey);
      this.measuredOperation(
        {
          kind: "browser",
          reason: "closed",
          started_at: t.metrics.closingAt ?? ended,
          finished_at: Math.max(ended, t.metrics.closingAt ?? ended),
          attempted: 1,
          confirmed: 1,
          estimated_before_bytes: null,
          estimated_after_bytes: null,
          failed: false,
        },
        t.metrics.epoch,
      );
      t.disposed = true;
      this.tabs.delete(t.id);
      this.resources.removed(t.id);
      this.invalidate(t);
      this.emit("research.browser.closed", {
        tab_id: t.id,
        project_id: t.owner,
      });
    });
    // Form edits pin the tab. The signal contains no values and no Root preload.
    wc.on("console-message", (details) => {
      if (details.message === `novel-form:${t.formToken}`) {
        t.pins.add("edited_form");
        this.changed(t);
      }
    });
    wc.on("dom-ready", () => {
      const marker = JSON.stringify(`novel-form:${t.formToken}`);
      void wc
        .executeJavaScriptInIsolatedWorld(1001, [
          {
            code: `document.addEventListener("input",()=>console.info(${marker}),{once:true,capture:true});document.addEventListener("change",()=>console.info(${marker}),{once:true,capture:true});`,
          },
        ])
        .catch(() => {});
    });
    view.setVisible(false);
    void wc.loadURL(url).catch((e: any) => {
      if (!t.disposed) {
        t.error = String(e.message || e).slice(0, 512);
        this.changed(t);
      }
    });
    return this.public(t);
  }
  private invalidate(t: Tab) {
    for (const [id, c] of this.captures) {
      if (c.tab_id === t.id) this.captures.delete(id);
    }
    t.pins.delete("capture_confirmation");
    if (this.workerTab === t.id) this.workerCancel?.();
  }
  bounds(p: any) {
    const t = this.get(p);
    const b = z
      .object({
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().finite().nonnegative(),
        height: z.number().finite().nonnegative(),
      })
      .strict()
      .parse(p.bounds);
    const [width, height] = this.window.getContentSize(),
      zoom = this.window.webContents.getZoomFactor();
    const x = Math.max(0, Math.min(width, Math.round(b.x * zoom))),
      y = Math.max(0, Math.min(height, Math.round(b.y * zoom)));
    t.view.setBounds({
      x,
      y,
      width: Math.max(0, Math.min(width - x, Math.round(b.width * zoom))),
      height: Math.max(0, Math.min(height - y, Math.round(b.height * zoom))),
    });
    const visible = z.boolean().parse(p.visible);
    if (visible) t.pins.add("visible");
    else t.pins.delete("visible");
    if (visible && !t.attached) {
      this.window.contentView.addChildView(t.view);
      t.attached = true;
    }
    t.view.setVisible(visible);
    return this.public(t);
  }
  async action(action: string, p: any) {
    const t = this.get(p),
      wc = t.view.webContents;
    switch (action) {
      case "navigate":
        t.error = "";
        void wc.loadURL(researchURL(p.url)).catch((e) => {
          if (!t.disposed) {
            t.error = String(e.message).slice(0, 512);
            this.changed(t);
          }
        });
        break;
      case "back":
        if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
        break;
      case "forward":
        if (wc.navigationHistory.canGoForward())
          wc.navigationHistory.goForward();
        break;
      case "reload":
        wc.reload();
        break;
      case "stop":
        wc.stop();
        break;
      case "find":
        wc.findInPage(z.string().min(1).max(256).parse(p.query));
        break;
      case "stopFind":
        wc.stopFindInPage("clearSelection");
        break;
      case "external":
        await shell.openExternal(researchURL(wc.getURL()));
        break;
      case "pin": {
        const reason = z.enum(["author"]).parse(p.reason);
        if (z.boolean().parse(p.pinned)) t.pins.add(reason);
        else t.pins.delete(reason);
        break;
      }
      default:
        throw new Error("METHOD: 資料操作が不正です");
    }
    this.changed(t);
    return this.public(t);
  }
  async capture(p: any, article = false) {
    const t = this.get(p);
    for (const c of [...this.captures.values()])
      if (Date.now() - c.retrieved_at > 600000) this.releaseCapture(c.id);
    if (t.extracting)
      throw new Error(
        "BUSY: 前の資料抽出を待っています。応答しないページは再読込してください",
      );
    if (t.loading) throw new Error("LOADING: 読込後に取り込んでください");
    if (this.captures.size >= 8)
      throw new Error("LIMIT: 取り込み候補が多すぎます");
    const gen = t.generation,
      token = t.token,
      url = researchURL(t.view.webContents.getURL()),
      title = clipLabel(t.view.webContents.getTitle());
    const deadline = Date.now() + 5000;
    t.pins.add("capture_inflight");
    this.changed(t);
    try {
      let quote = "",
        markdown: string | undefined,
        reader: any;
      t.extracting = true;
      t.pins.add("extraction_pending");
      const extraction = t.view.webContents
        .executeJavaScriptInIsolatedWorld(1002, [
          { code: article ? htmlScript : quoteScript },
        ])
        .finally(() => {
          t.extracting = false;
          t.pins.delete("extraction_pending");
          this.changed(t);
        });
      let extractionTimer: NodeJS.Timeout | undefined;
      const result = await Promise.race([
        extraction,
        new Promise<never>((_resolve, reject) => {
          extractionTimer = setTimeout(
            () =>
              reject(
                new Error(
                  "TIMEOUT: 資料の抽出を停止しました。応答しないページを再読込してください",
                ),
              ),
            2500,
          );
        }),
      ]).finally(() => clearTimeout(extractionTimer));
      if (t.disposed || t.generation !== gen || t.token !== token)
        throw new Error("STALE: 取り込み中に資料が変わりました");
      if (article) {
        reader = await this.readArticle(
          {
            html: z.string().parse(result.html),
            url,
            title,
          },
          Math.max(1, deadline - Date.now()),
          t.id,
        );
        quote = reader.text;
        markdown = reader.markdown;
      } else quote = z.string().parse(result.text);
      if (!quote.trim())
        throw new Error("SELECTION: 資料の引用範囲を選択してください");
      if (Buffer.byteLength(quote) > (article ? LIMIT : 65536))
        throw new Error("LIMIT: 取り込み容量の上限です");
      if (t.disposed || t.generation !== gen || t.token !== token)
        throw new Error("STALE: 取り込み中に資料が変わりました");
      const quoteBytes = Buffer.from(quote),
        truncated = quoteBytes.length > 65536;
      if (truncated) {
        let end = 65536;
        while ((quoteBytes[end] & 0xc0) === 0x80) end--;
        quote = quoteBytes.subarray(0, end).toString("utf8");
      }
      const c: Capture = {
        id: randomUUID(),
        tab_id: t.id,
        generation: gen,
        document_token: token,
        project_id: t.owner,
        url,
        title: clipLabel(reader?.title || title),
        retrieved_at: Date.now(),
        quote,
        selector: { type: "TextQuoteSelector", exact: quote },
        content_hash: createHash("sha256").update(quote).digest("hex"),
        source_type: article ? "web_article" : "web_quote",
        quote_truncated: truncated,
        ...(markdown ? { markdown } : {}),
      };
      this.captures.set(c.id, c);
      t.pins.add("capture_confirmation");
      return { capture: c, reader: reader ? { html: reader.html } : undefined };
    } finally {
      t.pins.delete("capture_inflight");
      this.changed(t);
    }
  }
  private readArticle(
    p: {
      html: string;
      url: string;
      title: string;
    },
    durationMs = 5000,
    tabId?: string,
  ): Promise<any> {
    if (this.worker) throw new Error("BUSY: Readerの処理中です");
    if (Buffer.byteLength(p.html) > LIMIT)
      throw new Error("LIMIT: HTMLは2 MiBまでです");
    const epoch = this.epoch(),
      started_at = Date.now(),
      begun = performance.now();
    const key = createHash("sha256")
      .update((this.tabs.get(tabId ?? "")?.owner ?? "") + "\0" + p.html)
      .digest("hex");
    const reacquired = this.readerPages.has(key);
    return new Promise((resolve, reject) => {
      const worker = spawn(
        process.execPath,
        [path.join(this.directory, "research-reader-worker.cjs")],
        {
          env: {
            ELECTRON_RUN_AS_NODE: "1",
            SystemRoot: process.env.SystemRoot,
            TEMP: process.env.TEMP,
          },
          stdio: ["pipe", "pipe", "pipe"],
          windowsHide: true,
        },
      );
      this.worker = worker;
      this.workerTab = tabId;
      let bytes = 0,
        closeRequestedAt: number | undefined,
        parts: Buffer[] = [],
        settled = false;
      const finish = (e?: Error, result?: any) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.workerCancel = null;
        worker.stdout.removeAllListeners();
        worker.stderr.removeAllListeners();
        worker.stdin.destroy();
        closeRequestedAt = Date.now();
        worker.kill();
        parts = [];
        this.measuredRetrieval(
          {
            kind: "reader",
            started_at,
            finished_at: Math.max(started_at, Date.now()),
            duration_ms: performance.now() - begun,
            bytes,
            byte_basis: "ipc-bytes",
            reacquired,
            outcome: e
              ? e.message.startsWith("CANCELLED:")
                ? "cancelled"
                : "failed"
              : "succeeded",
          },
          epoch,
        );
        if (e) reject(e);
        else resolve(result);
      };
      const timer = setTimeout(
        () => finish(new Error("TIMEOUT: Readerを5秒で停止しました")),
        durationMs,
      );
      this.workerCancel = () =>
        finish(new Error("CANCELLED: Readerを中止しました"));
      worker.on("error", (e) => finish(e));
      worker.on("close", () => {
        const ended = Date.now();
        // A failed spawn also emits close, without ever owning a process.
        if (Number.isInteger(worker.pid) && worker.pid! > 0) {
          if (epoch === this.epoch()) this.remember(this.readerPages, key);
          this.measuredOperation(
            {
              kind: "reader",
              reason: "closed",
              started_at: closeRequestedAt ?? ended,
              finished_at: Math.max(ended, closeRequestedAt ?? ended),
              attempted: 1,
              confirmed: 1,
              estimated_before_bytes: null,
              estimated_after_bytes: null,
              failed: false,
            },
            epoch,
          );
        }
        if (this.worker === worker) {
          this.worker = null;
          this.workerTab = undefined;
        }
        if (settled) return;
        try {
          const result = JSON.parse(Buffer.concat(parts).toString("utf8"));
          if (result.error) throw new Error(result.error);
          finish(undefined, result.result);
        } catch (e: any) {
          finish(e);
        }
      });
      worker.stdout.on("data", (b: Buffer) => {
        bytes += b.length;
        if (bytes > LIMIT + 32768) {
          finish(new Error("LIMIT: Reader出力の上限です"));
          return;
        }
        parts.push(b);
      });
      worker.stderr.on("data", () => {});
      worker.stdin.on("error", (e) => finish(e));
      worker.stdin.end(JSON.stringify(p) + "\n");
    });
  }
  confirmed(p: any) {
    const id = z.string().uuid().parse(p.capture_id);
    const c = this.captures.get(id);
    if (!c || c.project_id !== p.project_id)
      throw new Error("NOT_FOUND: 取り込み候補がありません");
    const t = this.get({ ...p, tab_id: c.tab_id, generation: c.generation });
    if (c.document_token !== t.token || Date.now() - c.retrieved_at > 600000)
      throw new Error("STALE: 取り込み候補を取得し直してください");
    return c;
  }
  releaseCapture(id: string) {
    const c = this.captures.get(id);
    this.captures.delete(id);
    if (c) {
      const t = this.tabs.get(c.tab_id);
      if (
        t &&
        !Array.from(this.captures.values()).some((v) => v.tab_id === t.id)
      ) {
        t.pins.delete("capture_confirmation");
        this.changed(t);
      }
    }
  }
  preparePause(p: any) {
    const t = this.get(p);
    if (
      t.pins.has("edited_form") ||
      t.pins.has("capture_inflight") ||
      t.loading ||
      t.extracting ||
      t.view.webContents.isCurrentlyAudible()
    )
      throw Error(
        "BUSY: 資料への入力・取込・読込・音声を終了してから取材を中断してください",
      );
  }
  async pause(p: any) {
    this.preparePause(p);
    const t = this.get(p),
      wc = t.view.webContents;
    return new Promise<{ closed: boolean; closing: boolean }>(
      (resolve, reject) => {
        const done = () => {
          clearTimeout(timer);
          resolve({ closed: true, closing: false });
        };
        const timer = setTimeout(() => {
          wc.removeListener("destroyed", done);
          resolve({ closed: wc.isDestroyed(), closing: !wc.isDestroyed() });
        }, 2000);
        wc.once("destroyed", done);
        try {
          this.close(p);
        } catch (e) {
          clearTimeout(timer);
          wc.removeListener("destroyed", done);
          reject(e);
        }
      },
    );
  }
  close(p: any, force = false) {
    const id = z.string().uuid().parse(p.tab_id);
    z.string().uuid().parse(p.project_id);
    if (!this.tabs.has(id)) return { closing: false, closed: true };
    const t = this.get(p);
    if (t.pins.has("capture_inflight") && !force)
      throw new Error("BUSY: 取り込みを終了してから閉じてください");
    t.metrics.epoch = this.epoch();
    t.metrics.closingAt = Date.now();
    if (t.attached) {
      if (!this.window.isDestroyed())
        this.window.contentView.removeChildView(t.view);
      t.attached = false;
    }
    t.view.setVisible(false);
    if (force) t.view.webContents.close({ waitForBeforeUnload: false });
    else t.view.webContents.close({ waitForBeforeUnload: true });
    return { closing: true };
  }
  hideAll() {
    for (const t of this.tabs.values()) {
      t.pins.delete("visible");
      t.view.setVisible(false);
    }
  }
  list(p: any) {
    const owner = z.string().uuid().parse(p.project_id);
    return [...this.tabs.values()]
      .filter((t) => t.owner === owner)
      .map((t) => this.public(t));
  }
  private taskSourcePin(t: Tab) {
    const url = t.view.webContents.isDestroyed()
      ? ""
      : t.view.webContents.getURL();
    if (t.owner === this.taskSourceOwner && this.taskSourceURLs.has(url))
      t.pins.add("writing_task");
    else t.pins.delete("writing_task");
  }
  setTaskSources(projectId: string | null, urls: string[]) {
    if (projectId !== null) z.string().uuid().parse(projectId);
    this.taskSourceOwner = projectId;
    this.taskSourceURLs = new Set(
      urls.slice(0, 32).flatMap((url) => {
        try {
          return [researchURL(url)];
        } catch {
          return [];
        }
      }),
    );
    for (const t of this.tabs.values()) this.changed(t);
  }
  async trim(idleMs = 60000, budget: TrimBudget = {}) {
    const now = Date.now();
    for (const t of this.tabs.values()) {
      this.taskSourcePin(t);
      if (t.loading) t.pins.add("loading");
      else t.pins.delete("loading");
      if (t.view.webContents.isCurrentlyAudible()) t.pins.add("playback");
      else t.pins.delete("playback");
      if (t.resource) {
        t.resource.generation = t.generation;
        t.resource.lastUsed = t.lastUsed;
      }
    }
    const result = await this.resources.trim(now, idleMs, Infinity, budget);
    return { ...result, remaining: this.tabs.size };
  }
  cleanup(emergency = false) {
    let released = 0;
    for (const t of [...this.tabs.values()]) {
      if (
        !emergency &&
        (t.pins.size ||
          t.view.webContents.isCurrentlyAudible() ||
          t.loading ||
          Date.now() - t.lastUsed < 60000)
      )
        continue;
      this.close(
        { tab_id: t.id, project_id: t.owner, generation: t.generation },
        true,
      );
      released++;
    }
    if (emergency) this.workerCancel?.();
    return { requested: released, remaining: this.tabs.size };
  }
  dispose() {
    this.cleanup(true);
    this.captures.clear();
  }
  hasProtected() {
    return [...this.tabs.values()].some(
      (t) =>
        t.pins.has("edited_form") ||
        t.pins.has("capture_confirmation") ||
        t.pins.has("capture_inflight") ||
        t.extracting,
    );
  }
  stats() {
    return {
      tabs: this.tabs.size,
      captures: this.captures.size,
      readerProcesses: this.worker ? 1 : 0,
      partitions: 2,
      resources: this.resources.stats(),
    };
  }
}
