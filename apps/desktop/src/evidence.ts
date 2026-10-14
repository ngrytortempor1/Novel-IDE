import { randomUUID } from "node:crypto";
export type Evidence = {
  id: string;
  runId: string;
  projectId: string;
  nodeId: string;
  revision: string;
  start: number;
  end: number;
  complete: boolean;
  content: string;
};
export type Finding = {
  id: string;
  category: "quote" | "interpretation" | "contradiction" | "question";
  claim: string;
  evidence_ids: string[];
  uncertainty: string;
  suggested_action: string;
};
export class EvidenceRegistry {
  private evidence = new Map<string, Evidence>();
  private findings = new Map<string, Finding>();
  private bytes = 0;
  constructor(
    private runId: string,
    private projectId: string,
    private scope: readonly string[],
  ) {}
  register(
    nodeId: string,
    revision: string,
    start: number,
    end: number,
    complete: boolean,
    content: string,
  ) {
    if (
      !this.scope.includes(nodeId) ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      Array.from(content).length !== end - start
    )
      throw new Error("EVIDENCE: 取得範囲が不正です");
    const bytes = Buffer.byteLength(content);
    if (this.evidence.size >= 32 || this.bytes + bytes > 128 * 1024)
      throw new Error("BUDGET: 根拠の保持上限です");
    const evidence: Evidence = {
      id: randomUUID(),
      runId: this.runId,
      projectId: this.projectId,
      nodeId,
      revision,
      start,
      end,
      complete,
      content,
    };
    this.evidence.set(evidence.id, evidence);
    this.bytes += bytes;
    return this.public(evidence);
  }
  private public(e: Evidence) {
    return {
      evidence_id: e.id,
      node_id: e.nodeId,
      revision: e.revision,
      start: e.start,
      end: e.end,
      range_unit: "codepoint",
      complete: e.complete,
      kind: "body_excerpt",
      run_id: e.runId,
    };
  }
  async verify(ids: string[], revision: (id: string) => Promise<string>) {
    if (!ids.length || ids.length > 32 || new Set(ids).size !== ids.length)
      throw new Error("EVIDENCE: 根拠IDを指定してください");
    const out: Evidence[] = [];
    for (const id of ids) {
      const e = this.evidence.get(id);
      if (
        !e ||
        e.runId !== this.runId ||
        e.projectId !== this.projectId ||
        !this.scope.includes(e.nodeId)
      )
        throw new Error("PERMISSION: 根拠IDは今回の取得範囲外です");
      if ((await revision(e.nodeId)) !== e.revision)
        throw new Error("STALE: 根拠の本文が変わりました");
      out.push(e);
    }
    return out;
  }
  async submit(
    input: Omit<Finding, "id">[],
    revision: (id: string) => Promise<string>,
  ) {
    if (input.length > 32 || this.findings.size + input.length > 64)
      throw new Error("BUDGET: 指摘の保持上限です");
    const out: Finding[] = [];
    for (const raw of input) {
      if (
        !["quote", "interpretation", "contradiction", "question"].includes(
          raw.category,
        ) ||
        typeof raw.claim !== "string" ||
        Buffer.byteLength(raw.claim) > 2048 ||
        Buffer.byteLength(raw.uncertainty) > 512 ||
        Buffer.byteLength(raw.suggested_action) > 1024
      )
        throw new Error("SCHEMA: 指摘の形式");
      const evidence = raw.evidence_ids.length
        ? await this.verify(raw.evidence_ids, revision)
        : [];
      if (raw.category !== "question" && !evidence.length)
        throw new Error("EVIDENCE: 指摘には本文の根拠が必要です");
      if (
        raw.category === "quote" &&
        !evidence.some((e) => e.content.includes(raw.claim))
      )
        throw new Error("EVIDENCE: 引用が取得した本文と一致しません");
      if (
        raw.category === "contradiction" &&
        (evidence.length < 2 ||
          new Set(
            evidence.map(
              (e) => `${e.nodeId}:${e.revision}:${e.start}:${e.end}`,
            ),
          ).size < 2)
      )
        throw new Error("EVIDENCE: 矛盾には二つの取得範囲が必要です");
      out.push({ ...raw, id: randomUUID() });
    }
    for (const finding of out) this.findings.set(finding.id, finding);
    return out;
  }
  coverage() {
    const groups = new Map<
      string,
      {
        node_id: string;
        revision: string;
        ranges: { start: number; end: number }[];
      }
    >();
    for (const e of this.evidence.values()) {
      const key = e.nodeId + ":" + e.revision;
      let group = groups.get(key);
      if (!group) {
        group = { node_id: e.nodeId, revision: e.revision, ranges: [] };
        groups.set(key, group);
      }
      group.ranges.push({ start: e.start, end: e.end });
    }
    return [...groups.values()].map((g) => {
      g.ranges.sort((a, b) => a.start - b.start || a.end - b.end);
      const merged: { start: number; end: number }[] = [];
      for (const range of g.ranges) {
        const last = merged.at(-1);
        if (last && range.start <= last.end)
          last.end = Math.max(last.end, range.end);
        else merged.push({ ...range });
      }
      return {
        ...g,
        ranges: merged,
        retrieved_codepoints: merged.reduce((n, r) => n + r.end - r.start, 0),
        label: "取得した範囲。理解・点検完了率ではありません",
      };
    });
  }
  listFindings() {
    return [...this.findings.values()].map((f) => ({
      ...f,
      sources: f.evidence_ids
        .map((id) => this.evidence.get(id))
        .filter((v): v is Evidence => !!v)
        .map((e) => this.public(e)),
    }));
  }
  sources() {
    return [...this.evidence.values()].map((e) => this.public(e));
  }
  dispose() {
    this.evidence.clear();
    this.findings.clear();
    this.bytes = 0;
  }
}
