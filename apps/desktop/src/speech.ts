import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { readPiFrames } from "./pi-harness";
import {
  speechText,
  speechRange,
  type Pronunciation,
  type SpeechSpan,
} from "./speech-text";
type Binding = {
  project_id: string;
  node_id: string;
  revision: string;
  generation: number;
  voice: string;
  rate: number;
  paragraphs: {
    start: number;
    end: number;
    utf16Start: number;
    utf16End: number;
  }[];
  index: number;
  content: string;
  dictionary: Pronunciation[];
  segmentId: string;
  spans: SpeechSpan[];
  paused: boolean;
};
export class NativeSpeech {
  private child: ChildProcess | null = null;
  private generation = 0;
  private binding?: Binding;
  private idle?: NodeJS.Timeout;
  private pending = new Map<
    string,
    {
      resolve: (v: any) => void;
      reject: (e: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();
  constructor(
    private tools: string,
    private rpc: (method: string, p: any) => Promise<any>,
    private emit: (event: string, data: any) => void,
    private output?: { waveFile: string },
  ) {}
  private ensure() {
    if (process.platform !== "win32")
      throw new Error("PLATFORM: Windowsの音声を利用します");
    if (this.idle) {
      clearTimeout(this.idle);
      this.idle = undefined;
    }
    if (this.child) return;
    const child = spawn(
      path.join(this.tools, "runtime", "novel-speech.exe"),
      [],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
    );
    this.child = child;
    const ended = () => {
      if (this.child !== child) return;
      this.child = null;
      this.binding = undefined;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error("SPEECH: 音声処理が停止しました"));
      }
      this.pending.clear();
      this.emit("speech.state", this.status());
    };
    child.on("error", ended);
    child.on("close", ended);
    child.stdin?.on("error", ended);
    child.stderr?.on("data", () => {});
    readPiFrames(
      child.stdout!,
      (message) => {
        if (this.child !== child) return;
        if (message.type === "response") {
          const p = this.pending.get(message.id);
          if (!p) return;
          clearTimeout(p.timer);
          this.pending.delete(message.id);
          if (message.error) p.reject(new Error(String(message.error)));
          else p.resolve(message);
          return;
        }
        const b = this.binding;
        if (!b || message.segment_id !== b.segmentId) return;
        if (message.type === "word") {
          const range = speechRange(
            b.spans,
            z.number().int().nonnegative().parse(message.start),
            z.number().int().nonnegative().parse(message.length),
          );
          if (range)
            this.emit("speech.range", {
              project_id: b.project_id,
              node_id: b.node_id,
              revision: b.revision,
              generation: b.generation,
              range_unit: "codepoint",
              ...range,
            });
        }
        if (message.type === "done") {
          if (message.cancelled || message.error) {
            this.binding = undefined;
            this.emit("speech.state", {
              ...this.status(),
              error: message.error || "",
            });
            this.scheduleIdle();
            return;
          }
          b.index++;
          if (b.index >= b.paragraphs.length) {
            this.binding = undefined;
            this.emit("speech.state", this.status());
            this.scheduleIdle();
          } else
            void this.next(b).catch((e) => {
              void this.stop();
              this.emit("speech.error", { message: e.message });
            });
        }
      },
      () => {
        child.kill();
        ended();
      },
    );
  }
  private request(command: string, p: any = {}) {
    this.ensure();
    if (this.pending.size >= 8) throw new Error("BUSY: 音声操作の上限です");
    const id = randomUUID(),
      child = this.child!;
    return new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("TIMEOUT: 音声操作を停止しました"));
        child.kill();
      }, 10000);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin!.write(JSON.stringify({ id, command, ...p }) + "\n");
    });
  }
  async voices() {
    const result = await this.request("voices");
    this.scheduleIdle();
    return { voices: result.voices, offline: true };
  }
  async play(p: any) {
    const input = z
      .object({
        project_id: z.string().uuid(),
        node_id: z.string().uuid(),
        revision: z.string().regex(/^[a-f0-9]{64}$/),
        voice: z.string().min(1).max(256),
        rate: z.number().int().min(-10).max(10),
        start: z.number().int().nonnegative().optional(),
        end: z.number().int().nonnegative().optional(),
      })
      .strict()
      .parse(p);
    await this.stop();
    const generation = ++this.generation;
    const doc = await this.rpc("document.read", {
      project_id: input.project_id,
      node_id: input.node_id,
    });
    if (doc.revision !== input.revision)
      throw new Error(
        "CONFLICT: 原稿が変わりました。読み上げを開始し直してください",
      );
    const dictionary = await this.rpc("speech.dictionary.get", {
      project_id: input.project_id,
    });
    const start = input.start ?? 0,
      end = input.end ?? Number.MAX_SAFE_INTEGER;
    if (start > end) throw new Error("RANGE: 読み上げ範囲");
    const paragraphs: Binding["paragraphs"] = [];
    let cp = 0,
      utf16 = 0,
      firstCP = start,
      first16 = 0;
    for (const char of doc.content as string) {
      if (cp === start) first16 = utf16;
      utf16 += char.length;
      cp++;
      if (cp > start && cp <= end && (cp - firstCP >= 4096 || char === "\n")) {
        paragraphs.push({
          start: firstCP,
          end: cp,
          utf16Start: first16,
          utf16End: utf16,
        });
        firstCP = cp;
        first16 = utf16;
        if (paragraphs.length > 10000)
          throw new Error(
            "LIMIT: 読み上げは1万段落までです。範囲を選択してください",
          );
      }
      if (cp === end) {
        if (firstCP < cp)
          paragraphs.push({
            start: firstCP,
            end: cp,
            utf16Start: first16,
            utf16End: utf16,
          });
        firstCP = cp;
        break;
      }
    }
    if (start > cp || (input.end !== undefined && end > cp))
      throw new Error("RANGE: 読み上げ範囲");
    if (input.end === undefined && firstCP < cp)
      paragraphs.push({
        start: firstCP,
        end: cp,
        utf16Start: first16,
        utf16End: utf16,
      });
    if (!paragraphs.length)
      throw new Error("EMPTY: 読み上げる原稿がありません");
    // Only one captured document and one active paragraph are retained.
    const b: Binding = {
      ...input,
      generation,
      paragraphs,
      index: 0,
      content: doc.content,
      dictionary: dictionary.data.items,
      segmentId: "",
      spans: [],
      paused: false,
    };
    if (generation !== this.generation)
      throw new Error("CANCELLED: 読み上げを中止しました");
    this.binding = b;
    try {
      await this.next(b);
    } catch (error) {
      if (this.binding === b) {
        this.binding = undefined;
        this.emit("speech.state", this.status());
        this.scheduleIdle();
      }
      throw error;
    }
    return this.status();
  }
  private async next(b: Binding) {
    if (this.binding !== b) return;
    const current = await this.rpc("document.check", {
      project_id: b.project_id,
      node_id: b.node_id,
    });
    if (current.revision !== b.revision || this.binding !== b)
      throw new Error("CONFLICT: 原稿が変わったため読み上げを停止しました");
    const para = b.paragraphs[b.index];
    const text = b.content.slice(para.utf16Start, para.utf16End);
    const transformed = speechText(text, b.dictionary, para.start);
    b.spans = transformed.spans;
    b.segmentId = randomUUID();
    await this.request("speak", {
      segment_id: b.segmentId,
      text: transformed.text,
      voice: b.voice,
      rate: b.rate,
      ...(this.output ? { wave_file: this.output.waveFile } : {}),
    });
    if (this.binding === b) this.emit("speech.state", this.status());
  }
  async pause() {
    const b = this.binding;
    if (b) {
      await this.request("pause");
      if (this.binding === b) b.paused = true;
    }
    this.emit("speech.state", this.status());
    return this.status();
  }
  async resume() {
    const b = this.binding;
    if (b) {
      await this.request("resume");
      if (this.binding === b) b.paused = false;
    }
    this.emit("speech.state", this.status());
    return this.status();
  }
  async paragraph(delta: number) {
    const b = this.binding;
    if (!b) return this.status();
    b.segmentId = randomUUID();
    await this.request("stop");
    b.index = Math.max(0, Math.min(b.paragraphs.length - 1, b.index + delta));
    b.paused = false;
    await this.next(b);
    return this.status();
  }
  async stop() {
    this.generation++;
    const wasPlaying = !!this.binding;
    this.binding = undefined;
    if (!wasPlaying) return this.status();
    if (this.child) {
      await this.request("stop").catch(() => {});
      this.scheduleIdle();
    }
    this.emit("speech.state", this.status());
    return this.status();
  }
  changed(projectId: string, nodeId: string, revision: string) {
    const b = this.binding;
    if (
      b &&
      b.project_id === projectId &&
      b.node_id === nodeId &&
      b.revision !== revision
    )
      void this.stop();
  }
  status() {
    const b = this.binding;
    return {
      playing: !!b,
      paused: b?.paused || false,
      project_id: b?.project_id,
      node_id: b?.node_id,
      revision: b?.revision,
      generation: b?.generation ?? this.generation,
      paragraph: b ? b.index + 1 : 0,
      paragraphs: b?.paragraphs.length || 0,
      helperProcesses: this.child ? 1 : 0,
    };
  }
  private scheduleIdle() {
    if (this.binding || this.pending.size || !this.child) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => this.dispose(), 15000);
  }
  dispose() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
    this.binding = undefined;
    this.generation++;
    this.child?.kill();
  }
}
