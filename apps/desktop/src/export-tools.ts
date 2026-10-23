import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";

const executablePath = z
  .string()
  .min(1)
  .max(32768)
  .refine(
    (value) => path.isAbsolute(value) && !value.includes("\0"),
    "実行ファイルの絶対パスが必要です",
  );
const settingsSchema = z
  .object({
    version: z.literal(1),
    libreoffice: executablePath.nullable(),
  })
  .strict();

export type ExportToolsStatus = {
  path: string | null;
  available: boolean | null;
  error?: string;
};

/** Device-local tool choices; never part of project presets or workspace backups. */
export class ExportToolsSettings {
  private changing = false;
  constructor(
    private file: string,
    private io: typeof fs = fs,
  ) {}

  configuredPath(): string | null {
    if (!this.io.existsSync(this.file)) return null;
    if (this.io.statSync(this.file).size > 100000)
      throw Error("変換ツール設定が大きすぎます");
    return settingsSchema.parse(
      JSON.parse(this.io.readFileSync(this.file, "utf8")),
    ).libreoffice;
  }

  private validate(file: string) {
    executablePath.parse(file);
    const resolved = this.io.realpathSync(file);
    if (!this.io.statSync(resolved).isFile())
      throw Error("LibreOfficeの実行ファイルを選択してください");
    if (process.platform === "win32") {
      if (!/\.(exe|com)$/i.test(resolved))
        throw Error("Windowsでは.exeまたは.comを選択してください");
    } else this.io.accessSync(resolved, fs.constants.X_OK);
    return resolved;
  }

  status(): ExportToolsStatus {
    let selected: string | null;
    try {
      selected = this.configuredPath();
    } catch {
      return {
        path: null,
        available: null,
        error:
          "保存された変換ツール設定を読み込めません。実行ファイルを選び直すか、自動検出に戻してください。",
      };
    }
    if (!selected) return { path: null, available: null };
    try {
      this.validate(selected);
      return { path: selected, available: true };
    } catch {
      return {
        path: selected,
        available: false,
        error:
          "指定した実行ファイルを利用できません。導入先と実行権限を確認して選び直してください。",
      };
    }
  }

  async update(
    selected: string | null,
    configure: (file: string | null) => Promise<unknown>,
  ) {
    if (this.changing) throw Error("BUSY: 変換ツールの設定中です");
    this.changing = true;
    let applied = false;
    let previous: string | null = null;
    try {
      try {
        previous = this.configuredPath();
      } catch {
        /* Explicit reset repairs invalid device settings. */
      }
      const next = selected === null ? null : this.validate(selected);
      applied = true;
      await configure(next);
      this.io.mkdirSync(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      let descriptor: number | undefined;
      try {
        descriptor = this.io.openSync(temporary, "wx", 0o600);
        this.io.writeFileSync(
          descriptor,
          JSON.stringify({ version: 1, libreoffice: next }),
        );
        this.io.fsyncSync(descriptor);
        this.io.closeSync(descriptor);
        descriptor = undefined;
        this.io.renameSync(temporary, this.file);
      } finally {
        try {
          if (descriptor !== undefined) this.io.closeSync(descriptor);
        } finally {
          this.io.rmSync(temporary, { force: true });
        }
      }
      return this.status();
    } catch (error) {
      if (applied) await configure(previous).catch(() => {});
      throw error;
    } finally {
      this.changing = false;
    }
  }
}
