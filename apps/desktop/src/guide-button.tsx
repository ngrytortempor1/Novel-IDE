import React from "react";
import { CircleHelp } from "lucide-react";
import { requestGuide, type GuideRequest } from "./guide-types";

export function GuideButton(p: GuideRequest & { label?: string }) {
  return (
    <button
      type="button"
      className="feature-guide-button"
      title={p.label || "この機能の使い方"}
      onClick={() => requestGuide({ section: p.section, guide: p.guide })}
    >
      <CircleHelp size={14} aria-hidden="true" />
      {p.label || "この機能の使い方"}
    </button>
  );
}
