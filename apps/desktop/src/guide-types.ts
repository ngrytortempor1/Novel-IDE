export type FeatureGuide = {
  /** Checklist text, excluding the final Japanese full stop. */
  title: string;
  when: string;
  before: string;
  steps: string[];
  result: string;
  changes: string;
  trouble: string;
  entry?: string;
  keywords?: string[];
};

export type GuideSection = {
  id: string;
  title: string;
  purpose: string;
  entry: string;
  keywords: string[];
  guides: FeatureGuide[];
};

export type IndexedGuide = FeatureGuide & {
  id: string;
  sectionId: string;
  sectionTitle: string;
  entry: string;
};

export type GuideRequest = { section?: string; guide?: string; query?: string };

export const GUIDE_EVENT = "novel:feature-guide";

/** This opens reading material only; it never executes the feature. */
export function requestGuide(request: GuideRequest = {}) {
  window.dispatchEvent(new CustomEvent(GUIDE_EVENT, { detail: request }));
}
