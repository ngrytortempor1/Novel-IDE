import fs from "node:fs/promises";
import path from "node:path";

/** Main passes an OS-selected path. DOCX uses Core's existing validated importer. */
export async function libraryImportText(file: string): Promise<string> {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink())
    throw Error("PATH: 通常の資料ファイルを選択してください");
  if (![".txt", ".md"].includes(path.extname(file).toLowerCase()))
    throw Error("TYPE: TXT・Markdownを選択してください");
  const limit = 1024 * 1024;
  if (stat.size > limit) throw Error("LIMIT: テキストは1 MiBまでです");
  const handle = await fs.open(file, "r");
  try {
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const result = await handle.read(
        bytes,
        length,
        bytes.length - length,
        null,
      );
      if (!result.bytesRead) break;
      length += result.bytesRead;
    }
    if (length > limit) throw Error("LIMIT: テキストは1 MiBまでです");
    return new TextDecoder("utf-8", { fatal: true })
      .decode(bytes.subarray(0, length))
      .replace(/^\uFEFF/, "");
  } finally {
    await handle.close();
  }
}
