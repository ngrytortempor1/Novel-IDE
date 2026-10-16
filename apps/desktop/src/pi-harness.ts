import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";

export type PiProfile = "author" | "maintenance" | "research";
export type PiProgress = {
  run_id: string;
  state: "running" | "done" | "error" | "cancelled";
  phase: string;
  expires_at: number;
  turns: number;
  tools: number;
  generated_bytes: number;
  result_bytes: number;
  limits: {
    durationMs: number;
    turns: number;
    tools: number;
    textBytes: number;
  };
  sources: {
    node_id: string;
    title: string;
    revision: string;
    start: number;
    end: number;
    complete: boolean;
  }[];
};
export type CareAIState = {
  busy: boolean;
  text: string;
  error: string;
  progress?: PiProgress;
  proposals: {
    id: string;
    recipe_id: string;
    reason: string;
    expires_at: number;
    ready: boolean;
  }[];
};
export const piBudgets = Object.freeze({
  author: { durationMs: 120_000, turns: 10, tools: 32, textBytes: 256 * 1024 },
  research: {
    durationMs: 120_000,
    turns: 10,
    tools: 32,
    textBytes: 256 * 1024,
  },
  maintenance: { durationMs: 30_000, turns: 3, tools: 6, textBytes: 64 * 1024 },
});
export type PiRun = {
  id: string;
  generation: number;
  sessionId: string;
  profile: PiProfile;
  projectId?: string;
  nodeIds: readonly string[];
  mode: string;
  contextKey: string;
  expiresAt: number;
  seq: number;
  tools: number;
  turns: number;
  phase: string;
  textBytes: number;
  resultBytes: number;
  terminal: boolean;
  limits: {
    durationMs: number;
    turns: number;
    tools: number;
    textBytes: number;
  };
  readHistory: PiProgress["sources"];
  reads: Map<
    string,
    {
      revision: string;
      start: number;
      end: number;
      complete: boolean;
      title?: string;
    }
  >;
};

