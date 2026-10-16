import React from "react";
import { toolbarLabels, type FeatureSettings } from "./workbench-settings";

export function WritingToolbar(p: {
  items: string[];
  features: FeatureSettings;
  disabled: boolean;
  action(id: string): void;
}) {
  return (
    <div className="writing-tools" role="toolbar" aria-label="執筆補助">
      {p.items
        .filter((id) => {
          if (["snippet", "selectionSnippet"].includes(id))
            return p.features.snippets;
          if (id === "annotation") return p.features.writing;
          if (id === "consult") return p.features.ai;
          return !!toolbarLabels[id];
        })
        .map((id) => (
          <button key={id} disabled={p.disabled} onClick={() => p.action(id)}>
            {toolbarLabels[id]}
          </button>
        ))}
    </div>
  );
}
