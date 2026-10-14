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