// Main owns this registry. Neither the model nor the Host can choose grants.
export class PiHarness {
  private generation = 0;
  private active?: PiRun;
  constructor(private now = Date.now) {}
  start(input: {
    sessionId: string;
    profile: PiProfile;
    projectId?: string;
    nodeIds?: string[];
    mode: string;
    contextKey: string;
    limits?: Partial<{
      durationMs: number;
      turns: number;
      tools: number;
      textBytes: number;
    }>;
  }): PiRun {
    if (this.active) throw new Error("BUSY: Piは処理中です");
    const limits = { ...piBudgets[input.profile], ...input.limits };
    for (const key of ["durationMs", "turns", "tools", "textBytes"] as const) {
      if (
        !Number.isSafeInteger(limits[key]) ||
        limits[key] < 1 ||
        limits[key] > piBudgets[input.profile][key]
      )
        throw new Error("BUDGET: 実行枠は既定の予算以下です");
    }
    const run: PiRun = {
      id: randomUUID(),
      generation: ++this.generation,
      ...input,
      nodeIds: Object.freeze([...(input.nodeIds || [])]),
      limits,
      expiresAt: this.now() + limits.durationMs,
      seq: 0,
      tools: 0,
      turns: 0,
      phase: "接続を準備",
      textBytes: 0,
      resultBytes: 0,
      terminal: false,
      readHistory: [],
      reads: new Map(),
    };
    this.active = run;
    return run;
  }
  current() {
    return this.active;
  }
  ensure(run: PiRun) {
    if (
      this.active !== run ||
      run.terminal ||
      run.generation !== this.generation
    )
      throw new Error("STALE_RUN: この実行は終了または失効しました");
    if (this.now() >= run.expiresAt)
      throw new Error("TIMEOUT: Piの実行期限を超えました");
  }
  event(message: any): PiRun {
    const run = this.active;
    if (
      !run ||
      message.run_id !== run.id ||
      message.generation !== run.generation ||
      message.session_id !== run.sessionId ||
      message.profile !== run.profile
    )
      throw new Error("STALE_RUN: 別の実行の応答です");
    this.ensure(run);
    if (!Number.isSafeInteger(message.seq) || message.seq !== run.seq + 1)
      throw new Error("PROTOCOL: Piイベントの順序が不正です");
    run.seq = message.seq;
    if (message.type === "turn") {
      if (!Number.isSafeInteger(message.turn) || message.turn !== run.turns + 1)
        throw new Error("PROTOCOL: モデルのターン順が不正です");
      if (message.turn > run.limits.turns)
        throw new Error("BUDGET: モデル呼出し回数の上限です");
      run.turns = message.turn;
    }
    if (message.type === "output-size") {
      if (!Number.isSafeInteger(message.bytes) || message.bytes < 1)
        throw new Error("SCHEMA: 生成データの容量");
      run.textBytes += message.bytes;
    }
    if (message.type === "text") {
      if (typeof message.text !== "string")
        throw new Error("SCHEMA: Piの応答形式");
      run.textBytes += Buffer.byteLength(message.text);
    }
    if (run.textBytes > run.limits.textBytes)
      throw new Error("BUDGET: 生成データの上限を超えました");
    return run;
  }
  tool(run: PiRun, method: string, params: any) {
    this.ensure(run);
    if (++run.tools > run.limits.tools)
      throw new Error("BUDGET: ツール実行回数の上限を超えました");
    if (run.profile === "research") {
      if (
        ![
          "library.catalog",
          "library.source.read",
          "library.note.read",
          "library.note.write",
          "research.web.search",
          "research.web.fetch",
          "subagent.start",
          "subagent.status",
          "subagent.cancel",
        ].includes(method)
      )
        throw new Error("PERMISSION: 調査Piの範囲外です");
      return;
    }
    if (run.profile === "maintenance") {
      if (!["care.health", "care.actions", "care.propose"].includes(method))
        throw new Error("PERMISSION: 保守Piは原稿へアクセスできません");
      return;
    }
    if (
      ![
        "document.read",
        "search",
        "research.context",
        "library.query",
        "library.read_note",
        "library.read_source",
        "ai.propose",
        "plugin.tool",
        "writing_task.ask",
        "writing_task.declare",
        "writing_task.step",
        "findings.submit",
        "writing.memory.candidate",
        "artifact.describe",
        "artifact.read_page",
      ].includes(method)
    )
      throw new Error("PERMISSION: 未承認のPiツールです");
    if (method !== "plugin.tool" && params.project_id !== run.projectId)
      throw new Error("PERMISSION: 別の作品へのアクセスです");
    if (
      ["document.read", "ai.propose"].includes(method) &&
      !run.nodeIds.includes(params.node_id)
    )
      throw new Error("PERMISSION: 対象原稿は承認範囲外です");
    if (method === "ai.propose") this.proposal(run, params);
  }
  proposal(run: PiRun, params: any) {
    this.ensure(run);
    if (run.profile !== "author" || run.mode === "critique")
      throw new Error(
        "PERMISSION: この実行では原稿の変更提案を許可していません",
      );
    const read = run.reads.get(params.node_id);
    if (!read || read.revision !== params.base_revision)
      throw new Error(
        "CONFLICT: この実行で読んだ版を指定して読み直してください",
      );
    if (params.after !== undefined && !read.complete)
      throw new Error(
        "PERMISSION: 抜粋だけを読んだ原稿の全文置換はできません。範囲パッチを使ってください",
      );
    for (const patch of params.patches || []) {
      if (patch.start < read.start || patch.end > read.end)
        throw new Error("PERMISSION: 読んだ抜粋の範囲外は変更提案できません");
    }
  }
  result(run: PiRun, result: any) {
    this.ensure(run);
    const bytes = Buffer.byteLength(JSON.stringify(result));
    if (bytes > 256 * 1024 || (run.resultBytes += bytes) > 1024 * 1024)
      throw new Error("BUDGET: ツール結果の容量上限を超えました");
  }
  finish(run: PiRun) {
    this.ensure(run);
    run.terminal = true;
    this.active = undefined;
    run.reads.clear();
    run.readHistory.length = 0;
  }
  invalidate() {
    const run = this.active;
    if (run) {
      run.terminal = true;
      run.reads.clear();
      run.readHistory.length = 0;
    }
    this.active = undefined;
    this.generation++;
    return run;
  }
}

