// Build lookup tables without changing first-match or stable input order.
export function firstBy<T, K>(
  items: readonly T[],
  key: (item: T) => K,
): Map<K, T> {
  const index = new Map<K, T>();
  for (const item of items) {
    const value = key(item);
    if (!index.has(value)) index.set(value, item);
  }
  return index;
}

export function childrenByParent<T extends { parent: string; order: number }>(
  nodes: readonly T[],
): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const node of nodes) {
    const children = index.get(node.parent) || [];
    children.push(node);
    index.set(node.parent, children);
  }
  for (const children of index.values())
    children.sort((a, b) => a.order - b.order);
  return index;
}

/** Precompute the first matching sibling position; keep stable ties and inputs. */
export function siblingPositions<
  T extends { id: string; parent: string; order: number },
>(nodes: readonly T[]) {
  const positions = new Map<string, { index: number; count: number }>();
  for (const siblings of childrenByParent(nodes).values())
    siblings.forEach((node, index) => {
      if (!positions.has(node.id))
        positions.set(node.id, { index, count: siblings.length });
    });
  return positions;
}

/** Preorder without JS recursion, including collapsed rows but not their children. */
export function visibleTreeRows<
  T extends { id: string; parent: string; order: number },
>(nodes: readonly T[], expanded: Readonly<Record<string, boolean>> = {}) {
  return walkTree(childrenByParent(nodes), expanded);
}

export function walkTree<T extends { id: string }>(
  children: ReadonlyMap<string, readonly T[]>,
  expanded: Readonly<Record<string, boolean>> = {},
) {
  const rows: { node: T; depth: number; hasChildren: boolean }[] = [];
  const stack = (children.get("") || [])
    .map((node) => ({ node, depth: 0 }))
    .reverse();
  const seen = new Set<string>();
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    const descendants = children.get(node.id) || [];
    rows.push({ node, depth, hasChildren: descendants.length > 0 });
    if (expanded[node.id] === false) continue;
    for (let i = descendants.length - 1; i >= 0; i--)
      stack.push({ node: descendants[i], depth: depth + 1 });
  }
  return rows;
}
