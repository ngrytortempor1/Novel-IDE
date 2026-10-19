import React, { lazy, Suspense } from "react";
import type { DiffEditorProps } from "@monaco-editor/react";
import type { MarkdownEditorProps } from "./editor-runtime";
export type { EditorEngine } from "./editor-runtime";

type Runtime = typeof import("./editor-runtime");
type Disposable = { dispose(): void };
let runtime: Runtime | undefined;
let loading: Promise<Runtime> | undefined;
const pending = new Set<(module: Runtime) => void>();

function loadRuntime() {
  return (loading ??= import("./editor-runtime").then((module) => {
    runtime = module;
    const registrations = [...pending];
    pending.clear();
    for (const register of registrations) register(module);
    return module;
  }));
}

// Completion providers must not load the entire editor on the welcome screen
// or when only the planning board is in use. Disposed queues release captured
// project data before the runtime is needed.
function register(factory: (module: Runtime) => Disposable): Disposable {
  let disposable: Disposable | undefined;
  const initialize = (module: Runtime) => {
    disposable = factory(module);
  };
  if (runtime) initialize(runtime);
  else pending.add(initialize);
  return {
    dispose() {
      pending.delete(initialize);
      disposable?.dispose();
    },
  };
}

export function registerSnippets(
  ...args: Parameters<Runtime["registerSnippets"]>
) {
  return register((module) => module.registerSnippets(...args));
}
export function registerDocumentLinks(
  ...args: Parameters<Runtime["registerDocumentLinks"]>
) {
  return register((module) => module.registerDocumentLinks(...args));
}
export function documentResourceStats(
  ...args: Parameters<Runtime["documentResourceStats"]>
) {
  return (
    runtime?.documentResourceStats(...args) ?? {
      documentModels: 0,
      modelTextCharacters: 0,
      closedModels: 0,
      closedViewStates: 0,
    }
  );
}
export function releaseClosedDocumentModels(
  ...args: Parameters<Runtime["releaseClosedDocumentModels"]>
) {
  return runtime?.releaseClosedDocumentModels(...args) ?? 0;
}
export function captureDocumentAnnotations(
  ...args: Parameters<Runtime["captureDocumentAnnotations"]>
) {
  return runtime?.captureDocumentAnnotations(...args);
}
export function adoptDocumentAnnotationBaseline(
  ...args: Parameters<Runtime["adoptDocumentAnnotationBaseline"]>
) {
  runtime?.adoptDocumentAnnotationBaseline(...args);
}

const MarkdownRuntime = lazy(() =>
  loadRuntime().then((module) => ({ default: module.MarkdownEditor })),
);
const DiffRuntime = lazy(() =>
  loadRuntime().then((module) => ({ default: module.DiffEditor })),
);
const fallback = (
  <div className="editor-loading" role="status">
    エディタを読み込み中…
  </div>
);
export function MarkdownEditor(props: MarkdownEditorProps) {
  return (
    <Suspense fallback={fallback}>
      <MarkdownRuntime {...props} />
    </Suspense>
  );
}
export function DiffEditor(props: DiffEditorProps) {
  return (
    <Suspense fallback={fallback}>
      <DiffRuntime {...props} />
    </Suspense>
  );
}
