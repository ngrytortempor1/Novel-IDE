import React, { useMemo } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  Globe,
  Users,
} from "lucide-react";
import { childrenByParent, walkTree } from "./collection-index";
import type { WorkbenchNode } from "./workbench-types";

export const ExplorerTree = React.memo(function ExplorerTree(p: {
  nodes: WorkbenchNode[];
  active: string;
  expanded: Record<string, boolean>;
  toggle(id: string): void;
  open(id: string, reference: boolean): void;
  edit(node: WorkbenchNode): void;
  reorder(node: WorkbenchNode, delta: number): void;
  drop(source: string, target: WorkbenchNode): void;
}) {
  const children = useMemo(() => childrenByParent(p.nodes), [p.nodes]);
  const rows = useMemo(
    () => walkTree(children, p.expanded),
    [children, p.expanded],
  );
  return (
    <>
      {rows.map(({ node: n, depth, hasChildren }) => (
        <div
          key={n.id}
          className={`tree-row ${p.active === n.id ? "selected" : ""}`}
          style={{ paddingLeft: 12 + depth * 17 }}
          draggable
          onDragStart={(e) => e.dataTransfer.setData("novel-node", n.id)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => p.drop(e.dataTransfer.getData("novel-node"), n)}
        >
          <button className="disclosure" onClick={() => p.toggle(n.id)}>
            {hasChildren ? (
              (p.expanded[n.id] ?? true) ? (
                <ChevronDown size={12} />
              ) : (
                <ChevronRight size={12} />
              )
            ) : (
              <span />
            )}
          </button>
          {n.kind === "character" ? (
            <Users size={14} />
          ) : n.kind === "world" ? (
            <Globe size={14} />
          ) : ["part", "chapter"].includes(n.kind) ? (
            <BookOpen size={14} />
          ) : (
            <FileText size={14} />
          )}
          <button
            className="tree-title"
            title={`${n.status} · ${n.memo}`}
            onClick={(e) => p.open(n.id, e.shiftKey)}
            onDoubleClick={() => p.edit(n)}
          >
            {n.title}
          </button>
          <span className={`status-dot ${n.status}`} />
          <div className="tree-tools">
            <button title="上へ" onClick={() => p.reorder(n, -1)}>
              <ArrowUp size={11} />
            </button>
            <button title="下へ" onClick={() => p.reorder(n, 1)}>
              <ArrowDown size={11} />
            </button>
            <button title="詳細" onClick={() => p.edit(n)}>
              ⋯
            </button>
          </div>
        </div>
      ))}
    </>
  );
});
