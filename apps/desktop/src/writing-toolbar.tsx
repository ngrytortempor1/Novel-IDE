import React from "react";
import { toolbarLabels, commandEnabled, type FeatureSettings } from "./workbench-settings";

export function WritingToolbar(p: {
  items: string[];
  features: FeatureSettings;
  disabled: boolean;
  action(id: string): void;
}) {
  return (
    <div className="writing-tools" role="toolbar" aria-label="執筆補助">
      {p.items
        .filter((id) => !!toolbarLabels[id] && commandEnabled(id, p.features))
        .map((id) => (
          <button key={id} disabled={p.disabled} onClick={() => p.action(id)}>
            {toolbarLabels[id]}
          </button>
        ))}
    </div>
  );
}
