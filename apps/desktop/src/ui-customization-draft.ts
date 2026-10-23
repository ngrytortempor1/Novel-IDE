import type { UIPreferences } from "./workbench-settings";

/** Session drafts belong to the workspace screen, not to a mounted panel. */
export type UICompositionDraft = {
  selected: string[];
  query: string;
  category: string;
  open: boolean;
  undo?: { before: UIPreferences; applied: UIPreferences };
};
export type UIAdvancedDraft = {
  selected: string;
  palette?: "dark" | "light";
  css?: string;
  json: string;
  open: boolean;
  codeOpen: boolean;
};
export type UICustomizationDraft = {
  composition: UICompositionDraft;
  advanced: UIAdvancedDraft;
};
export function createUICustomizationDraft(): UICustomizationDraft {
  return {
    composition: { selected: [], query: "", category: "", open: false },
    advanced: { selected: "", json: "", open: false, codeOpen: false },
  };
}
