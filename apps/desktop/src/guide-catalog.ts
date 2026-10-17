import { workspaceGuides } from "./guide-section-01";
import { editingGuides } from "./guide-section-02";
import { navigationGuides } from "./guide-section-03";
import { displayGuides } from "./guide-section-04";
import { snippetGuides } from "./guide-section-05";
import { planningGuides } from "./guide-section-06";
import { collectionGuides } from "./guide-section-07";
import { relationshipGuides } from "./guide-section-08";
import { researchGuides } from "./guide-section-09";
import { libraryGuides } from "./guide-section-10";
import { worldGuides } from "./guide-section-11";
import { investigationGuides } from "./guide-section-12";
import { impactGuides } from "./guide-section-13";
import { knowledgeGuides } from "./guide-section-14";
import { revisionGuides } from "./guide-section-15";
import { milestoneGuides } from "./guide-section-16";
import { memoryGuides } from "./guide-section-17";
import { progressGuides } from "./guide-section-18";
import { connectionGuides } from "./guide-section-19";
import { aiWritingGuides } from "./guide-section-20";
import { taskGuides } from "./guide-section-21";
import { originGuides } from "./guide-section-22";
import { readingGuides } from "./guide-section-23";
import { importGuides } from "./guide-section-24";
import { exportGuides } from "./guide-section-25";
import { recoveryGuides } from "./guide-section-26";
import { extensionGuides } from "./guide-section-27";
import { maintenanceGuides } from "./guide-section-28";
import { updateGuides } from "./guide-section-29";
import type { GuideSection, IndexedGuide } from "./guide-types";

export const guideSections: GuideSection[] = [
  workspaceGuides,
  editingGuides,
  navigationGuides,
  displayGuides,
  snippetGuides,
  planningGuides,
  collectionGuides,
  relationshipGuides,
  researchGuides,
  libraryGuides,
  worldGuides,
  investigationGuides,
  impactGuides,
  knowledgeGuides,
  revisionGuides,
  milestoneGuides,
  memoryGuides,
  progressGuides,
  connectionGuides,
  aiWritingGuides,
  taskGuides,
  originGuides,
  readingGuides,
  importGuides,
  exportGuides,
  recoveryGuides,
  extensionGuides,
  maintenanceGuides,
  updateGuides,
];
export const allGuides: IndexedGuide[] = guideSections.flatMap((section) =>
  section.guides.map((guide, index) => ({
    ...guide,
    keywords: [...section.keywords, ...(guide.keywords || [])],
    id: `${section.id}-${String(index + 1).padStart(2, "0")}`,
    sectionId: section.id,
    sectionTitle: section.title,
    entry: guide.entry || section.entry,
  })),
);
const normalize = (value: string) =>
  value.normalize("NFKC").toLocaleLowerCase("ja").trim();

// Static guide prose is loaded with this module. Normalize it once instead of
// rebuilding all 319 articles on every keystroke in the help search field.
const searchIndex = allGuides.map((guide) => ({
  guide,
  content: normalize(
    [
      guide.title,
      guide.sectionTitle,
      guide.when,
      guide.entry,
      guide.before,
      ...guide.steps,
      guide.result,
      guide.changes,
      guide.trouble,
      ...(guide.keywords || []),
    ].join(" "),
  ),
}));

export function searchGuides(query: string, section = ""): IndexedGuide[] {
  const words = normalize(query).split(/\s+/u).filter(Boolean);
  return searchIndex
    .filter(({ guide, content }) => {
      if (section && guide.sectionId !== section) return false;
      return words.every((word) => content.includes(word));
    })
    .map(({ guide }) => guide);
}
