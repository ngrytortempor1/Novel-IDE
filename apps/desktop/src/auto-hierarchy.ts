export type PlannedNodeKind =
  | "part"
  | "chapter"
  | "scene"
  | "character"
  | "world"
  | "note"
  | "reference"
  | "term";

export type HierarchyGranularity = "flat" | "standard" | "detailed";

export type PlannedNode = {
  tempId: string;
  parentTempId: string;
  kind: PlannedNodeKind;
  title: string;
  content: string;
  memo?: string;
};

export type HierarchyPlan = {
  source: "ai" | "heuristic";
  summary: string;
  nodes: PlannedNode[];
  warnings: string[];
};

export const PLANNED_KIND_LABELS: Record<PlannedNodeKind, string> = {
  part: "部",
  chapter: "章",
  scene: "場面",
  character: "人物",
  world: "世界観",
  note: "メモ・プロット",
  reference: "資料",
  term: "用語",
};

export const GRANULARITY_LABELS: Record<
  HierarchyGranularity,
  { label: string; description: string }
> = {
  flat: {
    label: "ゆるめ・フラット（短編向け）",
    description: "部や章を極力作らず、場面・設定をフラットに整理します",
  },
  standard: {
    label: "標準（章＋場面＋設定）",
    description: "章の下に場面をぶら下げ、人物・世界観・用語も分離します",
  },
  detailed: {
    label: "しっかり（部＋章＋場面＋設定）",
    description: "部・章・場面の階層と設定ファイルを細かく構築します",
  },
};

const VALID_KINDS = new Set<PlannedNodeKind>([
  "part",
  "chapter",
  "scene",
  "character",
  "world",
  "note",
  "reference",
  "term",
]);

const CONTAINER_KINDS = new Set<PlannedNodeKind>(["part", "chapter"]);

const PART_RE = /(?:第[0-9０-９一二三四五六七八九十百]+部|^Part\s*[0-9]+|\bPart\s+[IVXLC]+)/i;
const CHAPTER_RE =
  /(?:第[0-9０-９一二三四五六七八九十百]+[章話幕]|^Chapter\s*[0-9]+|プロローグ|エピローグ|序章|終章|幕間|イントロダクション)/i;
const CHARACTER_RE = /(?:登場人物|人物|キャラクター|キャラ|配役|キャスト)/i;
const WORLD_RE = /(?:世界観|舞台|背景|設定資料|設定|地理|歴史|組織)/i;
const TERM_RE = /(?:用語|辞典|キーワード|語彙)/i;
const REFERENCE_RE = /(?:資料|参考|出典|リサーチ)/i;
const NOTE_RE = /(?:プロット|あらすじ|構成|メモ|アイデア|覚え書き|テーマ|概要|方針)/i;

export function classifyHeadingKind(
  heading: string,
  level: number,
  granularity: HierarchyGranularity,
  hasChildHeadings = false,
): PlannedNodeKind {
  const clean = heading.trim();
  if (CHARACTER_RE.test(clean)) return "character";
  if (WORLD_RE.test(clean)) return "world";
  if (TERM_RE.test(clean)) return "term";
  if (REFERENCE_RE.test(clean)) return "reference";
  if (NOTE_RE.test(clean)) return "note";
  if (PART_RE.test(clean)) {
    return granularity === "flat" ? "scene" : "part";
  }
  if (CHAPTER_RE.test(clean)) {
    return granularity === "flat" ? "scene" : "chapter";
  }
  if (level === 1 && granularity === "detailed" && hasChildHeadings) {
    return "chapter";
  }
  return "scene";
}

type RawSection = {
  level: number;
  title: string;
  body: string;
};

