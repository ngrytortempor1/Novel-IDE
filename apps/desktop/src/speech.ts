import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { readPiFrames } from "./pi-harness";
import {
  speechPlaySchema,
  speechCoursePlaySchema,
  speechCourseItemInputSchema,
  speechDictionaryPreviewSchema,
  type speechSourceSchema,
} from "./speech-course-contract";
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
  dictionaryRevision: string;
  documentLength: number;
  completed: Set<number>;
  position?: { start: number; end: number };
  source: z.infer<typeof speechSourceSchema>;
  dictionaryPreview: boolean;
  courseId?: string;
  structureRevision?: string;
  label?: string;
};
type Course = {
  id: string;
  courseId: string;
  revision: string;
  projectId: string;
  title: string;
  items: any[];
  index: number;
  startIndex: number;
  allPlayed: boolean;
  voice: string;
  rate: number;
  control: number;
  dictionaryRevision: string;
  structureRevision: string;
  dictionaryPreview?: z.infer<typeof speechDictionaryPreviewSchema>;
};
type Completion = {
  ticket_id: string;
  project_id: string;
  node_id: string;
  body_revision: string;
  dictionary_revision: string;
  voice: string;
  rate: number;
  start: number;
  end: number;
};
type Mark = {
  project_id: string;
  node_id: string;
  body_revision: string;
  generation: number;
  start: number;
  end: number;
  exact: string;
  promise?: Promise<any>;
  result?: any;
};
export class NativeSpeech {
  private child: ChildProcess | null = null;
  private generation = 0;
  private binding?: Binding;
  private idle?: NodeJS.Timeout;
  private lifetime = 0;
  private completions = new Map<string, Completion>();
  private marks = new Map<string, Mark>();
  private course?: Course;
  private control = 0;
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
      this.course = undefined;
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
          if (range) {
            b.position = range;
            this.emit("speech.range", {
              project_id: b.project_id,
              node_id: b.node_id,
              revision: b.revision,
              generation: b.generation,
              range_unit: "codepoint",
              source: b.source,
              ...range,
            });
          }
        }
        if (message.type === "done") {
          if (message.cancelled || message.error) {
            this.binding = undefined;
            this.course = undefined;
            this.emit("speech.state", {
              ...this.status(),
              error: message.error || "",
            });
            this.scheduleIdle();
            return;
          }
          b.completed.add(b.index);
          b.index++;
          if (b.index >= b.paragraphs.length) {
            this.completed(b);
            this.binding = undefined;
            const course = this.course;
            if (course && b.courseId === course.id) {
              if (b.completed.size !== b.paragraphs.length)
                course.allPlayed = false;
              course.index++;
              if (course.index < course.items.length) {
                this.emit("speech.state", this.status());
                void this.startCourseItem(course).catch((e) =>
                  this.courseFailed(course, e),
                );
                return;
              }
              this.course = undefined;
              this.emit("speech.course.completed", {
                project_id: course.projectId,
                course_id: course.courseId,
                revision: course.revision,
                start_index: course.startIndex,
                completed_all: course.startIndex === 0 && course.allPlayed,
              });
            }
            this.emit("speech.state", this.status());
            this.scheduleIdle();
          } else
            void this.next(b).catch((e) => {
              if (this.binding !== b) return;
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
  async play(p: unknown) {
    const input = speechPlaySchema.parse(p),
      control = ++this.control;
    await this.stopInternal();
    if (control !== this.control)
      throw Error("CANCELLED: 再生要求が失効しました");
    return this.start(input);
  }
  private async start(
    input: z.infer<typeof speechPlaySchema>,
    course?: Course,
  ) {
    const generation = ++this.generation;
    const epoch = this.lifetime;
    const ensure = () => {
      if (
        generation !== this.generation ||
        epoch !== this.lifetime ||
        (course && this.course !== course)
      )
        throw Error("CANCELLED: 読み上げの参照が失効しました");
    };
    const doc = await this.rpc("speech.source.read", {
      project_id: input.project_id,
      node_id: input.node_id,
      revision: input.revision,
      source: input.source,
    });
    ensure();
    if (doc.revision !== input.revision)
      throw new Error(
        "CONFLICT: 原稿が変わりました。読み上げを開始し直してください",
      );
    const dictionary = await this.rpc("speech.dictionary.get", {
      project_id: input.project_id,
    });
    ensure();
    if (
      input.dictionary_revision !== undefined &&
      input.dictionary_revision !== dictionary.revision
    )
      throw Error(
        "STALE: コースに記録した発音辞書版が変更されています。コースを作り直してください",
      );
    if (
      input.dictionary_preview &&
      input.dictionary_preview.revision !== dictionary.revision
    )
      throw Error("STALE: 試聴の基準辞書が変更されています");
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
    if (input.quote_hash) {
      const hash = createHash("sha256");
      for (const para of paragraphs)
        hash.update(
          (doc.content as string).slice(para.utf16Start, para.utf16End),
        );
      if (hash.digest("hex") !== input.quote_hash)
        throw Error("HASH: 聴読範囲の引用が一致しません");
    }
    // Only one captured document and one active paragraph are retained.
    const b: Binding = {
      ...input,
      generation,
      paragraphs,
      index: 0,
      content: doc.content,
      dictionary: input.dictionary_preview?.items || dictionary.data.items,
      segmentId: "",
      spans: [],
      paused: false,
      dictionaryRevision: dictionary.revision,
      documentLength: (() => {
        let count = 0;
        for (const _ of doc.content as string) count++;
        return count;
      })(),
      completed: new Set(),
      dictionaryPreview: !!input.dictionary_preview,
      courseId: course?.id,
      structureRevision: course?.structureRevision,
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
  async playCourse(p: unknown) {
    const input = speechCoursePlaySchema.parse(p),
      control = ++this.control;
    await this.stopInternal();
    const epoch = this.lifetime;
    if (control !== this.control)
      throw Error("CANCELLED: コースの再生要求が失効しました");
    const state = await this.rpc("speech.course.read", {
      project_id: input.project_id,
      course_id: input.course_id,
      revision: input.revision,
    });
    if (epoch !== this.lifetime || control !== this.control)
      throw Error("CANCELLED: コースの接続が変わりました");
    const items = z.array(z.unknown()).min(1).max(128).parse(state.data.items);
    if (input.start_index >= items.length)
      throw Error("RANGE: コースの開始位置");
    const course: Course = {
      id: randomUUID(),
      courseId: input.course_id,
      revision: input.revision,
      projectId: input.project_id,
      title: z.string().max(256).parse(state.data.title),
      items,
      index: input.start_index,
      startIndex: input.start_index,
      allPlayed: true,
      voice: input.voice,
      rate: input.rate,
      control,
      dictionaryRevision: z
        .union([z.literal(""), z.string().regex(/^[a-f0-9]{64}$/)])
        .parse(state.data.dictionary_revision),
      structureRevision: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .parse(state.data.structure_revision),
      ...(state.data.preview_dictionary
        ? {
            dictionaryPreview: speechDictionaryPreviewSchema.parse(
              state.data.preview_dictionary,
            ),
          }
        : {}),
    };
    this.course = course;
    try {
      await this.startCourseItem(course);
    } catch (e) {
      this.courseFailed(course, e);
      throw e;
    }
    return this.status();
  }
  private async startCourseItem(course: Course) {
    if (this.course !== course || this.control !== course.control)
      throw Error("CANCELLED: コースが停止しました");
    const raw = course.items[course.index];
    const item = speechCourseItemInputSchema.parse({
      node_id: raw.node_id,
      revision: raw.revision,
      source: raw.source,
      start: raw.start,
      end: raw.end,
      category: raw.category,
      label: raw.label,
      rate: raw.rate,
    });
    const input = speechPlaySchema.parse({
      project_id: course.projectId,
      node_id: item.node_id,
      revision: item.revision,
      start: item.start,
      end: item.end,
      source: item.source,
      voice: course.voice,
      rate: Math.max(-10, Math.min(10, course.rate + item.rate)),
      label: item.label,
      quote_hash: raw.quote_hash,
      dictionary_revision: course.dictionaryRevision,
      ...(course.dictionaryPreview
        ? { dictionary_preview: course.dictionaryPreview }
        : {}),
    });
    return this.start(input, course);
  }
  private courseFailed(course: Course, error: unknown) {
    if (this.course !== course) return;
    this.course = undefined;
    this.binding = undefined;
    this.generation++;
    this.emit("speech.error", {
      message:
        error instanceof Error
          ? error.message
          : "SPEECH: コースの再生に失敗しました",
    });
    this.emit("speech.state", this.status());
    this.scheduleIdle();
  }
  private async next(b: Binding) {
    if (this.binding !== b) return;
    const current = await this.rpc("speech.source.check", {
      project_id: b.project_id,
      node_id: b.node_id,
      revision: b.revision,
      source: b.source,
      dictionary_revision: b.dictionaryRevision,
      ...(b.structureRevision
        ? { structure_revision: b.structureRevision }
        : {}),
    });
    if (current.revision !== b.revision || this.binding !== b)
      throw new Error("CONFLICT: 原稿が変わったため読み上げを停止しました");
    const para = b.paragraphs[b.index];
    const text = b.content.slice(para.utf16Start, para.utf16End);
    const transformed = speechText(text, b.dictionary, para.start);
    b.spans = transformed.spans;
    b.position = undefined;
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
    this.control++;
    return this.stopInternal();
  }
  private async stopInternal() {
    this.generation++;
    const wasPlaying = !!this.binding || !!this.course;
    this.binding = undefined;
    this.course = undefined;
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
      b.source.kind === "current" &&
      b.project_id === projectId &&
      b.node_id === nodeId &&
      b.revision !== revision
    )
      void this.stop();
  }
  dictionaryChanged(projectId: string, revision: string) {
    if (
      (this.binding?.project_id === projectId &&
        this.binding.dictionaryRevision !== revision) ||
      (this.course?.projectId === projectId &&
        this.course.dictionaryRevision !== revision)
    )
      void this.stop();
  }
  status() {
    const b = this.binding;
    return {
      playing: !!b || !!this.course,
      paused: b?.paused || false,
      project_id: b?.project_id || this.course?.projectId,
      node_id: b?.node_id,
      revision: b?.revision,
      generation: b?.generation ?? this.generation,
      paragraph: b ? b.index + 1 : 0,
      paragraphs: b?.paragraphs.length || 0,
      helperProcesses: this.child ? 1 : 0,
      source: b?.source,
      dictionary_preview: b?.dictionaryPreview || false,
      label: b?.label,
      course: this.course
        ? {
            id: this.course.courseId,
            revision: this.course.revision,
            title: this.course.title,
            index: this.course.index,
            count: this.course.items.length,
            project_id: this.course.projectId,
          }
        : undefined,
      completions: [...this.completions.values()].map((t) => ({ ...t })),
    };
  }
  private completed(b: Binding) {
    if (b.source.kind !== "current" || b.dictionaryPreview) return;
    if (
      b.completed.size !== b.paragraphs.length ||
      b.paragraphs[0].start !== 0 ||
      b.paragraphs[b.paragraphs.length - 1].end !== b.documentLength
    )
      return;
    const ticket: Completion = {
      ticket_id: randomUUID(),
      project_id: b.project_id,
      node_id: b.node_id,
      body_revision: b.revision,
      dictionary_revision: b.dictionaryRevision,
      voice: b.voice,
      rate: b.rate,
      start: 0,
      end: b.documentLength,
    };
    this.completions.set(ticket.ticket_id, ticket);
    while (this.completions.size > 8)
      this.completions.delete(this.completions.keys().next().value!);
  }
  async confirm(p: unknown) {
    const input = z
      .object({ project_id: z.string().uuid(), ticket_id: z.string().uuid() })
      .strict()
      .parse(p);
    const ticket = this.completions.get(input.ticket_id);
    if (!ticket || ticket.project_id !== input.project_id)
      throw Error("STALE: 全文再生の確認票が失効しました");
    const epoch = this.lifetime;
    const current = await this.rpc("speech.confirmation.list", {
      project_id: input.project_id,
    });
    if (
      epoch !== this.lifetime ||
      this.completions.get(input.ticket_id) !== ticket
    )
      throw Error("CANCELLED: 音声確認の対象が変わりました");
    const { ticket_id, ...record } = ticket;
    const result = await this.rpc("speech.confirmation.record", {
      ...record,
      revision: current.revision,
      operation_id: ticket_id,
    });
    if (epoch !== this.lifetime)
      throw Error("CANCELLED: 音声確認の接続が変わりました");
    this.emit("speech.confirmation.changed", { project_id: input.project_id });
    return result;
  }
  async mark(p: unknown) {
    const input = z
      .object({
        project_id: z.string().uuid(),
        generation: z.number().int().nonnegative(),
        mark_id: z.string().uuid(),
      })
      .strict()
      .parse(p);
    let mark = this.marks.get(input.mark_id);
    if (
      mark &&
      (mark.project_id !== input.project_id ||
        mark.generation !== input.generation)
    )
      throw Error("CONFLICT: 音声確認印の対象が異なります");
    if (!mark) {
      const b = this.binding;
      if (
        !b ||
        b.source.kind !== "current" ||
        b.project_id !== input.project_id ||
        b.generation !== input.generation ||
        !b.position
      )
        throw Error("STALE: 再生位置を取得してから確認印を付けてください");
      if (this.marks.size >= 128) {
        const oldest = [...this.marks].find(([, value]) => value.result);
        if (!oldest) throw Error("LIMIT: 保存前の音声確認印が多すぎます");
        this.marks.delete(oldest[0]);
      }
      const { start, end } = b.position;
      const paragraph = b.paragraphs[b.index];
      if (start < paragraph.start || end > paragraph.end || start >= end)
        throw Error("RANGE: 再生位置の原文対応が不正です");
      let exact = "",
        at = paragraph.start;
      for (const char of b.content.slice(
        paragraph.utf16Start,
        paragraph.utf16End,
      )) {
        if (at >= end) break;
        if (at >= start) exact += char;
        at++;
      }
      mark = {
        project_id: b.project_id,
        node_id: b.node_id,
        body_revision: b.revision,
        generation: b.generation,
        start,
        end,
        exact,
      };
      this.marks.set(input.mark_id, mark);
    }
    if (mark.result) return mark.result;
    if (mark.promise) return mark.promise;
    const captured = mark,
      epoch = this.lifetime;
    const ensure = () => {
      if (epoch !== this.lifetime || this.marks.get(input.mark_id) !== captured)
        throw Error("CANCELLED: 音声確認印の接続が変わりました");
    };
    captured.promise = (async () => {
      const snapshot = await this.rpc("annotations.list", {
        project_id: captured.project_id,
      });
      ensure();
      const existing = snapshot.data.items.find(
        (a: any) => a.id === input.mark_id,
      );
      if (existing) {
        if (
          existing.node_id !== captured.node_id ||
          existing.body_revision !== captured.body_revision ||
          existing.start !== captured.start ||
          existing.end !== captured.end ||
          existing.exact !== captured.exact ||
          existing.note !== "音声確認：聞いて気付いた箇所"
        )
          throw Error(
            "CONFLICT: 確認印IDが別の注釈または更新済みの注釈に使われています",
          );
      } else {
        await this.rpc("annotations.upsert", {
          project_id: captured.project_id,
          revision: snapshot.revision,
          annotation: {
            id: input.mark_id,
            node_id: captured.node_id,
            body_revision: captured.body_revision,
            range_unit: "codepoint",
            start: captured.start,
            end: captured.end,
            exact: captured.exact,
            note: "音声確認：聞いて気付いた箇所",
          },
        });
        ensure();
      }
      captured.result = {
        annotation_id: input.mark_id,
        node_id: captured.node_id,
      };
      this.emit("annotations.changed", { project_id: captured.project_id });
      this.emit("speech.marked", {
        project_id: captured.project_id,
        ...captured.result,
      });
      return captured.result;
    })().finally(() => {
      captured.promise = undefined;
    });
    return captured.promise;
  }
  private scheduleIdle() {
    if (this.binding || this.course || this.pending.size || !this.child) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.idle = undefined;
      if (this.binding || this.course || this.pending.size) return;
      const child = this.child;
      this.child = null;
      child?.kill();
      this.emit("speech.state", this.status());
    }, 15000);
  }
  dispose() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
    this.binding = undefined;
    this.generation++;
    this.control++;
    this.course = undefined;
    this.lifetime++;
    this.completions.clear();
    this.marks.clear();
    this.child?.kill();
  }
}
