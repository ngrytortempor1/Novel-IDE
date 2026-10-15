import { visibleTreeRows } from "./collection-index";

export type PlanningNode = {
  id: string;
  title: string;
  kind: string;
  parent: string;
  order: number;
};
// The manuscript tree is the single source of reading order for board and AI.
export function orderedScenes(nodes: PlanningNode[]): PlanningNode[] {
  return visibleTreeRows(nodes)
    .filter(({ node }) => node.kind === "scene")
    .map(({ node }) => node);
}