function parseSections(sourceTitle: string, sourceContent: string): RawSection[] {
  const lines = sourceContent.replace(/\r\n/g, "\n").split("\n");
  const sections: RawSection[] = [];
  let current: RawSection | null = null;
  let preamble: string[] = [];

  const flush = () => {
    if (current) {
      current.body = current.body.trim();
      sections.push(current);
      current = null;
    }
  };

  for (const line of lines) {
    const mdMatch = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    const jpMatch = !mdMatch ? /^【([^】]{1,80})】\s*(.*)$/.exec(line) : null;
    if (mdMatch) {
      if (!current && preamble.join("\n").trim()) {
        sections.push({
          level: 1,
          title: sourceTitle || "導入",
          body: preamble.join("\n").trim(),
        });
        preamble = [];
      }
      flush();
      current = {
        level: mdMatch[1].length,
        title: mdMatch[2].trim(),
        body: "",
      };
    } else if (jpMatch) {
      if (!current && preamble.join("\n").trim()) {
        sections.push({
          level: 1,
          title: sourceTitle || "導入",
          body: preamble.join("\n").trim(),
        });
        preamble = [];
      }
      flush();
      current = {
        level: 1,
        title: jpMatch[1].trim(),
        body: jpMatch[2] ? jpMatch[2] + "\n" : "",
      };
    } else if (current) {
      current.body += (current.body ? "\n" : "") + line;
    } else {
      preamble.push(line);
    }
  }
  flush();

  if (sections.length === 0 && preamble.join("\n").trim()) {
    return [{ level: 1, title: sourceTitle || "本文", body: preamble.join("\n").trim() }];
  }
  return sections;
}