export function piProgress(
  run: PiRun,
  state: PiProgress["state"] = "running",
): PiProgress {
  return {
    run_id: run.id,
    state,
    phase: run.phase,
    expires_at: run.expiresAt,
    turns: run.turns,
    tools: run.tools,
    generated_bytes: run.textBytes,
    result_bytes: run.resultBytes,
    limits: { ...run.limits },
    sources:
      run.profile === "author"
        ? (run.readHistory.length
            ? run.readHistory.map((source) => [source.node_id, source] as const)
            : [...run.reads]
          )
            .filter(([id]) => run.nodeIds.includes(id))
            .map(([id, read]) => ({
              node_id: id,
              title: read.title || id.slice(0, 8),
              revision: read.revision,
              start: read.start,
              end: read.end,
              complete: read.complete,
            }))
        : [],
  };
}

// Byte-bounded framing avoids readline retaining unlimited malicious output.
export function readPiFrames(
  stream: Readable,
  receive: (message: any) => void,
  fail: (error: Error) => void,
) {
  let pieces: Buffer[] = [],
    length = 0,
    failed = false;
  const reset = () => {
    pieces = [];
    length = 0;
  };
  const reject = (message: string) => {
    failed = true;
    reset();
    fail(new Error(message));
  };
  stream.on("data", (chunk: Buffer) => {
    if (failed) return;
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start);
      if (end < 0) break;
      const size = length + end - start;
      if (size > 2 * 1024 * 1024) {
        reject("BUDGET: PiのJSON行が大きすぎます");
        return;
      }
      const tail = chunk.subarray(start, end);
      const frame = pieces.length
        ? Buffer.concat([...pieces, tail], size)
        : tail;
      reset();
      start = end + 1;
      try {
        receive(JSON.parse(frame.toString("utf8")));
      } catch {
        reject("PROTOCOL: Piの応答形式が不正です");
        return;
      }
    }
    if (start < chunk.length) {
      pieces.push(chunk.subarray(start));
      length += chunk.length - start;
    }
    if (length > 2 * 1024 * 1024) reject("BUDGET: PiのJSON行が大きすぎます");
  });
  stream.on("end", () => {
    if (!failed && length)
      fail(new Error("PROTOCOL: Piの応答が途中で終了しました"));
    reset();
  });
}

// A broad novel search must leave room for the next excerpt and final answer.
// Keep every returned hit's original offsets; never silently crop its preview.
export function boundedSearchResults(hits: unknown[], maxBytes = 4096) {
  const matches: unknown[] = [];
  const note =
    "省略時は検索語またはnode_idを絞る。context_startから本文を取得する。検索プレビューは出典本文の読取を代替しない。";
  let used = Buffer.byteLength(
    JSON.stringify({
      matches,
      omitted_count: hits.length,
      truncated: true,
      note,
    }),
  );
  for (const hit of hits) {
    const bytes = Buffer.byteLength(JSON.stringify(hit)) + 1;
    if (used + bytes > maxBytes) break;
    matches.push(hit);
    used += bytes;
  }
  return {
    matches,
    omitted_count: hits.length - matches.length,
    truncated: matches.length < hits.length || hits.length >= 50,
    note,
  };
}
export function sceneExcerpt(content: string, start = 0, byteLimit = 8192) {
  if (!Number.isSafeInteger(start) || start < 0)
    throw new Error("SCHEMA: 抜粋位置");
  let position = 0,
    end = start,
    bytes = 0,
    excerpt = "",
    closed = false;
  for (const point of content) {
    if (position >= start && !closed) {
      const size = Buffer.byteLength(point);
      if (bytes + size > byteLimit) closed = true;
      else {
        excerpt += point;
        bytes += size;
        end++;
      }
    }
    position++;
  }
  if (start > position)
    throw new Error("SCHEMA: 抜粋位置が原稿の末尾を超えています");
  return {
    content: excerpt,
    range: { start, end },
    total_codepoints: position,
    complete: start === 0 && end === position,
  };
}
