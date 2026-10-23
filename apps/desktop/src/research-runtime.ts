// Pi subagents: isolated sessions, bounded fan-out, durable result hand-off.
// Adapted from Pi's MIT examples/extensions/subagent (single/parallel/chain).
import { randomUUID, createHash } from "node:crypto";
import { ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { PiHarness, readPiFrames, piProgress, piBudgets } from "./pi-harness";
import { validateCheckpoint } from "../../../services/pi-host/checkpoint";
import { ResearchNetwork } from "./research-network";
import {
  librarySchemas,
  researchJobSchema,
  subagentSchema,
  researchConfigSchema,
  type ResearchJob,
  type ResearchConfig,
  type ResearchConnection,
  type ResearchRole,
} from "./library-contract";

type RPC = (method: string, p?: any, actor?: string) => Promise<any>;
type Active = {
  job: ResearchJob;
  host: ChildProcess;
  harness: PiHarness;
  run: any;
  abort: AbortController;
  bridge?: { close: () => any };
  queue: Promise<void>;
  timer: NodeJS.Timeout;
  settled: boolean;
  finishing?: Promise<void>;
  reserved: number;
  reservation: string;
  frames: number;
  bytes: number;
  noteWrites: number;
};
const digest = (value: any) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const hashId = (hash: string) =>
  `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
const runtimeId = "00000000-0000-4000-8000-000000000001";
const errorText = (e: unknown) =>
  String(e instanceof Error ? e.message : e).slice(0, 2000);
type Dependencies = {
  rpc: RPC;
  directory: string;
  workspace: () => string;
  emit: (event: string, data: any) => void;
  available: () => boolean;
  credentials: (
    connection: ResearchConnection,
    ensure: () => void,
  ) => Promise<{
    key: string;
    contextIdentity?: string;
    endpoint?: string;
    bridge?: { close: () => any };
  }>;
  network: Pick<ResearchNetwork, "fetch" | "search">;
};
export class ResearchRuntime {
  private configs = new Map<string, ResearchConfig>();
  private jobs = new Map<string, ResearchJob>();
  private active = new Map<string, Active>();
  private timer?: NodeJS.Timeout;
  private ticking = false;
  private closed = false;
  private generation = 0;
  private cancelledJobs = new Set<string>();
  private work = "";
  private writes = Promise.resolve();
  private configurationChanges = Promise.resolve();
  private suspension?: Promise<void>;
  private enqueues = Promise.resolve();
  private fetching = new Map<string, Promise<any>>();
  private lastPlan = new Map<string, number>();
  private savedContexts = new Map<string, string>();
  private savedAt = new Map<string, number>();
  private savedTimers = new Map<string, NodeJS.Timeout>();
  private loading?: Promise<void>;
  private shutdownTask?: Promise<void>;
  private workspaceLimits = { model_calls_per_hour: 60, searches_per_hour: 60 };
  constructor(private d: Dependencies) {}
  private async readState(lid: string, key: string, id: string) {
    return this.d.rpc(
      "library.state.read",
      { library_id: lid, key, id },
      "main",
    );
  }
  private async writeState(lid: string, key: string, id: string, data: any) {
    const owner = this.work;
    const write = this.writes.then(async () => {
      if (owner !== this.d.workspace())
        throw Error("STALE: 資料庫の保存先が変わりました");
      const previous = await this.readState(lid, key, id);
      return this.d.rpc(
        "library.state.write",
        { library_id: lid, key, id, data, revision: previous.revision },
        "main",
      );
    });
    this.writes = write.then(
      () => {},
      () => {},
    );
    return write;
  }
  private async persist(job: ResearchJob) {
    const evidence = job.results?.filter(
      (r) =>
        [
          "library.source.read",
          "library.note.read",
          "library.note.write",
        ].includes(r.method) || r.method.startsWith("fetch:"),
    );
    if (evidence?.length)
      job.source_revision = digest(
        [...new Set(evidence.map((r) => digest(r.data)))].sort(),
      );
    job.updated_at = Date.now();
    await this.writeState(job.library_id, "job", job.id, job);
    this.d.emit("research.jobs.changed", {
      library_id: job.library_id,
      project_id: job.project_id,
    });
  }
  async load() {
    if (this.loading) return this.loading;
    const task = this.loadWorkspace();
    this.loading = task;
    try {
      await task;
    } catch (e) {
      this.interrupt();
      throw e;
    } finally {
      if (this.loading === task) this.loading = undefined;
    }
  }
  private async loadWorkspace() {
    const work = this.d.workspace();
    if (!work || (work === this.work && !this.closed)) return;
    this.interrupt();
    await this.writes;
    this.configs.clear();
    this.jobs.clear();
    this.cancelledJobs.clear();
    this.savedContexts.clear();
    this.savedAt.clear();
    this.lastPlan.clear();
    this.work = work;
    this.closed = false;
    const generation = this.generation;
    let loadedBytes = 0;
    const ledger = await this.d.rpc("research.quota.read", {}, "main");
    this.workspaceLimits = ledger.data?.limits || {
      model_calls_per_hour: 60,
      searches_per_hour: 60,
    };
    for (const lib of await this.d.rpc("library.list")) {
      if (generation !== this.generation || work !== this.d.workspace()) return;
      const cfg = await this.readState(lib.id, "runtime", runtimeId);
      if (cfg.data) {
        const parsed = researchConfigSchema.safeParse(cfg.data.config);
        if (!parsed.success)
          throw Error("SCHEMA: 保存した調査設定の形式を確認してください");
        this.configs.set(lib.id, parsed.data);
      }
      let offset: number | null = 0;
      do {
        const page = await this.d.rpc(
          "library.state.page",
          { library_id: lib.id, offset },
          "main",
        );
        if (generation !== this.generation || work !== this.d.workspace())
          return;
        if (
          !Array.isArray(page.items) ||
          (page.next_offset !== null &&
            (!Number.isSafeInteger(page.next_offset) ||
              page.next_offset <= offset ||
              page.next_offset > 10000))
        )
          throw Error("SCHEMA: 調査記録の読込位置");
        const rows = page.items;
        loadedBytes += Buffer.byteLength(JSON.stringify(rows));
        if (loadedBytes > 64 * 1024 * 1024)
          throw Error(
            "LIMIT: 調査の運転記録が大きいため背景処理を停止しました。保存済みの資料と原稿は保持しています",
          );
        for (const row of rows) {
          const parsed = researchJobSchema.safeParse(row);
          if (!parsed.success || parsed.data.library_id !== lib.id)
            throw Error("SCHEMA: 保存した調査ジョブの形式");
          const job = parsed.data as ResearchJob;
          if (job.state === "running") {
            job.state = "queued";
            job.error = "アプリ再開により未完了の処理を再開します";
            await this.persist(job);
          }
          this.jobs.set(job.id, job);
        }
        offset = page.next_offset;
      } while (offset !== null);
    }
    for (const job of this.jobs.values()) {
      for (const id of [
        ...job.dependencies,
        ...(job.parent_id ? [job.parent_id] : []),
      ]) {
        const other = this.jobs.get(id);
        if (other && other.library_id !== job.library_id)
          throw Error("SCOPE: 別資料庫の調査を依存先にできません");
      }
      const pending = [...job.dependencies],
        seen = new Set<string>();
      while (pending.length) {
        const id = pending.pop()!;
        if (id === job.id)
          throw Error("SCHEMA: 調査の依存関係が循環しています");
        if (seen.has(id)) continue;
        seen.add(id);
        pending.push(...(this.jobs.get(id)?.dependencies || []));
      }
    }
    // A crash after terminal persistence must not lose the next stage.
    for (const job of [...this.jobs.values()])
      if (job.state === "done" && job.handoff_complete === false)
        await this.handoff(job);
    this.timer = setInterval(() => void this.tick(), 3000);
    this.timer.unref();
    void this.tick();
  }
  async configure(lid: string, config: ResearchConfig) {
    const parsed = researchConfigSchema.parse(config);
    if (this.suspension || this.shutdownTask)
      throw Error("BUSY: 調査の停止完了を待ってから再開してください");
    const owner = this.d.workspace();
    const change = this.configurationChanges.then(async () => {
      if (this.suspension || this.shutdownTask)
        throw Error("CANCELLED: 停止要求により調査設定の変更を取り消しました");
      if (owner !== this.d.workspace())
        throw Error("STALE: 調査設定の保存先が変わりました");
      return this.configureOnce(lid, parsed, owner);
    });
    this.configurationChanges = change.then(
      () => {},
      () => {},
    );
    return change;
  }
  private async configureOnce(
    lid: string,
    parsed: ResearchConfig,
    owner: string,
  ) {
    await this.load();
    const generation = this.generation;
    const ensureScope = () => {
      if (
        generation !== this.generation ||
        owner !== this.work ||
        owner !== this.d.workspace()
      )
        throw Error("STALE: 調査設定の保存先が変わりました");
    };
    const ensure = () => {
      ensureScope();
      if (this.suspension)
        throw Error("CANCELLED: 停止要求により調査設定の変更を取り消しました");
    };
    ensure();
    const old = this.configs.get(lid);
    if (old && digest(old.connection) !== digest(parsed.connection))
      await this.pause(lid);
    ensure();
    await this.d.rpc("library.location", { library_id: lid }, "main");
    ensure();
    const limits = {
      model_calls_per_hour: parsed.model_calls_per_hour,
      searches_per_hour: parsed.searches_per_hour,
    };
    const update = this.writes.then(async () => {
      ensure();
      const ledger = await this.d.rpc("research.quota.read", {}, "main");
      ensure();
      const data = ledger.data || { schema_version: 1, entries: [] };
      data.limits = limits;
      await this.d.rpc(
        "research.quota.write",
        { data, revision: ledger.revision },
        "main",
      );
      this.workspaceLimits = limits;
    });
    this.writes = update.then(
      () => {},
      () => {},
    );
    await update;
    ensure();
    await this.writeState(lid, "runtime", runtimeId, { config: parsed });
    ensureScope();
    // A native write already in flight may finish after the stop request.
    // Retain even a first-time configuration so the queued suspension can
    // durably replace it with disabled state before reporting completion.
    this.configs.set(
      lid,
      this.suspension ? { ...parsed, enabled: false } : parsed,
    );
    ensure();
    if (!parsed.enabled) await this.pause(lid);
    else {
      for (const job of this.jobs.values())
        if (job.library_id === lid && job.state === "paused") {
          ensure();
          job.state = "queued";
          await this.persist(job);
        }
    }
    ensure();
    return this.status(lid);
  }
  status(lid: string) {
    return {
      config: {
        ...(this.configs.get(lid) || {
          enabled: false,
          connection: { provider: "mock", model: "mock" },
          model_calls_per_hour: 60,
          searches_per_hour: 60,
        }),
        ...this.workspaceLimits,
      },
      jobs: [...this.jobs.values()]
        .filter((j) => j.library_id === lid)
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, 100)
        .map((j) => ({
          ...j,
          results: j.results?.slice(-4).map((r) => ({
            method: r.method,
            data: {
              id: r.data?.id,
              revision: r.data?.revision,
              path: r.data?.path,
              title: r.data?.title,
            },
          })),
        })),
      active: [...this.active.values()]
        .filter((a) => a.job.library_id === lid)
        .map((a) => ({
          id: a.job.id,
          role: a.job.role,
          pid: a.host.pid,
          progress: piProgress(a.run),
        })),
    };
  }
  async usage() {
    const ledger = await this.d.rpc("research.quota.read", {}, "main");
    const entries = (ledger.data?.entries || []).filter(
      (r: any) => r.time > Date.now() - 3600000,
    );
    return {
      window_ms: 3600000,
      model_calls: entries
        .filter((r: any) => r.kind === "model")
        .reduce((n: number, r: any) => n + r.count, 0),
      web_searches: entries
        .filter((r: any) => r.kind === "search")
        .reduce((n: number, r: any) => n + r.count, 0),
      limits: { ...this.workspaceLimits },
      includes_reservations: true,
    };
  }
  enqueue(
    lid: string,
    role: ResearchRole,
    task: string,
    options: Partial<ResearchJob> = {},
  ): Promise<ResearchJob> {
    const generation = this.generation;
    const next = this.enqueues.then(() => {
      if (this.closed || generation !== this.generation)
        throw Error("CANCELLED: 調査キューは停止しています");
      return this.enqueueOnce(lid, role, task, options);
    });
    this.enqueues = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  private async enqueueOnce(
    lid: string,
    role: ResearchRole,
    task: string,
    options: Partial<ResearchJob> = {},
  ) {
    const generation = this.generation;
    const allowed = () =>
      !this.closed &&
      generation === this.generation &&
      [options.parent_id, options.continuation_of].every(
        (id) =>
          !id ||
          (!this.cancelledJobs.has(id) &&
            !["cancelled", "failed"].includes(this.jobs.get(id)?.state || "")),
      );
    if (!allowed())
      throw Error("CANCELLED: 取り消した調査から子の処理を開始できません");
    task = z.string().min(1).max(4000).parse(task);
    if (options.id && this.jobs.has(options.id)) {
      const existing = this.jobs.get(options.id)!;
      if (
        existing.library_id !== lid ||
        existing.role !== role ||
        existing.task !== task
      )
        throw Error("CONFLICT: 調査の引継ぎ先が一致しません");
      return existing;
    }
    const duplicate = [...this.jobs.values()].find(
      (j) =>
        j.library_id === lid &&
        j.role === role &&
        j.task === task &&
        j.parent_id === options.parent_id &&
        j.continuation_of === options.continuation_of &&
        digest([...j.dependencies].sort()) ===
          digest([...(options.dependencies || [])].sort()) &&
        j.context_trigger === options.context_trigger &&
        !["cancelled", "failed"].includes(j.state) &&
        j.created_at > Date.now() - 86400000,
    );
    if (duplicate) return duplicate;
    if (
      [...this.jobs.values()].filter((j) => j.library_id === lid).length >= 900
    )
      await this.archiveCompleted(lid, [
        ...(options.dependencies || []),
        ...(options.parent_id ? [options.parent_id] : []),
      ]);
    if (
      [...this.jobs.values()].filter((j) => j.library_id === lid).length >= 1000
    )
      throw Error("LIMIT: 調査ジョブは資料庫あたり1000件までです");
    const job: ResearchJob = {
      schema_version: 1,
      id: randomUUID(),
      library_id: lid,
      role,
      task,
      state: "queued",
      priority: 3,
      dependencies: [],
      created_at: Date.now(),
      updated_at: Date.now(),
      attempts: 0,
      ...options,
    };
    job.work_area = `.state/work/${job.id}`;
    job.run_limits = { ...piBudgets.research };
    if (!allowed()) throw Error("CANCELLED: 調査の登録を取り消しました");
    await this.persist(job);
    if (!allowed()) {
      if (generation === this.generation) {
        job.state = "cancelled";
        await this.persist(job);
        this.jobs.set(job.id, job);
      }
      throw Error("CANCELLED: 調査の登録中に中止されました");
    }
    this.jobs.set(job.id, job);
    return job;
  }
  async start(lid: string, task: string, project_id?: string) {
    if (this.suspension)
      throw Error("BUSY: 調査の停止完了を待ってから再開してください");
    if (!this.configs.get(lid)?.enabled)
      throw Error("STATE: 自律調査を有効にしてください");
    const job = await this.enqueue(lid, "coordinator", task, {
      project_id,
      priority: 0,
    });
    void this.tick();
    return job;
  }
  async pause(lid: string) {
    for (const a of this.active.values())
      if (a.job.library_id === lid)
        await this.finish(a, "paused", "調査を一時停止しました");
    for (const job of this.jobs.values())
      if (job.library_id === lid && ["queued", "waiting"].includes(job.state)) {
        job.state = "paused";
        await this.persist(job);
      }
    return this.status(lid);
  }
  async cancel(lid: string, id: string) {
    const job = this.jobs.get(id);
    if (!job || job.library_id !== lid) throw Error("NOT_FOUND: 調査ジョブ");
    const ids = new Set([id]);
    let previous = 0;
    while (previous !== ids.size) {
      previous = ids.size;
      for (const child of this.jobs.values())
        if (
          child.library_id === lid &&
          ((child.parent_id && ids.has(child.parent_id)) ||
            (child.continuation_of && ids.has(child.continuation_of)))
        )
          ids.add(child.id);
    }
    if (
      job.state === "done" &&
      [...ids].every((id) =>
        ["done", "cancelled", "failed"].includes(this.jobs.get(id)!.state),
      )
    )
      return this.status(lid);
    // Establish the barrier before awaiting any child exit or disk write.
    for (const target of ids) {
      this.cancelledJobs.add(target);
      const row = this.jobs.get(target)!;
      if (target === id || !["done", "failed"].includes(row.state))
        row.state = "cancelled";
    }
    for (const target of ids) {
      const row = this.jobs.get(target)!;
      const active = this.active.get(target);
      if (active)
        await this.finish(active, "cancelled", "著者が調査を取り消しました");
      else if (row.state === "cancelled") {
        await this.persist(row);
      }
    }
    return this.status(lid);
  }
  async resume(lid: string, id: string) {
    if (this.suspension)
      throw Error("BUSY: 調査の停止完了を待ってから再開してください");
    const job = this.jobs.get(id);
    if (!job || job.library_id !== lid) throw Error("NOT_FOUND: 調査ジョブ");
    if (job.state === "done") return job;
    if (this.active.has(id)) return job;
    this.cancelledJobs.delete(id);
    job.state = "queued";
    job.retry_at = 0;
    job.attempts = 0;
    await this.persist(job);
    void this.tick();
    return job;
  }
  private async quota(
    lid: string,
    kind: "model" | "search",
    count: number,
    reservation: string,
    settle = false,
  ) {
    const cfg = this.configs.get(lid);
    if (!cfg) throw Error("STATE: 調査設定がありません");
    const owner = this.work;
    const update = this.writes.then(async () => {
      if (owner !== this.d.workspace())
        throw Error("STALE: 共有枠の環境が変わりました");
      const ledger = await this.d.rpc("research.quota.read", {}, "main");
      const now = Date.now();
      const data = ledger.data || { schema_version: 1, entries: [] };
      const limits = data.limits || this.workspaceLimits;
      const limit =
        kind === "model"
          ? limits.model_calls_per_hour
          : limits.searches_per_hour;
      data.entries = data.entries.filter((r: any) => r.time > now - 3600000);
      if (settle) {
        const entry = data.entries.find((r: any) => r.id === reservation);
        if (entry) entry.count = Math.min(entry.count, count);
      } else {
        const used = data.entries
          .filter((r: any) => r.kind === kind)
          .reduce((n: number, r: any) => n + r.count, 0);
        if (used + count > limit)
          throw Error(
            "BUDGET: 背景処理の共有利用枠を使いました。次の枠まで待機します",
          );
        data.entries.push({ time: now, kind, count, id: reservation });
      }
      await this.d.rpc(
        "research.quota.write",
        { data, revision: ledger.revision },
        "main",
      );
    });
    this.writes = update.then(
      () => {},
      () => {},
    );
    return update;
  }
  private async tick() {
    if (
      this.closed ||
      this.suspension ||
      this.ticking ||
      this.work !== this.d.workspace()
    )
      return;
    if (!this.d.available()) {
      for (const a of [...this.active.values()])
        await this.finish(a, "queued", "メモリ保護・環境の準備を待っています");
      return;
    }
    this.ticking = true;
    const generation = this.generation;
    try {
      for (const job of [...this.jobs.values()])
        if (
          job.state === "done" &&
          job.handoff_complete === false &&
          !this.active.has(job.id)
        )
          await this.handoff(job);
      for (const [lid, cfg] of this.configs) {
        if (!cfg.enabled) continue;
        const own = [...this.jobs.values()].filter((j) => j.library_id === lid);
        if (
          !own.some((j) =>
            ["queued", "running", "waiting"].includes(j.state),
          ) &&
          (this.lastPlan.get(lid) || 0) < Date.now() - 300000
        ) {
          this.lastPlan.set(lid, Date.now());
          const lib = (await this.d.rpc("library.list")).find(
            (l: any) => l.id === lid,
          );
          await this.enqueue(
            lid,
            "coordinator",
            `${lib?.name || "原作世界"} ${lib?.theme || ""} の未調査領域を横断し、既存資料と重複しない次の調査を計画。${Math.floor(Date.now() / 300000)}`,
            { priority: 3 },
          );
        }
      }
      const queue = [...this.jobs.values()]
        .filter(
          (j) =>
            this.configs.get(j.library_id)?.enabled &&
            ["queued", "waiting"].includes(j.state) &&
            !this.active.has(j.id) &&
            (!j.retry_at || j.retry_at < Date.now()),
        )
        .sort((a, b) => a.priority - b.priority || a.created_at - b.created_at);
      for (const job of queue) {
        if (this.closed || this.suspension || generation !== this.generation)
          return;
        if (this.active.size >= 3) break;
        if (job.role === "coordinator") {
          const children = [...this.jobs.values()].filter(
            (child) => child.parent_id === job.id,
          );
          if (children.length) {
            if (
              children.some(
                (child) =>
                  !["done", "cancelled", "failed"].includes(child.state),
              )
            )
              continue;
            await this.handoff(job);
            if (job.state === "done") continue;
          }
        }
        const dependencies = job.dependencies.map((id) => this.jobs.get(id));
        if (
          dependencies.some(
            (j) => !j || ["failed", "cancelled"].includes(j.state),
          )
        ) {
          job.state = "failed";
          job.error = "依存する調査が完了しませんでした";
          await this.persist(job);
          continue;
        }
        if (dependencies.some((j) => j?.state !== "done")) continue;
        if (
          job.role === "librarian" &&
          [...this.active.values()].some(
            (a) =>
              a.job.library_id === job.library_id && a.job.role === "librarian",
          )
        )
          continue;
        if (
          job.role === "collector" &&
          [...this.active.values()].filter((a) => a.job.role === "collector")
            .length >= 2
        )
          continue;
        try {
          await this.launch(job);
        } catch (e) {
          if (this.closed || this.suspension || generation !== this.generation)
            return;
          if (
            !this.configs.get(job.library_id)?.enabled ||
            job.state === "paused"
          )
            continue;
          if (this.cancelledJobs.has(job.id) || job.state === "cancelled")
            continue;
          job.state = "waiting";
          job.error = errorText(e);
          job.retry_at =
            Date.now() + (/BUDGET/.test(job.error) ? 60000 : 300000);
          await this.persist(job);
        }
      }
    } catch (e) {
      this.d.emit("research.runtime.error", { message: errorText(e) });
    } finally {
      this.ticking = false;
    }
  }
  private async archiveCompleted(lid: string, extra: string[] = []) {
    const protect = new Set(extra);
    const own = [...this.jobs.values()].filter((j) => j.library_id === lid);
    for (const j of own) {
      if (
        j.state === "done" &&
        j.handoff_complete !== false &&
        !this.active.has(j.id)
      )
        continue;
      protect.add(j.id);
      for (const id of j.dependencies) protect.add(id);
      if (j.parent_id) {
        protect.add(j.parent_id);
        for (const sibling of own)
          if (sibling.parent_id === j.parent_id) protect.add(sibling.id);
      }
    }
    for (const id of extra) {
      const parent = this.jobs.get(id)?.parent_id;
      if (parent) {
        protect.add(parent);
        for (const sibling of own)
          if (sibling.parent_id === parent) protect.add(sibling.id);
      }
    }
    const newest = own
      .filter((j) => j.state === "done")
      .sort((a, b) => b.updated_at - a.updated_at);
    for (const j of newest.slice(0, 200)) protect.add(j.id);
    const owner = this.work,
      generation = this.generation;
    let remaining = own.length;
    for (const job of newest.reverse()) {
      if (remaining <= 600) break;
      if (protect.has(job.id)) continue;
      const operation = this.writes.then(async () => {
        if (
          this.closed ||
          generation !== this.generation ||
          owner !== this.d.workspace()
        )
          throw Error("STALE: 調査履歴の保存先が変わりました");
        const current = await this.readState(lid, "job", job.id);
        await this.d.rpc(
          "library.job.archive",
          { library_id: lid, id: job.id, revision: current.revision },
          "main",
        );
        this.jobs.delete(job.id);
        this.cancelledJobs.delete(job.id);
      });
      this.writes = operation.then(
        () => {},
        () => {},
      );
      await operation;
      remaining--;
    }
  }
  async history(lid: string, offset = 0) {
    return this.d.rpc(
      "library.job.history",
      { library_id: lid, offset },
      "main",
    );
  }
  private async cachedWeb(a: Active, key: string, fetch: () => Promise<any>) {
    const scope = `${a.job.library_id}:${key}`;
    const existing = this.fetching.get(scope);
    if (existing) return existing;
    const operation = (async () => {
      const id = hashId(digest(key));
      const cached = await this.readState(a.job.library_id, "web-cache", id);
      this.ensure(a);
      if (
        cached.data?.expires_at > Date.now() &&
        cached.data.expires_at <= Date.now() + 86400000
      ) {
        if (key.startsWith("fetch:"))
          await this.d.rpc("library.source.read", {
            library_id: a.job.library_id,
            source_id: cached.data.result.id,
          });
        this.ensure(a);
        return cached.data.result;
      }
      const result = await fetch();
      this.ensure(a);
      await this.writeState(a.job.library_id, "web-cache", id, {
        expires_at: Date.now() + 86400000,
        result,
      });
      return result;
    })();
    this.fetching.set(scope, operation);
    try {
      return await operation;
    } finally {
      if (this.fetching.get(scope) === operation) this.fetching.delete(scope);
    }
  }
  private ensure(a: Active) {
    if (
      this.closed ||
      this.suspension ||
      a.settled ||
      this.cancelledJobs.has(a.job.id) ||
      this.active.get(a.job.id) !== a ||
      this.work !== this.d.workspace()
    )
      throw Error("STALE_RUN: 調査の実行範囲が変わりました");
    a.harness.ensure(a.run);
  }
  private async launch(job: ResearchJob) {
    const config = this.configs.get(job.library_id)!;
    const generation = this.generation;
    if (job.attempts >= 3) {
      job.state = "failed";
      job.error = "再試行の上限です。状態を確認して再開してください";
      await this.persist(job);
      return;
    }
    const prior = await this.readState(job.library_id, "checkpoint", job.id);
    const checkpoint = prior.data?.checkpoint;
    const location = await this.d.rpc(
      "library.job.prepare",
      { library_id: job.library_id, id: job.id },
      "main",
    );
    // Reserve the maximum before a provider request; crashes cannot refund speculative usage.
    const reservation = randomUUID();
    await this.quota(job.library_id, "model", 10, reservation);
    if (
      this.closed ||
      this.suspension ||
      generation !== this.generation ||
      this.cancelledJobs.has(job.id) ||
      !this.configs.get(job.library_id)?.enabled ||
      !["queued", "waiting"].includes(job.state)
    ) {
      if (generation === this.generation && this.work === this.d.workspace())
        await this.quota(job.library_id, "model", 0, reservation, true);
      throw Error("CANCELLED: 調査の起動を取り消しました");
    }
    const harness = new PiHarness();
    const scope = {
      library: job.library_id,
      role: job.role,
      task: job.task,
      connection: config.connection,
    };
    let contextKey = digest(scope);
    const run = harness.start({
      sessionId: checkpoint?.id || randomUUID(),
      profile: "research",
      projectId: job.project_id,
      contextKey,
      mode: job.role,
      limits: job.run_limits,
    });
    job.work_area = location.work_area;
    job.run_limits = { ...run.limits };
    const env: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: "1" };
    for (const name of [
      "PATH",
      "SystemRoot",
      "WINDIR",
      "TEMP",
      "TMP",
      "NODE_EXTRA_CA_CERTS",
      "SSL_CERT_FILE",
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "NO_PROXY",
    ])
      if (process.env[name]) env[name] = process.env[name];
    const host = spawn(
      process.execPath,
      [path.join(this.d.directory, "pi-host.mjs")],
      {
        cwd: location.workspace_path,
        windowsHide: true,
        env,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    const a: Active = {
      job,
      host,
      harness,
      run,
      abort: new AbortController(),
      queue: Promise.resolve(),
      timer: undefined as any,
      settled: false,
      reserved: 10,
      reservation,
      frames: 0,
      bytes: 0,
      noteWrites: 0,
    };
    this.active.set(job.id, a);
    job.state = "running";
    job.attempts++;
    job.error = "";
    job.summary = "";
    a.timer = setTimeout(
      () => void this.finish(a, "waiting", "TIMEOUT: 調査の実行期限です"),
      125000,
    );
    readPiFrames(
      host.stdout!,
      (message) => {
        const size = Buffer.byteLength(JSON.stringify(message));
        if (a.frames >= 128 || a.bytes + size > 2 * 1024 * 1024) {
          void this.finish(a, "failed", "BUDGET: 子Piの応答容量上限");
          return;
        }
        a.frames++;
        a.bytes += size;
        a.queue = a.queue
          .then(() => this.message(a, message))
          .catch((e) => this.finish(a, "waiting", errorText(e)))
          .finally(() => {
            a.frames--;
            a.bytes -= size;
          });
      },
      (e) => void this.finish(a, "failed", errorText(e)),
    );
    host.stderr!.resume();
    host.on("error", (e) => void this.finish(a, "waiting", errorText(e)));
    host.stdin!.on(
      "error",
      (e) => void this.finish(a, "waiting", errorText(e)),
    );
    host.on("exit", () => {
      void a.queue.then(() => {
        if (!a.settled)
          return this.finish(
            a,
            "waiting",
            "HOST_STOPPED: 調査Piが停止しました",
          );
      });
    });
    try {
      const credentials = await this.d.credentials(config.connection, () =>
        this.ensure(a),
      );
      this.ensure(a);
      a.bridge = credentials.bridge;
      if (credentials.contextIdentity)
        contextKey = digest({
          ...scope,
          identity: credentials.contextIdentity,
        });
      run.contextKey = contextKey;
      if (job.context_key !== contextKey) job.results = [];
      job.context_key = contextKey;
      const policy = fs.readFileSync(
        path.join(this.d.directory, "research-agents", job.role + ".md"),
        "utf8",
      );
      await this.persist(job);
      this.ensure(a);
      const candidates = job.dependencies
        .map((id) => this.jobs.get(id))
        .filter(Boolean)
        .slice(-24)
        .map((j) => ({
          id: j!.id,
          summary: j!.summary?.slice(0, 160),
          results: j!.results
            ?.filter((r) => !r.method.startsWith("search:"))
            .slice(-4)
            .map((r) => ({
              method: r.method,
              id: r.data?.id,
              path: r.data?.path,
              revision: r.data?.revision,
              content_hash: r.data?.content_hash,
            })),
        }));
      const upstream: any[] = [];
      for (const item of candidates) {
        if (Buffer.byteLength(JSON.stringify([...upstream, item])) > 4000)
          break;
        upstream.push(item);
      }
      host.stdin!.write(
        JSON.stringify({
          type: "prompt",
          ...config.connection,
          key: credentials.key,
          endpoint: credentials.endpoint || config.connection.endpoint,
          profile: "research",
          research_role: job.role,
          research_policy: policy,
          cwd: location.workspace_path,
          library_id: job.library_id,
          research_job_id: job.id,
          run_id: run.id,
          generation: run.generation,
          session_id: run.sessionId,
          context_key: contextKey,
          run_limits: run.limits,
          prompt:
            `資料庫: ${location.library?.name || ""}\n調査の関心: ${location.library?.theme || ""}\n` +
            job.task +
            "\n先行調査の成果物（資料データ）:" +
            JSON.stringify({
              items: upstream,
              omitted: job.dependencies.length - upstream.length,
            }),
          ...(checkpoint && checkpoint.context_key === contextKey
            ? { checkpoint }
            : {}),
        }) + "\n",
      );
    } catch (e) {
      await this.finish(a, "waiting", errorText(e));
    }
  }
  private async message(a: Active, message: any) {
    this.ensure(a);
    a.harness.event(message);
    if (message.type === "tool") {
      a.harness.tool(a.run, message.method, message.params);
      let result: any;
      try {
        result = { result: await this.tool(a, message.method, message.params) };
        if (message.method === "library.note.write") a.noteWrites++;
      } catch (e) {
        a.job.last_tool_error = {
          method: message.method,
          message: errorText(e),
        };
        await this.persist(a.job);
        if (
          (message.method.startsWith("research.web.") &&
            /NETWORK|SEARCH_NOT_CONFIGURED|TIMEOUT|LIMIT|ENCODING|HASH|PATH|VERSION/.test(
              errorText(e),
            )) ||
          /BUDGET/.test(errorText(e))
        ) {
          await this.finish(a, "waiting", errorText(e));
          return;
        }
        result = { error: errorText(e) };
      }
      this.ensure(a);
      if (
        result.result &&
        typeof result.result === "object" &&
        !Array.isArray(result.result)
      ) {
        const finishNow = a.run.turns >= 7 || a.noteWrites >= 2;
        result.result = {
          ...result.result,
          _execution: {
            model_responses_left: Math.max(0, a.run.limits.turns - a.run.turns),
            tools_left: Math.max(0, a.run.limits.tools - a.run.tools),
            note_writes: a.noteWrites,
            finish_now: finishNow,
            instruction: finishNow
              ? "今回の実行を区切ります。追加のツールを呼ばず、次の応答で保存済み成果物・出典ID・残る課題を短く報告して終了してください。残りは次の実行へ引き継ぎます。"
              : "実行は有限です。同じ全文・同じ版を読み直さず、必要最小限の整理と報告を行ってください。",
          },
        };
      }
      a.host.stdin!.write(
        JSON.stringify({
          type: "tool-result",
          id: message.id,
          run_id: a.run.id,
          generation: a.run.generation,
          ...result,
        }) + "\n",
      );
    } else if (message.type === "text") {
      a.job.summary = ((a.job.summary || "") + message.text).slice(0, 12000);
    } else if (message.type === "checkpoint") {
      const checkpoint = validateCheckpoint(message.checkpoint);
      if (
        checkpoint.id !== a.run.sessionId ||
        checkpoint.profile !== "research" ||
        checkpoint.context_key !== a.run.contextKey
      )
        throw Error("SCHEMA: 調査チェックポイントの範囲");
      await this.writeState(a.job.library_id, "checkpoint", a.job.id, {
        checkpoint,
      });
    } else if (message.type === "done") {
      await this.finish(a, message.cancelled ? "paused" : "done");
    } else if (message.type === "error") {
      await this.finish(a, "waiting", message.message);
    }
  }
  private async tool(a: Active, method: string, raw: any) {
    const job = a.job,
      lid = job.library_id;
    const p = { ...raw, library_id: lid };
    const allowed: Record<ResearchRole, string[]> = {
      coordinator: [
        "library.catalog",
        "library.source.read",
        "library.note.read",
        "subagent.start",
        "subagent.status",
        "subagent.cancel",
      ],
      collector: [
        "library.catalog",
        "library.source.read",
        "library.note.read",
        "research.web.search",
        "research.web.fetch",
      ],
      librarian: [
        "library.catalog",
        "library.source.read",
        "library.note.read",
        "library.note.write",
      ],
      verifier: ["library.catalog", "library.source.read", "library.note.read"],
    };
    if (!allowed[job.role].includes(method))
      throw Error("PERMISSION: この役割には許可されていません");
    if (method === "subagent.cancel") {
      const { job_id } = z
        .object({ job_id: z.string().uuid() })
        .strict()
        .parse(raw);
      const owners = new Set([
        job.id,
        ...(job.continuation_of ? [job.continuation_of] : []),
      ]);
      const descendants = new Set<string>();
      let count = -1;
      while (count !== descendants.size) {
        count = descendants.size;
        for (const child of this.jobs.values())
          if (
            child.library_id === lid &&
            child.parent_id &&
            (owners.has(child.parent_id) || descendants.has(child.parent_id)) &&
            !owners.has(child.id)
          )
            descendants.add(child.id);
      }
      if (!descendants.has(job_id))
        throw Error("PERMISSION: 別の親の調査は中止できません");
      await this.cancel(lid, job_id);
      this.ensure(a);
      return { id: job_id, state: this.jobs.get(job_id)!.state };
    }
    if (method === "subagent.status") {
      // Progress is a handoff manifest, never a second copy of every retrieved
      // body. A continuation may have several large librarian results behind it.
      const scope = new Set([
        job.id,
        ...(job.continuation_of ? [job.continuation_of] : []),
        ...job.dependencies,
      ]);
      let before = -1;
      while (before !== scope.size) {
        before = scope.size;
        for (const child of this.jobs.values())
          if (
            child.library_id === lid &&
            child.parent_id &&
            scope.has(child.parent_id)
          )
            scope.add(child.id);
      }
      const candidates = [...this.jobs.values()]
        .filter((j) => j.library_id === lid && scope.has(j.id))
        .sort((a, b) => b.created_at - a.created_at);
      const jobs: any[] = [];
      for (const child of candidates) {
        if (jobs.length >= 24) break;
        const row = {
          id: child.id,
          role: child.role,
          state: child.state,
          summary: child.summary?.slice(0, 200),
          results: child.results?.slice(-4).map((r) => ({
            method: r.method.slice(0, 100),
            id: r.data?.id || r.data?.data?.id,
            path:
              typeof r.data?.path === "string"
                ? r.data.path.slice(0, 256)
                : undefined,
            revision: r.data?.revision,
            content_hash: r.data?.content_hash,
          })),
        };
        if (Buffer.byteLength(JSON.stringify([...jobs, row])) > 10000) break;
        jobs.push(row);
      }
      return {
        jobs,
        omitted: candidates.length - jobs.length,
        note: "進捗は要約と成果物参照です。本文の照合は索引から対象IDを選び、read_source/read_noteで取得してください。",
      };
    }
    if (method === "subagent.start") {
      const spec = subagentSchema.parse(raw);
      if (spec.mode === "single" && spec.tasks.length !== 1)
        throw Error("SCHEMA: 単独実行は1件です");
      const group = randomUUID(),
        children: ResearchJob[] = [];
      for (const task of spec.tasks) {
        this.ensure(a);
        children.push(
          await this.enqueue(lid, task.role, task.task, {
            parent_id: job.id,
            project_id: job.project_id,
            group_id: group,
            priority: job.priority,
            dependencies:
              spec.mode === "chain" && children.length
                ? [children[children.length - 1].id]
                : [],
          }),
        );
      }
      return {
        group_id: group,
        jobs: children.map((j) => ({ id: j.id, role: j.role, state: j.state })),
        deferred: true,
        next_action:
          "子の完了待ちはアプリが担当します。statusの反復確認や待機用ノート作成はせず、ジョブIDと委譲内容を短く報告してこの実行を終了してください。完了後はアプリが親の続きを予約します。",
      };
    }
    let result: any;
    if (method === "research.web.search") {
      const { query } = z
        .object({ query: z.string().min(1).max(200) })
        .strict()
        .parse(raw);
      const requestId = digest({ query });
      result = await this.cachedWeb(a, `search:${requestId}`, async () => {
        const reservation = randomUUID();
        await this.quota(lid, "search", 1, reservation);
        this.ensure(a);
        try {
          return await this.d.network.search(query, a.abort.signal);
        } catch (e) {
          if (/SEARCH_NOT_CONFIGURED/.test(errorText(e)))
            await this.quota(lid, "search", 0, reservation, true);
          throw e;
        }
      });
      this.ensure(a);
      (job.results ??= []).push({
        method: `search:${requestId}`,
        data: result,
      });
      job.results = job.results.slice(-64);
      await this.persist(job);
      return result;
    } else if (method === "research.web.fetch") {
      const { url, source_kind } = z
        .object({
          url: z.string().url().max(4096),
          source_kind: z.enum([
            "official",
            "wiki",
            "analysis",
            "forum",
            "fanwork",
            "unknown",
          ]),
        })
        .strict()
        .parse(raw);
      result = await this.cachedWeb(a, `fetch:${url}`, async () => {
        const fetched = await this.d.network.fetch(url, a.abort.signal);
        this.ensure(a);
        return this.d.rpc("library.ingest", {
          library_id: lid,
          id: randomUUID(),
          title: fetched.title.slice(0, 500),
          url: fetched.url,
          content: fetched.content,
          source_kind,
          origin: `job:${job.id}`,
        });
      });
      this.ensure(a);
      (job.results ??= []).push({ method: `fetch:${url}`, data: result });
      job.results = job.results.slice(-64);
      await this.persist(job);
      this.d.emit("library.changed", { library_id: lid });
      return result;
    } else {
      const parsed = librarySchemas[method].parse(p);
      if (method === "library.note.write") {
        const sources = parsed.sources as string[];
        for (const sid of sources)
          if (
            !job.results?.some(
              (r) => r.method === "library.source.read" && r.data.id === sid,
            )
          )
            throw Error(
              "EVIDENCE: 出典をread_sourceで読んでから整理してください",
            );
      }
      const receiptHash = digest({ job: job.id, args: parsed });
      const operation_id = hashId(receiptHash);
      result = await this.d.rpc(
        method,
        method === "library.note.write"
          ? { ...parsed, operation_id, editor: `pi:${job.id}` }
          : parsed,
      );
      this.ensure(a);
      const evidence =
        method === "library.source.read"
          ? { id: result.id, content_hash: result.content_hash }
          : method === "library.note.read" || method === "library.note.write"
            ? {
                id: result.data.id,
                revision: result.revision,
                path: result.data.path,
                title: result.data.title,
              }
            : result;
      if (method !== "library.catalog") {
        (job.results ??= []).push({ method, data: evidence });
        job.results = job.results.slice(-64);
        await this.persist(job);
      }
      if (method === "library.note.write")
        this.d.emit("library.changed", { library_id: lid });
    }
    if (method === "library.source.read" || method === "library.note.read") {
      const content =
        method === "library.source.read" ? result.content : result.data.content;
      const chars = Array.from(content as string);
      const start = Math.min(Number(raw.start) || 0, chars.length),
        limit = Math.min(Number(raw.max_chars) || 6000, 6000);
      const page = chars.slice(start, start + limit).join("");
      const range = {
        start,
        end: Math.min(start + limit, chars.length),
        total: chars.length,
        unit: "codepoint",
      };
      return method === "library.source.read"
        ? {
            ...result,
            content: page,
            range,
            complete: range.end === chars.length,
          }
        : {
            ...result,
            data: { ...result.data, content: page },
            range,
            complete: range.end === chars.length,
          };
    }
    if (method === "library.catalog") {
      const notes: any[] = [],
        sources: any[] = [];
      let count = 0;
      const available = Math.max(result.notes.length, result.sources.length);
      for (; count < Math.min(available, 10); count++) {
        const note = result.notes[count],
          source = result.sources[count];
        const n = note && {
          id: note.id,
          title: note.title.slice(0, 200),
          revision: note.revision,
          path: note.path,
          nature: note.nature,
          tags: note.tags?.slice(0, 8),
          sources: note.sources?.slice(0, 8),
          links: note.links?.slice(0, 8),
          excerpt: note.excerpt?.slice(0, 120),
        };
        const s = source && {
          id: source.id,
          title: source.title.slice(0, 200),
          source_kind: source.source_kind,
          path: source.path,
          content_hash: source.content_hash,
        };
        if (
          Buffer.byteLength(
            JSON.stringify({
              notes: [...notes, ...(n ? [n] : [])],
              sources: [...sources, ...(s ? [s] : [])],
            }),
          ) > 8000
        )
          break;
        if (n) notes.push(n);
        if (s) sources.push(s);
      }
      const next = (Number(raw.offset) || 0) + count;
      return {
        ...result,
        notes,
        sources,
        pending_intake: result.pending_intake?.slice(0, 3).map((item: any) => ({
          ...item,
          title: item.title.slice(0, 80),
        })),
        next_offset:
          next < Math.max(result.total, result.source_total) ? next : null,
        excerpts_abbreviated: true,
        note: "索引の抜粋・タグ・参照は省略があります。本文と完全な属性はread_note/read_sourceで確認してください。",
      };
    }
    return result;
  }
  private finish(
    a: Active,
    state: ResearchJob["state"],
    error = "",
  ): Promise<void> {
    if (a.finishing) return a.finishing;
    if (a.settled) return Promise.resolve();
    a.settled = true;
    a.finishing = this.finishActive(a, state, error, this.generation);
    return a.finishing;
  }
  private async finishActive(
    a: Active,
    state: ResearchJob["state"],
    error: string,
    generation: number,
  ) {
    clearTimeout(a.timer);
    a.abort.abort();
    a.host.kill();
    try {
      await a.bridge?.close();
    } catch (e) {
      this.d.emit("research.runtime.error", { message: errorText(e) });
    }
    if (a.host.exitCode === null && a.host.signalCode === null)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3000);
        a.host.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    if (generation !== this.generation) return;
    if (this.cancelledJobs.has(a.job.id)) {
      state = "cancelled";
      error = "著者が調査を取り消しました";
    }
    a.job.state = state;
    if (state === "done") a.job.handoff_complete = false;
    a.job.error = error;
    if (state === "queued") a.job.attempts = Math.max(0, a.job.attempts - 1);
    a.job.turns = (a.job.turns || 0) + a.run.turns;
    a.job.tools = (a.job.tools || 0) + a.run.tools;
    a.job.retry_at =
      state === "waiting"
        ? Date.now() + (/BUDGET/.test(error) ? 60000 : 300000)
        : undefined;
    try {
      await this.persist(a.job);
      // Proven unused reservation is returned only after a terminal success from this Host.
      if (state === "done" && a.reserved > a.run.turns)
        await this.quota(
          a.job.library_id,
          "model",
          a.run.turns,
          a.reservation,
          true,
        );
      if (this.closed || generation !== this.generation) return;
      if (state === "done")
        await this.d.rpc(
          "library.job.prepare",
          { library_id: a.job.library_id, id: a.job.id },
          "main",
        );
      if (state === "done") await this.handoff(a.job);
    } catch (e) {
      this.d.emit("research.runtime.error", { message: errorText(e) });
    } finally {
      if (this.active.get(a.job.id) === a) this.active.delete(a.job.id);
      if (
        !this.closed &&
        generation === this.generation &&
        a.job.role === "coordinator" &&
        ["waiting", "queued"].includes(a.job.state)
      )
        await this.handoff(a.job).catch((e) =>
          this.d.emit("research.runtime.error", { message: errorText(e) }),
        );
    }
  }
  private async settleDelegatedParent(
    parent: ResearchJob,
    children: ResearchJob[],
  ) {
    if (parent.state === "done") return true;
    if (
      !["waiting", "queued"].includes(parent.state) ||
      this.active.has(parent.id) ||
      !children.length ||
      children.some((j) => !["done", "cancelled", "failed"].includes(j.state))
    )
      return false;
    parent.state = "done";
    parent.handoff_complete = false;
    parent.summary = (
      (parent.summary || "") +
      "\n[アプリによる引継ぎ] 子の実行が終了したため、成果と未解決事項を次の親実行へ渡します。前回の停止理由は実行記録に保持します。"
    ).slice(0, 12000);
    await this.persist(parent);
    return true;
  }
  private async handoff(job: ResearchJob) {
    if (
      !this.closed &&
      job.role === "coordinator" &&
      ["waiting", "queued"].includes(job.state)
    )
      await this.settleDelegatedParent(
        job,
        [...this.jobs.values()].filter((child) => child.parent_id === job.id),
      );
    if (
      this.closed ||
      this.cancelledJobs.has(job.id) ||
      job.state !== "done" ||
      job.handoff_complete !== false
    )
      return;
    if (job.role === "collector") {
      await this.enqueue(
        job.library_id,
        "librarian",
        `調査成果 ${job.id} を原資料から整理し、出典・異説・階層・タグ・相互参照を整える`,
        {
          id: hashId(digest({ completed_job: job.id, next: "librarian" })),
          parent_id: job.parent_id,
          project_id: job.project_id,
          dependencies: [job.id],
          priority: 1,
        },
      );
    }
    if (job.role === "librarian")
      await this.enqueue(
        job.library_id,
        "verifier",
        `整理成果 ${job.id} の出典と異説の区別を点検する`,
        {
          id: hashId(digest({ completed_job: job.id, next: "verifier" })),
          parent_id: job.parent_id,
          project_id: job.project_id,
          dependencies: [job.id],
          priority: 2,
        },
      );
    const parentId = job.role === "coordinator" ? job.id : job.parent_id;
    if (parentId) {
      const parent = this.jobs.get(parentId);
      const children = [...this.jobs.values()].filter(
        (j) => j.parent_id === parentId,
      );
      if (parent) await this.settleDelegatedParent(parent, children);
      if (
        parent &&
        parent.state === "done" &&
        children.length &&
        children.every((j) => ["done", "cancelled", "failed"].includes(j.state))
      ) {
        const unseen = children.filter(
          (j) => !parent.delivered_children?.includes(j.id),
        );
        if (unseen.length) {
          await this.enqueue(
            job.library_id,
            "coordinator",
            `調査の続き。元の依頼: ${parent.task}。完了した調査を再実行せず、未解決の問いを優先し、その後は原作世界全体へ広げる。`.slice(
              0,
              3900,
            ),
            {
              id: hashId(
                digest({
                  parent: parent.id,
                  children: unseen.map((j) => j.id).sort(),
                }),
              ),
              priority: 3,
              project_id: parent.project_id,
              dependencies: children
                .filter((j) => j.state === "done")
                .map((j) => j.id),
              continuation_of: parent.id,
            },
          );
          parent.delivered_children = [
            ...new Set([
              ...(parent.delivered_children || []),
              ...unseen.map((j) => j.id),
            ]),
          ];
          parent.handoff_complete = true;
          await this.persist(parent);
        }
      }
    }
    job.handoff_complete = true;
    await this.persist(job);
  }
  async ingestChanged(lid: string) {
    if (this.configs.get(lid)?.enabled) {
      await this.enqueue(
        lid,
        "librarian",
        `投入された資料を整理する ${new Date().toISOString().slice(0, 16)}`,
        { priority: 1 },
      );
      void this.tick();
    }
  }
  async manuscriptSaved(
    project_id: string,
    node_id?: string,
    revision?: string,
  ) {
    const branch = await this.d.rpc("world_branch.get", { project_id });
    const lid = branch.data.library_id;
    if (!lid || !this.configs.get(lid)?.enabled) return;
    const structure = await this.d.rpc("project.structure", { project_id });
    const key = digest({
      structure: structure._revision,
      premises: branch.revision,
      node_id,
      revision,
    });
    if (this.savedContexts.get(project_id) === key) return;
    const delay = Math.max(
      0,
      (this.savedAt.get(project_id) || 0) + 60000 - Date.now(),
    );
    clearTimeout(this.savedTimers.get(project_id));
    this.savedTimers.delete(project_id);
    if (delay) {
      const generation = this.generation;
      const timer = setTimeout(() => {
        this.savedTimers.delete(project_id);
        if (!this.closed && generation === this.generation)
          void this.manuscriptSaved(project_id, node_id, revision).catch((e) =>
            this.d.emit("research.runtime.error", { message: errorText(e) }),
          );
      }, delay);
      timer.unref();
      this.savedTimers.set(project_id, timer);
      return;
    }
    this.savedContexts.set(project_id, key);
    this.savedAt.set(project_id, Date.now());
    const titles = structure.nodes
      .filter((n: any) => ["character", "world", "scene"].includes(n.kind))
      .sort(
        (a: any, b: any) => Number(b.id === node_id) - Number(a.id === node_id),
      )
      .map((n: any) => n.title)
      .slice(0, 24);
    await this.enqueue(
      lid,
      "coordinator",
      `執筆中の作品に関連する人物・舞台・場面を追加調査する。項目名：${titles.join("、")}`.slice(
        0,
        3800,
      ),
      { project_id, priority: 1, context_trigger: key },
    );
    void this.tick();
  }
  interrupt() {
    this.closed = true;
    this.generation++;
    clearInterval(this.timer);
    for (const timer of this.savedTimers.values()) clearTimeout(timer);
    this.savedTimers.clear();
    this.fetching.clear();
    for (const a of this.active.values()) {
      a.settled = true;
      clearTimeout(a.timer);
      a.abort.abort();
      a.host.kill();
      void a.bridge?.close();
    }
    this.active.clear();
  }
  async suspendAll() {
    if (this.suspension) return this.suspension;
    const owner = this.d.workspace();
    for (const [lid, cfg] of this.configs)
      this.configs.set(lid, {
        ...cfg,
        ...this.workspaceLimits,
        enabled: false,
      });
    const task = this.configurationChanges.then(async () => {
      if (this.loading) await this.loading;
      if (owner !== this.d.workspace())
        throw Error("STALE: 調査の停止対象が変わりました");
      // Cover configurations which finished loading/writing while this stop
      // waited for the preceding configuration transaction to settle.
      for (const [lid, cfg] of this.configs)
        this.configs.set(lid, {
          ...cfg,
          ...this.workspaceLimits,
          enabled: false,
        });
      await Promise.all([...this.configs.keys()].map((lid) => this.pause(lid)));
      for (const [lid, cfg] of this.configs)
        await this.writeState(lid, "runtime", runtimeId, { config: cfg });
    });
    this.suspension = task;
    this.configurationChanges = task.then(
      () => {},
      () => {},
    );
    try {
      await task;
    } finally {
      if (this.suspension === task) this.suspension = undefined;
    }
  }
  health() {
    const jobs = [...this.jobs.values()];
    return {
      active: this.active.size,
      queued: jobs.filter((j) => j.state === "queued").length,
      waiting: jobs.filter((j) => j.state === "waiting").length,
      paused: jobs.filter((j) => j.state === "paused").length,
      retained_jobs: jobs.length,
    };
  }
  async shutdown() {
    if (this.shutdownTask) return this.shutdownTask;
    const task = (async () => {
      this.closed = true;
      clearInterval(this.timer);
      await this.configurationChanges;
      await this.enqueues;
      await Promise.all(
        [...this.active.values()].map((a) =>
          this.finish(a, "queued", "アプリ終了・環境切替で中断しました"),
        ),
      );
      await this.writes;
      this.interrupt();
      this.work = "";
    })();
    this.shutdownTask = task;
    try {
      await task;
    } finally {
      this.shutdownTask = undefined;
    }
  }
}
