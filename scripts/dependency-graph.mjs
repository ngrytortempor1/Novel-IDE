// FIFO graph traversal without deleting the front of an array.
export function productionDependencyIds(graph, workspaceMembers) {
  const visited = new Set(workspaceMembers);
  const queue = [...visited];
  for (let head = 0; head < queue.length; head++) {
    for (const dependency of graph.get(queue[head])?.deps || []) {
      if (
        !dependency.dep_kinds.some((kind) => kind.kind !== "dev") ||
        visited.has(dependency.pkg)
      )
        continue;
      visited.add(dependency.pkg);
      queue.push(dependency.pkg);
    }
  }
  return visited;
}
