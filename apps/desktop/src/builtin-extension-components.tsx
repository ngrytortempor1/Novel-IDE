import React, {
  Component,
  Suspense,
  lazy,
  type ComponentType,
  type ReactNode,
} from "react";
import { builtinExtensions, type Feature } from "./builtin-extensions";

class ExtensionBoundary extends Component<
  { name: string; hidden: boolean; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return this.props.hidden ? null : (
        <p role="alert">
          {this.props.name}
          を表示できませんでした。原稿を保存し、アプリを再起動してください。
        </p>
      );
    return this.props.children;
  }
}

/** Declare once, outside App: toggling host settings must not remount an extension. */
function extensionView<P extends object>(
  owner: Feature,
  load: () => Promise<ComponentType<P>>,
) {
  const View = lazy(async () => ({ default: await load() }));
  return function ExtensionView(props: P) {
    const hidden = "hidden" in props && !!props.hidden;
    const name = builtinExtensions[owner].name;
    return (
      <ExtensionBoundary name={name} hidden={hidden}>
        <Suspense
          fallback={hidden ? null : <p role="status">{name}を読み込み中…</p>}
        >
          <View {...props} />
        </Suspense>
      </ExtensionBoundary>
    );
  };
}

export const ResearchPanel = extensionView("research", () =>
  import("./research-panel").then((m) => m.ResearchPanel),
);
export const ResearchBrowserPanel = extensionView("research", () =>
  import("./research-browser-panel").then((m) => m.ResearchBrowserPanel),
);
export const QuickReference = extensionView("research", () =>
  import("./quick-reference").then((m) => m.QuickReference),
);
export const WritingPanel = extensionView("writing", () =>
  import("./writing-panel").then((m) => m.WritingPanel),
);
export const TodayDeskPanel = extensionView("writing", () =>
  import("./today-desk-panel").then((m) => m.TodayDeskPanel),
);
export const RevisionWorkspace = extensionView("writing", () =>
  import("./revision-workspace").then((m) => m.RevisionWorkspace),
);
export const CompactProgress = extensionView("writing", () =>
  import("./compact-progress").then((m) => m.CompactProgress),
);
export const ContinuousManuscript = extensionView("continuous", () =>
  import("./continuous-manuscript").then((m) => m.ContinuousManuscript),
);
export const SceneOutlinePanel = extensionView("planning", () =>
  import("./scene-outline-panel").then((m) => m.SceneOutlinePanel),
);
export const SnippetPanel = extensionView("snippets", () =>
  import("./snippet-panel").then((m) => m.SnippetPanel),
);
export const ReadingPreview = extensionView("preview", () =>
  import("./reading-preview").then((m) => m.ReadingPreview),
);
export const ExportReading = extensionView("preview", () =>
  import("./export-reading").then((m) => m.ExportReading),
);
export const GeneratedExportInfo = extensionView("export", () =>
  import("./export-reading").then((m) => m.GeneratedExportInfo),
);
export const JapanesePanel = extensionView("export", () =>
  import("./japanese-panel").then((m) => m.JapanesePanel),
);
export const ChatGPTPanel = extensionView("ai", () =>
  import("./chatgpt-panel").then((m) => m.ChatGPTPanel),
);
// StoryTools is shared by the writing and planning extensions; the host checks the mode owner.
export const StoryTools = extensionView("writing", () =>
  import("./story-tools").then((m) => m.StoryTools),
);
export const SavedViews = extensionView("writing", () =>
  import("./story-tools").then((m) => m.SavedViews),
);
export const AIContext = extensionView("ai", () =>
  import("./story-tools").then((m) => m.AIContext),
);
