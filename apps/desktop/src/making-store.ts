import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  MAX_MAKING_EVENTS,
  mergeMakingEvents,
  sanitizeMakingEvent,
  type MakingEvent,
} from "./making-log";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_MAKING_LOG_BYTES = 30 * 1024 * 1024;

export function makingLogPath(workspaceRoot: string, projectId: string): string {
  if (!workspaceRoot || !workspaceRoot.trim()) {
    throw new Error("PATH: ワークスペースが開かれていません");
  }
  if (!UUID_RE.test(projectId)) {
    throw new Error("SCHEMA: 作品IDの形式が不正です");
  }
  const projectRoot = path.resolve(workspaceRoot, "projects", projectId);
  const projectToml = path.join(projectRoot, "project.toml");
  if (!fs.existsSync(projectToml)) {
    throw new Error("NOT_FOUND: 作品が見つかりません");
  }
  return path.join(projectRoot, ".novel", "making-log.jsonl");
}

export function readMakingEvents(
  workspaceRoot: string,
  projectId: string,
): { events: MakingEvent[]; fileBytes: number } {
  const file = makingLogPath(workspaceRoot, projectId);
  if (!fs.existsSync(file)) {
    return { events: [], fileBytes: 0 };
  }
  const stat = fs.statSync(file);
  const raw = fs.readFileSync(file, "utf8");
  const events: MakingEvent[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      const sanitized = sanitizeMakingEvent(parsed, projectId);
      if (sanitized) events.push(sanitized);
    } catch {
      // Tolerate truncated trailing line after an abrupt crash
    }
  }
  return { events, fileBytes: stat.size };
}

function compactEvents(events: readonly MakingEvent[]): MakingEvent[] {
  if (events.length <= MAX_MAKING_EVENTS) {
    return [...events];
  }
  // Keep recent events plus the latest snapshot before the cut for each document
  const cut = events.length - Math.floor(MAX_MAKING_EVENTS * 0.85);
  const latestSnapshots = new Map<string, MakingEvent>();
  for (let i = 0; i < cut; i++) {
    const ev = events[i];
    if (ev.kind === "snapshot" && ev.nodeId) {
      latestSnapshots.set(ev.nodeId, ev);
    }
  }
  const preserved = [...latestSnapshots.values()].sort((a, b) => a.ts - b.ts);
  return mergeMakingEvents(preserved, events.slice(cut));
}

export function replaceMakingEvents(
  workspaceRoot: string,
  projectId: string,
  events: readonly MakingEvent[],
): { count: number; fileBytes: number } {
  const file = makingLogPath(workspaceRoot, projectId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sanitized = compactEvents(
    events
      .map((ev) => sanitizeMakingEvent(ev, projectId))
      .filter((ev): ev is MakingEvent => ev !== null),
  );
  const payload =
    sanitized.map((ev) => JSON.stringify(ev)).join("\n") +
    (sanitized.length ? "\n" : "");
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, payload, "utf8");
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return {
    count: sanitized.length,
    fileBytes: Buffer.byteLength(payload, "utf8"),
  };
}

export function appendMakingEvents(
  workspaceRoot: string,
  projectId: string,
  incoming: readonly unknown[],
): { appended: number; fileBytes: number } {
  const file = makingLogPath(workspaceRoot, projectId);
  const sanitized = incoming
    .map((item) => sanitizeMakingEvent(item, projectId))
    .filter((ev): ev is MakingEvent => ev !== null);
  if (!sanitized.length) {
    const fileBytes = fs.existsSync(file) ? fs.statSync(file).size : 0;
    return { appended: 0, fileBytes };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const chunk = sanitized.map((ev) => JSON.stringify(ev)).join("\n") + "\n";
  const currentSize = fs.existsSync(file) ? fs.statSync(file).size : 0;
  if (currentSize + Buffer.byteLength(chunk, "utf8") > MAX_MAKING_LOG_BYTES) {
    const existing = readMakingEvents(workspaceRoot, projectId).events;
    const merged = compactEvents(mergeMakingEvents(existing, sanitized));
    const replaced = replaceMakingEvents(workspaceRoot, projectId, merged);
    return { appended: sanitized.length, fileBytes: replaced.fileBytes };
  }
  fs.appendFileSync(file, chunk, "utf8");
  return {
    appended: sanitized.length,
    fileBytes: fs.statSync(file).size,
  };
}
