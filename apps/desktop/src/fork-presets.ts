export type ForkPresetId = "full-if" | "from-here" | "world-spinoff" | "custom";
export type ForkWorldMode = "original" | "if" | "au";

export type ForkNodeItem = {
  id: string;
  title: string;
  kind: string;
  parent?: string;
};

export type ForkPreset = {
  id: ForkPresetId;
  title: string;
  summary: string;
  badge?: string;
  defaultMode: ForkWorldMode;
};

export const FORK_PRESETS: ForkPreset[] = [
  {
    id: "full-if",
    title: "まるごとIF分岐",
    summary: "本編と人物・世界観をすべて引き継いで別ルートを書く",
    badge: "おすすめ",
    defaultMode: "if",
  },
  {
    id: "from-here",
    title: "いまの場面から別展開",
    summary: "選んだ場面までと必要な設定・登場人物を引き継いで分岐する",
    defaultMode: "if",
  },
  {
    id: "world-spinoff",
    title: "設定・人物だけ引き継ぐ",
    summary: "本文は持たず、世界観・人物・用語だけで別短編・番外編を作る",
    defaultMode: "original",
  },
  {
    id: "custom",
    title: "細かく選ぶ（上級）",
    summary: "引き継ぐ場面や設定を個別にチェックして選ぶ",
    defaultMode: "if",
  },
];

const isContainer = (kind: string) => kind === "part" || kind === "chapter";
const isScene = (kind: string) => kind === "scene";

function collectSubtree(rootId: string, nodes: ForkNodeItem[]): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (node.parent && result.has(node.parent) && !result.has(node.id)) {
        result.add(node.id);
        changed = true;
      }
    }
  }
  return result;
}

export function resolvePresetNodes(
  preset: ForkPresetId,
  nodes: ForkNodeItem[],
  anchorNodeId?: string,
): string[] {
  const leafNodes = nodes.filter((n) => !isContainer(n.kind));
  if (preset === "full-if") {
    return leafNodes.map((n) => n.id);
  }
  if (preset === "world-spinoff") {
    return leafNodes.filter((n) => !isScene(n.kind)).map((n) => n.id);
  }
  if (preset === "custom") {
    return [];
  }

  // "from-here": retain all reference/setting documents + scenes up through anchorNodeId
  const refs = leafNodes.filter((n) => !isScene(n.kind)).map((n) => n.id);
  const scenes = nodes.filter((n) => isScene(n.kind));
  if (scenes.length === 0) return refs;

  let cutoffIndex = scenes.length - 1;
  if (anchorNodeId) {
    const exactIndex = scenes.findIndex((s) => s.id === anchorNodeId);
    if (exactIndex >= 0) {
      cutoffIndex = exactIndex;
    } else {
      const anchorNode = nodes.find((n) => n.id === anchorNodeId);
      if (anchorNode && isContainer(anchorNode.kind)) {
        const subtree = collectSubtree(anchorNodeId, nodes);
        let lastInContainer = -1;
        for (let i = 0; i < scenes.length; i++) {
          if (subtree.has(scenes[i].id)) lastInContainer = i;
        }
        if (lastInContainer >= 0) cutoffIndex = lastInContainer;
      }
    }
  }

  const chosenScenes = scenes.slice(0, cutoffIndex + 1).map((s) => s.id);
  return [...chosenScenes, ...refs];
}

export function suggestForkName(
  projectName: string,
  preset: ForkPresetId,
  anchorTitle?: string,
): string {
  const base =
    (projectName || "無題の作品")
      .trim()
      .replace(/（(?:IF|別案|スピンオフ|[^）]*から分岐)）$/, "")
      .trim() || "無題の作品";
  if (preset === "full-if") return `${base}（IF）`;
  if (preset === "from-here") {
    const cleanAnchor = (anchorTitle || "").trim().slice(0, 24);
    return cleanAnchor ? `${base}（${cleanAnchor}から分岐）` : `${base}（IF）`;
  }
  if (preset === "world-spinoff") return `${base}（スピンオフ）`;
  return `${base}（別案）`;
}

export type DiffLine = {
  type: "same" | "added" | "removed";
  text: string;
  beforeLine?: number;
  afterLine?: number;
};

export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = (beforeText || "").split(/\r?\n/);
  const b = (afterText || "").split(/\r?\n/);

  // Guard against O(N*M) blowup on massive manuscripts
  if (a.length * b.length > 2_500_000) {
    const out: DiffLine[] = [];
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < a.length && i < b.length && a[i] === b[i]) {
        out.push({ type: "same", text: a[i], beforeLine: i + 1, afterLine: i + 1 });
      } else {
        if (i < a.length) out.push({ type: "removed", text: a[i], beforeLine: i + 1 });
        if (i < b.length) out.push({ type: "added", text: b[i], afterLine: i + 1 });
      }
    }
    return out;
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({ type: "same", text: a[i], beforeLine: i + 1, afterLine: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: "removed", text: a[i], beforeLine: i + 1 });
      i++;
    } else {
      result.push({ type: "added", text: b[j], afterLine: j + 1 });
      j++;
    }
  }
  while (i < m) {
    result.push({ type: "removed", text: a[i], beforeLine: i + 1 });
    i++;
  }
  while (j < n) {
    result.push({ type: "added", text: b[j], afterLine: j + 1 });
    j++;
  }
  return result;
}