function splitHeadinglessText(sourceTitle: string, text: string): RawSection[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // Split by explicit scene break lines if present
  const sceneBreakSplit = normalized
    .split(/\n[ \t]*(?:\*{3,}|-{3,}|＝{3,}|={3,}|◇+|＊{3,})[ \t]*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  if (sceneBreakSplit.length > 1) {
    return sceneBreakSplit.map((chunk, idx) => ({
      level: 2,
      title: `場面 ${idx + 1}`,
      body: chunk,
    }));
  }

  // Group paragraphs into ~1600-char chunks if long
  if (normalized.length <= 1800) {
    return [{ level: 2, title: sourceTitle || "場面 1", body: normalized }];
  }

  const paragraphs = normalized.split(/\n{2,}/).filter((p) => p.trim());
  const chunks: string[] = [];
  let buf = "";
  for (const p of paragraphs) {
    if (buf && buf.length + p.length + 2 > 1600) {
      chunks.push(buf.trim());
      buf = p;
    } else {
      buf = buf ? `${buf}\n\n${p}` : p;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());

  return chunks.map((chunk, idx) => ({
    level: 2,
    title: `場面 ${idx + 1}`,
    body: chunk,
  }));
}

export function analyzeDocumentHeuristic(
  sourceTitle: string,
  sourceContent: string,
  options: { granularity?: HierarchyGranularity; instruction?: string } = {},
): HierarchyPlan {
  const granularity: HierarchyGranularity = options.granularity || "flat";
  const trimmed = sourceContent.trim();
  if (!trimmed) {
    return {
      source: "heuristic",
      summary: "入力テキストが空のため作成項目はありません。",
      nodes: [],
      warnings: ["元の文書が空です。"],
    };
  }

  const rawSections = parseSections(sourceTitle, trimmed);
  const hasExplicitHeadings =
    rawSections.length > 1 ||
    /^(?:#{1,4}\s+|【[^】]+】)/m.test(trimmed);

  const sections = hasExplicitHeadings
    ? rawSections
    : splitHeadinglessText(sourceTitle, trimmed);

  const planned: PlannedNode[] = [];
  let activePartId = "";
  let activeChapterId = "";
  let activeSettingContainerKind: PlannedNodeKind | null = null;
  let activeSettingContainerLevel = 0;

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const nextSec = sections[i + 1];
    const hasChild = !!nextSec && nextSec.level > sec.level;

    let kind: PlannedNodeKind;
    if (
      activeSettingContainerKind &&
      sec.level > activeSettingContainerLevel
    ) {
      // Sub-heading under 登場人物 / 世界観 / 用語 / 資料 inherits that setting kind
      kind = activeSettingContainerKind;
    } else {
      activeSettingContainerKind = null;
      activeSettingContainerLevel = 0;
      kind = classifyHeadingKind(sec.title, sec.level, granularity, hasChild);
      if (
        hasChild &&
        !sec.body &&
        (kind === "character" ||
          kind === "world" ||
          kind === "term" ||
          kind === "reference")
      ) {
        // Container heading whose subheadings become individual character/world/term/reference docs
        activeSettingContainerKind = kind;
        activeSettingContainerLevel = sec.level;
        continue;
      }
    }

    const tempId = `n${planned.length + 1}`;
    let parentTempId = "";

    if (granularity !== "flat") {
      if (kind === "part") {
        activePartId = tempId;
        activeChapterId = "";
        parentTempId = "";
      } else if (kind === "chapter") {
        parentTempId = granularity === "detailed" ? activePartId : "";
        activeChapterId = tempId;
      } else if (kind === "scene") {
        parentTempId = activeChapterId || (granularity === "detailed" ? activePartId : "");
      } else {
        parentTempId = "";
      }
    }

    planned.push({
      tempId,
      parentTempId,
      kind,
      title: sec.title.slice(0, 120) || `項目 ${planned.length + 1}`,
      content: sec.body,
    });
  }

  return validateHierarchyPlan(
    {
      summary: `${planned.length}件の文書に自動整理しました（${GRANULARITY_LABELS[granularity].label}）。`,
      nodes: planned,
      warnings: [],
    },
    "heuristic",
  );
}

export function buildHierarchyPrompt(
  sourceTitle: string,
  sourceContent: string,
  options: { granularity: HierarchyGranularity; instruction?: string },
): { system: string; user: string } {
  const gMeta = GRANULARITY_LABELS[options.granularity];
  const system = [
    "あなたは日本語小説執筆ソフトの編集アシスタントです。",
    "ユーザーが1つのメモ・プロット・原稿にまとめて書いたテキストを、執筆しやすい文書構造（階層・種別）に整理するJSON計画だけを返してください。",
    "",
    "出力ルール（厳守）:",
    "1. Markdownのコードブロックや説明文は一切含めず、有効な JSON オブジェクトのみを出力する。",
    '2. JSON形式: { "summary": "要約(50字以内)", "nodes": [ { "tempId": "n1", "parentTempId": "", "kind": "scene", "title": "タイトル", "content": "本文または設定文", "memo": "任意メモ" } ] }',
    '3. kind は "part" | "chapter" | "scene" | "character" | "world" | "note" | "reference" | "term" のいずれかのみを使用する。',
    '4. parentTempId には親となる "part" または "chapter" の tempId のみを指定する。ルート直下に置く場合は "" にする。',
    `5. 粒度の指定: 「${gMeta.label}」 — ${gMeta.description}`,
    options.granularity === "flat"
      ? '   ※特に「ゆるめ・フラット」なので、part や chapter は原則作らず、すべての項目を parentTempId: "" のフラットな構成にしてください。'
      : "",
    "6. 元の文章・設定・セリフの情報は省略・改変せず、そのまま該当ノードの content に引き継ぐこと。",
    "7. 最大 40 ノード以内に収めること。",
  ]
    .filter(Boolean)
    .join("\n");

  const user = [
    `元の文書タイトル: ${sourceTitle}`,
    options.instruction?.trim()
      ? `著者の追加指示: ${options.instruction.trim()}`
      : "",
    "--- 元のテキスト ---",
    sourceContent.slice(0, 80_000),
  ]
    .filter(Boolean)
    .join("\n\n");

  return { system, user };
}

function sortPlannedNodesTopologically(nodes: PlannedNode[]): PlannedNode[] {
  const byId = new Map(nodes.map((n) => [n.tempId, n]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: PlannedNode[] = [];

  const visit = (node: PlannedNode) => {
    if (visited.has(node.tempId)) return;
    if (visiting.has(node.tempId)) {
      // Break cycle defensively
      node.parentTempId = "";
      return;
    }
    visiting.add(node.tempId);
    if (node.parentTempId && byId.has(node.parentTempId)) {
      visit(byId.get(node.parentTempId)!);
    } else {
      node.parentTempId = "";
    }
    visiting.delete(node.tempId);
    if (!visited.has(node.tempId)) {
      visited.add(node.tempId);
      ordered.push(node);
    }
  };

  for (const node of nodes) {
    visit(node);
  }
  return ordered;
}

export function validateHierarchyPlan(
  raw: unknown,
  source: "ai" | "heuristic",
): HierarchyPlan {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("SCHEMA: 階層案の形式が不正です");
  }
  const obj = raw as Record<string, unknown>;
  const rawNodes = Array.isArray(obj.nodes) ? obj.nodes : null;
  if (!rawNodes) {
    throw new Error("SCHEMA: nodes 配列が見つかりません");
  }

  const warnings: string[] = Array.isArray(obj.warnings)
    ? obj.warnings.filter((w): w is string => typeof w === "string").slice(0, 10)
    : [];

  const sanitized: PlannedNode[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < Math.min(80, rawNodes.length); i++) {
    const item = rawNodes[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const kind = VALID_KINDS.has(row.kind as PlannedNodeKind)
      ? (row.kind as PlannedNodeKind)
      : "scene";
    const title =
      typeof row.title === "string" && row.title.trim()
        ? row.title.trim().slice(0, 200)
        : `無題 ${i + 1}`;
    let tempId =
      typeof row.tempId === "string" && row.tempId.trim()
        ? row.tempId.trim().slice(0, 64)
        : `n${i + 1}`;
    if (usedIds.has(tempId)) {
      tempId = `n${i + 1}-${usedIds.size + 1}`;
    }
    usedIds.add(tempId);

    const parentTempId =
      typeof row.parentTempId === "string" ? row.parentTempId.trim().slice(0, 64) : "";
    const content = typeof row.content === "string" ? row.content.slice(0, 500_000) : "";
    const memo =
      typeof row.memo === "string" && row.memo.trim()
        ? row.memo.trim().slice(0, 500)
        : undefined;

    sanitized.push({
      tempId,
      parentTempId,
      kind,
      title,
      content,
      ...(memo ? { memo } : {}),
    });
  }

  // Only allow parentTempId referencing an existing container ("part" or "chapter")
  const byId = new Map(sanitized.map((n) => [n.tempId, n]));
  for (const node of sanitized) {
    if (!node.parentTempId || node.parentTempId === node.tempId) {
      node.parentTempId = "";
      continue;
    }
    const parent = byId.get(node.parentTempId);
    if (!parent || !CONTAINER_KINDS.has(parent.kind)) {
      node.parentTempId = "";
    }
  }

  const ordered = sortPlannedNodesTopologically(sanitized);
  const summary =
    typeof obj.summary === "string" && obj.summary.trim()
      ? obj.summary.trim().slice(0, 300)
      : `${ordered.length}件の文書に整理しました。`;

  return {
    source,
    summary,
    nodes: ordered,
    warnings,
  };
}

export function parseAiHierarchyResponse(rawText: string): HierarchyPlan {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("SCHEMA: AIからの応答が空でした");
  }
  let cleaned = rawText.trim();
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("SCHEMA: AI応答をJSONとして解析できませんでした");
  }
  const plan = validateHierarchyPlan(parsed, "ai");
  if (!plan.nodes.length) {
    throw new Error("SCHEMA: AI応答に作成可能な文書ノードが含まれていませんでした");
  }
  return plan;
}
