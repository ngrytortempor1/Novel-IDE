export type PlanningNode = {
  id: string;
  title: string;
  kind: string;
  parent: string;
  order: number;
};
// The manuscript tree is the single source of reading order for board and AI.
export function orderedScenes(nodes: PlanningNode[]): PlanningNode[] {
  const children = new Map<string, PlanningNode[]>();
  for (const node of nodes) {
    const list = children.get(node.parent) || [];
    list.push(node);
    children.set(node.parent, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order);
  const seen = new Set<string>(),
    scenes: PlanningNode[] = [];
  function visit(parent: string) {
    for (const node of children.get(parent) || []) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      if (node.kind === "scene") scenes.push(node);
      visit(node.id);
    }
  }
  visit("");
  return scenes;
}
