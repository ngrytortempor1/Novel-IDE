import { randomUUID } from "node:crypto";
import type { ResearchNetwork } from "./research-network";

type Request = {
  kind: "url" | "file" | "text";
  title: string;
  source_kind: string;
  url?: string;
  file_path?: string;
  state: "pending" | "failed" | "done";
  error?: string;
  source_id?: string;
};
type Dependencies = {
  rpc: (method: string, params?: any, actor?: string) => Promise<any>;
  owner: () => unknown;
  available: () => boolean;
  network: Pick<ResearchNetwork, "fetch">;
  importText: (file: string, library_id: string, id: string) => Promise<string>;
  changed: (library_id: string) => void;
  ingested: (library_id: string) => void;
  completed?: (library_id: string, id: string, file?: string) => void;
};
const payload = (data: any): Request => ({
  kind: data.kind,
  title: data.title,
  source_kind: data.source_kind,
  state: data.state,
  ...(data.url !== undefined ? { url: data.url } : {}),
  ...(data.file_path !== undefined ? { file_path: data.file_path } : {}),
  ...(data.error ? { error: data.error } : {}),
  ...(data.source_id ? { source_id: data.source_id } : {}),
});
export class LibraryIntake {
  private active = new Map<
    string,
    { abort: AbortController; promise: Promise<any> }
  >();
  private recovering = false;
  constructor(private d: Dependencies) {}
  async enqueue(
    library_id: string,
    request: Omit<Request, "state" | "error" | "source_id">,
  ) {
    const id = randomUUID();
    await this.d.rpc(
      "library.inbox.put",
      { library_id, id, revision: "", data: { ...request, state: "pending" } },
      "main",
    );
    this.d.changed(library_id);
    return id;
  }
  async create(
    library_id: string,
    request: Omit<Request, "state" | "error" | "source_id">,
  ) {
    return this.run(library_id, await this.enqueue(library_id, request));
  }
  async recordText(library_id: string, source: any) {
    const old = await this.d.rpc(
      "library.inbox.get",
      { library_id, id: source.id },
      "main",
    );
    if (old.data) return;
    await this.d.rpc(
      "library.inbox.put",
      {
        library_id,
        id: source.id,
        revision: "",
        data: {
          kind: "text",
          title: source.title,
          source_kind: source.source_kind,
          state: "done",
          url: source.url,
          source_id: source.id,
        },
      },
      "main",
    );
    this.d.changed(library_id);
  }
  run(library_id: string, id: string): Promise<any> {
    const key = `${library_id}/${id}`;
    const existing = this.active.get(key);
    if (existing) return existing.promise;
    if (this.active.size >= 2)
      return Promise.reject(
        Error("BUSY: 資料の取り込みを待っています。投入箱から再開できます"),
      );
    const owner = this.d.owner(),
      abort = new AbortController();
    const ensure = () => {
      abort.signal.throwIfAborted();
      if (owner !== this.d.owner())
        throw Error("STALE: 資料の取り込み先が変わりました");
      if (!this.d.available())
        throw Error("MEMORY_LIMIT: 取り込みを待っています");
    };
    const promise = (async () => {
      let record: any;
      try {
        ensure();
        record = await this.d.rpc(
          "library.inbox.get",
          { library_id, id },
          "main",
        );
        ensure();
        if (!record.data) throw Error("NOT_FOUND: 資料投入の記録");
        if (record.data.state === "done")
          return this.d.rpc("library.source.read", {
            library_id,
            source_id: record.data.source_id,
          });
        const acquired = record.acquired;
        const request = payload(record.data);
        request.state = "pending";
        request.error = "";
        record = await this.d.rpc(
          "library.inbox.put",
          { library_id, id, revision: record.revision, data: request },
          "main",
        );
        this.d.changed(library_id);
        ensure();
        let source = acquired;
        if (!source) {
          const fetched =
            request.kind === "url"
              ? await this.d.network.fetch(request.url!, abort.signal)
              : {
                  title: request.title,
                  url: "",
                  content: await this.d.importText(
                    request.file_path!,
                    library_id,
                    id,
                  ),
                };
          ensure();
          source = await this.d.rpc("library.ingest", {
            library_id,
            id,
            title: fetched.title.slice(0, 150) || request.title,
            url: fetched.url,
            content: fetched.content,
            source_kind: request.source_kind,
            origin: `inbox:${id}`,
          });
          ensure();
        }
        await this.d.rpc(
          "library.inbox.put",
          {
            library_id,
            id,
            revision: record.revision,
            data: {
              ...request,
              title: source.title,
              state: "done",
              source_id: source.id,
              error: "",
            },
          },
          "main",
        );
        this.d.completed?.(library_id, id, request.file_path);
        this.d.changed(library_id);
        this.d.ingested(library_id);
        return source;
      } catch (e) {
        if (
          record?.data &&
          owner === this.d.owner() &&
          !abort.signal.aborted &&
          !/MEMORY_LIMIT|STALE/.test(String(e))
        ) {
          await this.d.rpc(
            "library.inbox.put",
            {
              library_id,
              id,
              revision: record.revision,
              data: {
                ...payload(record.data),
                state: "failed",
                error: String(e instanceof Error ? e.message : e).slice(
                  0,
                  1800,
                ),
              },
            },
            "main",
          );
          this.d.changed(library_id);
        }
        throw e;
      } finally {
        if (this.active.get(key)?.abort === abort) this.active.delete(key);
      }
    })();
    this.active.set(key, { abort, promise });
    return promise;
  }
  async recover() {
    if (this.recovering || this.active.size || !this.d.available()) return;
    this.recovering = true;
    const owner = this.d.owner();
    try {
      for (const library of await this.d.rpc("library.list")) {
        if (owner !== this.d.owner() || !this.d.available()) return;
        const pending = await this.d.rpc("library.inbox.list", {
          library_id: library.id,
          state: "pending",
        });
        if (pending.items.length) {
          await this.run(library.id, pending.items[0].id);
          return;
        }
      }
    } finally {
      this.recovering = false;
    }
  }
  stop() {
    for (const entry of this.active.values())
      entry.abort.abort(Error("CANCELLED: 資料の取り込みを中断しました"));
  }
}
