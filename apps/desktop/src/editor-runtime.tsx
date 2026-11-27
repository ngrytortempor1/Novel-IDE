import React, { useEffect, useLayoutEffect, useRef, useMemo } from "react";
import Editor, { loader, type DiffEditorProps } from "@monaco-editor/react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api.js";
import "monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import { countCodePoints } from "./text-metrics";
import { unclosedFenceOffset } from "./markdown-scans";
import { editorFonts } from "./workbench-settings";
import type { CustomColors } from "./ui-customization";
import { focusSpan, type EditorLocation } from "./writing-experience";
import { needsWrappedImeFallback } from "./ime-layout";
import type { AnnotationCapture } from "./annotation-controller";
(self as any).MonacoEnvironment = { getWorker: () => new editorWorker() };
loader.config({ monaco });
export interface EditorEngine {
  readonly path: string;
  readonly projectId: string;
  focus(): void;
  location(): EditorLocation | null;
  restoreLocation(location: EditorLocation): void;
  referenceAtCursor(): { targetId?: string; query: string } | null;
  setReadOnly(value: boolean): void;
  jump(line: number): void;
  jumpToCodePoint(point: number): void;
  insertSnippet(body: string): void;
  insertText?(text: string): void;
  surroundSelection(before: string, after: string): void;
  replaceAllUndoable(text: string): void;
  selection(): { text: string; start: number; end: number } | null;
  cursorPoint(): number | null;
  highlightRange(start: number, end: number): void;
  clearHighlight(): void;
  setAnnotations(
    items: {
      id: string;
      start: number;
      end: number;
      exact: string;
      status: string;
    }[],
    revision: string,
  ): void;
  annotationRanges(): {
    id: string;
    start: number;
    end: number;
    exact: string;
    changed: boolean;
    deleted: boolean;
  }[];
  adoptAnnotationBaseline(
    items: { id: string; exact: string }[],
    revision: string,
  ): void;
}
const speechDecorations = new WeakMap<
  monaco.editor.IStandaloneCodeEditor,
  monaco.editor.IEditorDecorationsCollection
>();
const pointIndexes = new WeakMap<
  monaco.editor.ITextModel,
  { version: number; text: string; offsets: number[]; codepoints: number }
>();
const annotationDecorations = new WeakMap<
  monaco.editor.ITextModel,
  {
    decorations: string[];
    items: { id: string; exact: string }[];
    revision: string;
  }
>();
function codePointAt(model: monaco.editor.ITextModel, utf16: number) {
  codePointOffsets(model, [0]);
  const index = pointIndexes.get(model)!;
  let low = 0,
    high = index.offsets.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (index.offsets[middle] <= utf16) low = middle;
    else high = middle - 1;
  }
  let cp = low * 1024,
    offset = index.offsets[low];
  while (offset < utf16) {
    offset += index.text.codePointAt(offset)! > 65535 ? 2 : 1;
    cp++;
  }
  return cp;
}
function codePointOffsets(model: monaco.editor.ITextModel, points: number[]) {
  let index = pointIndexes.get(model);
  if (!index || index.version !== model.getVersionId()) {
    const text = model.getValue(),
      offsets = [0];
    let cp = 0,
      offset = 0;
    for (const c of text) {
      offset += c.length;
      cp++;
      if (cp % 1024 === 0) offsets.push(offset);
    }
    index = { version: model.getVersionId(), text, offsets, codepoints: cp };
    pointIndexes.set(model, index);
  }
  return points.map((point) => {
    if (point < 0 || point > index.codepoints)
      throw new Error("RANGE: 本文の範囲外です");
    let cp = Math.floor(point / 1024) * 1024,
      offset = index.offsets[Math.floor(point / 1024)];
    while (cp < point) {
      offset += index.text.codePointAt(offset)! > 65535 ? 2 : 1;
      cp++;
    }
    return offset;
  });
}
function adapter(ed: monaco.editor.IStandaloneCodeEditor): EditorEngine {
  return {
    get path() {
      return ed.getModel()?.uri.path || "";
    },
    get projectId() {
      return ed.getModel()?.uri.authority || "";
    },
    focus: () => ed.focus(),
    referenceAtCursor: () => {
      const model = ed.getModel(),
        position = ed.getPosition();
      if (!model || !position) return null;
      const line = model.getLineContent(position.lineNumber);
      for (const match of line.matchAll(/\[[^\]]*\]\(novel:([a-zA-Z0-9-]+)\)/g))
        if (
          position.column - 1 >= match.index &&
          position.column - 1 <= match.index + match[0].length
        )
          return { targetId: match[1], query: "" };
      const selected = ed.getSelection();
      return {
        query: selected ? model.getValueInRange(selected).slice(0, 200) : "",
      };
    },
    location: () => {
      const selection = ed.getSelection();
      return selection
        ? {
            line: selection.positionLineNumber,
            column: selection.positionColumn,
            anchorLine: selection.selectionStartLineNumber,
            anchorColumn: selection.selectionStartColumn,
            scrollTop: ed.getScrollTop(),
            scrollLeft: ed.getScrollLeft(),
          }
        : null;
    },
    restoreLocation: (location) => {
      const model = ed.getModel();
      if (!model) return;
      const a = model.validatePosition({
        lineNumber: location.anchorLine,
        column: location.anchorColumn,
      });
      const b = model.validatePosition({
        lineNumber: location.line,
        column: location.column,
      });
      ed.setSelection(
        new monaco.Selection(a.lineNumber, a.column, b.lineNumber, b.column),
      );
      ed.setScrollPosition({
        scrollTop: Math.max(0, location.scrollTop),
        scrollLeft: Math.max(0, location.scrollLeft),
      });
      ed.revealPosition(b);
    },
    highlightRange: (start, end) => {
      const model = ed.getModel();
      if (!model || start > end || start < 0) return;
      let collection = speechDecorations.get(ed);
      if (!collection) {
        collection = ed.createDecorationsCollection();
        speechDecorations.set(ed, collection);
        ed.onDidDispose(() => {
          collection?.clear();
          speechDecorations.delete(ed);
        });
      }
      const [a, b] = codePointOffsets(model, [start, end]);
      const first = model.getPositionAt(a),
        last = model.getPositionAt(b);
      const range = new monaco.Range(
        first.lineNumber,
        first.column,
        last.lineNumber,
        last.column,
      );
      collection.set([
        {
          range,
          options: {
            className: "speech-highlight",
            stickiness:
              monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        },
      ]);
      ed.revealRangeInCenterIfOutsideViewport(range);
    },
    clearHighlight: () => {
      speechDecorations.get(ed)?.clear();
      const model = ed.getModel();
      if (model) pointIndexes.delete(model);
    },
    setAnnotations: (items, revision) => {
      const model = ed.getModel();
      if (!model) return;
      let state = annotationDecorations.get(model);
      if (!state) {
        state = {
          decorations: [],
          items: [],
          revision,
        };
        annotationDecorations.set(model, state);
        model.onWillDispose(() => {
          annotationDecorations.delete(model);
          pointIndexes.delete(model);
        });
      }
      const valid = items.filter((a) => a.status !== "needs_review");
      const decorations: monaco.editor.IModelDeltaDecoration[] = [];
      const kept: { id: string; exact: string }[] = [];
      for (const a of valid) {
        try {
          const [x, y] = codePointOffsets(model, [a.start, a.end]);
          const first = model.getPositionAt(x),
            last = model.getPositionAt(y);
          const range = new monaco.Range(
            first.lineNumber,
            first.column,
            last.lineNumber,
            last.column,
          );
          if (model.getValueInRange(range) !== a.exact) continue;
          decorations.push({
            range,
            options: {
              inlineClassName:
                a.status === "resolved"
                  ? "annotation-resolved"
                  : "annotation-mark",
              hoverMessage: {
                value:
                  a.status === "updated"
                    ? "引用が編集されています。注釈を再確認してください。"
                    : "執筆注釈",
                isTrusted: false,
              },
              stickiness:
                monaco.editor.TrackedRangeStickiness
                  .NeverGrowsWhenTypingAtEdges,
            },
          });
          kept.push({ id: a.id, exact: a.exact });
        } catch {}
      }
      // Editor-owned collections are cleared on setModel(). Model-owned
      // decorations keep tracking a dirty tab while another tab is visible.
      state.decorations = model.deltaDecorations(
        state.decorations,
        decorations,
      );
      state.items = kept;
      state.revision = revision;
    },
    annotationRanges: () => {
      const model = ed.getModel();
      return model ? captureAnnotations(model)?.anchors || [] : [];
    },
    adoptAnnotationBaseline: (items, revision) => {
      const model = ed.getModel();
      if (model) adoptAnnotationBaseline(model, items, revision);
    },
    setReadOnly: (value) => ed.updateOptions({ readOnly: value }),
    jump: (line) => {
      ed.revealLineInCenter(line);
      ed.setPosition({ lineNumber: line, column: 1 });
    },
    jumpToCodePoint: (point) => {
      const model = ed.getModel();
      if (!model) return;
      const [offset] = codePointOffsets(model, [point]);
      const position = model.getPositionAt(offset);
      ed.setPosition(position);
      ed.revealPositionInCenter(position);
    },
    insertSnippet: (body) => {
      if (ed.getOption(monaco.editor.EditorOption.readOnly)) return;
      ed.pushUndoStop();
      ed.getContribution<any>("snippetController2")?.insert(body);
      ed.pushUndoStop();
    },
    insertText: (text) => {
      const model = ed.getModel(),
        selection = ed.getSelection();
      if (
        !model ||
        !selection ||
        ed.getOption(monaco.editor.EditorOption.readOnly)
      )
        return;
      ed.pushUndoStop();
      ed.executeEdits("writing-insert", [{ range: selection, text }]);
      const endOffset =
        model.getOffsetAt(selection.getStartPosition()) + text.length;
      const endPos = model.getPositionAt(endOffset);
      ed.setPosition(endPos);
      ed.pushUndoStop();
      ed.focus();
    },
    surroundSelection: (before, after) => {
      const model = ed.getModel(),
        selection = ed.getSelection();
      if (
        !model ||
        !selection ||
        ed.getOption(monaco.editor.EditorOption.readOnly)
      )
        return;
      const selected = model.getValueInRange(selection) || "文字";
      const start =
        model.getOffsetAt(selection.getStartPosition()) + before.length;
      ed.pushUndoStop();
      ed.executeEdits("writing-format", [
        { range: selection, text: before + selected + after },
      ]);
      const a = model.getPositionAt(start),
        b = model.getPositionAt(start + selected.length);
      ed.setSelection(
        new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column),
      );
      ed.pushUndoStop();
      ed.focus();
    },
    replaceAllUndoable: (text) => {
      const model = ed.getModel();
      if (!model) return;
      // Model edits normalize newlines. Comparing the incoming LF proposal to
      // a CRLF model otherwise creates a second, empty Undo step on render.
      const normalized = text.replace(/\r\n|\r|\n/g, model.getEOL());
      if (model.getValue() === normalized) return;
      // Approved replacements run while the UI is read-only. executeEdits
      // refuses that state; React's fallback value update would clear Undo.
      // Model edits preserve Undo without unlocking keyboard/IME input.
      model.pushStackElement();
      model.pushEditOperations(
        ed.getSelections() || [],
        [{ range: model.getFullModelRange(), text: normalized }],
        () => null,
      );
      model.pushStackElement();
    },
    selection: () => {
      const selection = ed.getSelection(),
        model = ed.getModel();
      if (!selection || !model || selection.isEmpty()) return null;
      const text = model.getValue();
      return {
        text: model.getValueInRange(selection),
        start: countCodePoints(
          text,
          model.getOffsetAt(selection.getStartPosition()),
        ),
        end: countCodePoints(
          text,
          model.getOffsetAt(selection.getEndPosition()),
        ),
      };
    },
    cursorPoint: () => {
      const model = ed.getModel(),
        position = ed.getPosition();
      return model && position
        ? countCodePoints(model.getValue(), model.getOffsetAt(position))
        : null;
    },
  };
}
function captureAnnotations(
  model: monaco.editor.ITextModel,
): AnnotationCapture | undefined {
  const state = annotationDecorations.get(model);
  if (!state || model.isDisposed()) return;
  return {
    revision: state.revision,
    anchors: state.items.map((a, i) => {
      const range = model.getDecorationRange(state.decorations[i]);
      if (!range)
        return {
          id: a.id,
          start: 0,
          end: 0,
          exact: "",
          changed: true,
          deleted: true,
        };
      const exact = model.getValueInRange(range);
      return {
        id: a.id,
        start: codePointAt(model, model.getOffsetAt(range.getStartPosition())),
        end: codePointAt(model, model.getOffsetAt(range.getEndPosition())),
        exact,
        changed: exact !== a.exact,
        deleted: range.isEmpty() && a.exact.length > 0,
      };
    }),
  };
}
function adoptAnnotationBaseline(
  model: monaco.editor.ITextModel,
  items: { id: string; exact: string }[],
  revision: string,
) {
  const state = annotationDecorations.get(model);
  if (!state) return;
  const byId = new Map(items.map((a) => [a.id, a.exact]));
  for (const a of state.items) if (byId.has(a.id)) a.exact = byId.get(a.id)!;
  state.revision = revision;
}
export function captureDocumentAnnotations(projectId: string, id: string) {
  const model = monaco.editor.getModel(
    monaco.Uri.parse(`novel://${projectId}/${id}.md`),
  );
  return model ? captureAnnotations(model) : undefined;
}
export function adoptDocumentAnnotationBaseline(
  projectId: string,
  id: string,
  items: { id: string; exact: string }[],
  revision: string,
) {
  const model = monaco.editor.getModel(
    monaco.Uri.parse(`novel://${projectId}/${id}.md`),
  );
  if (model) adoptAnnotationBaseline(model, items, revision);
}
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState>();
export function documentResourceStats(openUris: Set<string>) {
  const models = monaco.editor
    .getModels()
    .filter((m) => m.uri.scheme === "novel");
  return {
    documentModels: models.length,
    modelTextCharacters: models.reduce((sum, m) => sum + m.getValueLength(), 0),
    closedModels: models.filter((m) => !openUris.has(m.uri.toString())).length,
    closedViewStates: [...viewStates.keys()].filter((uri) => !openUris.has(uri))
      .length,
  };
}
export function releaseClosedDocumentModels(openUris: Set<string>) {
  let released = 0;
  for (const uri of viewStates.keys()) {
    if (!openUris.has(uri)) {
      viewStates.delete(uri);
      released++;
    }
  }
  for (const model of monaco.editor.getModels()) {
    if (model.uri.scheme === "novel" && !openUris.has(model.uri.toString())) {
      model.dispose();
      released++;
    }
  }
  return released;
}
export function registerSnippets(snippets: Record<string, any>) {
  return monaco.languages.registerCompletionItemProvider("markdown", {
    provideCompletionItems: (model, position) => {
      const w = model.getWordUntilPosition(position);
      return {
        suggestions: Object.entries(snippets).flatMap(([name, s]) =>
          (Array.isArray(s.prefix) ? s.prefix : [s.prefix || name]).map(
            (prefix: string) => ({
              label: prefix,
              detail: name + (s.description ? " · " + s.description : ""),
              kind: monaco.languages.CompletionItemKind.Snippet,
              insertText: Array.isArray(s.body) ? s.body.join("\n") : s.body,
              insertTextRules:
                monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              range: new monaco.Range(
                position.lineNumber,
                w.startColumn,
                position.lineNumber,
                w.endColumn,
              ),
            }),
          ),
        ),
      };
    },
  });
}
export type MarkdownEditorProps = {
  path: string;
  value: string;
  eol: string;
  theme: string;
  fontSize: number;
  editorFont?: string;
  reduceMotion?: boolean;
  customFontFamily?: string;
  customColors?: CustomColors;
  lineHeight?: number;
  textFocus?: string;
  typewriter?: boolean;
  lineNumbers: boolean;
  wrap: boolean;
  proseGuide?: boolean;
  readOnly?: boolean;
  onChange: (value: string) => void;
  onReady: (engine: EditorEngine) => void;
  onViewReady?: (engine: EditorEngine) => void;
  onReference?: (targetId: string) => void;
  onSelectionChange?: (
    selection: { text: string; start: number; end: number } | null,
  ) => void;
  onQuickLookup?: (query: string) => void;
  onFocus: () => void;
  onDispose?: (engine: EditorEngine) => void;
};
export function MarkdownEditor(p: MarkdownEditorProps) {
  const defineAppearance = () => {
    const colors = p.customColors || {};
    const dark = p.theme === "dark";
    monaco.editor.defineTheme(dark ? "novel-dark" : "novel-light", {
      base: dark ? "vs-dark" : "vs",
      inherit: true,
      rules: dark
        ? [
            { token: "", foreground: (colors.text || "#DBDEE8").slice(1) },
            {
              token: "markup.heading",
              foreground: (colors.accent || "#BDA9FF").slice(1),
            },
            {
              token: "string.link",
              foreground: (colors.green || "#82BBB7").slice(1),
            },
          ]
        : [],
      colors: {
        ...(dark
          ? {
              "editor.background": "#171b24",
              "editorLineNumber.foreground": "#596170",
              "editor.lineHighlightBackground": "#1d2230",
              "editor.selectionBackground": "#473d68",
              "editorGutter.background": "#171b24",
            }
          : {}),
        ...(colors.surface
          ? {
              "editor.background": colors.surface,
              "editorGutter.background": colors.surface,
            }
          : {}),
        ...(colors.text ? { "editor.foreground": colors.text } : {}),
        ...(colors.muted
          ? { "editorLineNumber.foreground": colors.muted }
          : {}),
        ...(colors["accent-bg"]
          ? { "editor.selectionBackground": colors["accent-bg"] }
          : {}),
        ...(colors.hover
          ? { "editor.lineHighlightBackground": colors.hover }
          : {}),
        ...(colors.accent ? { "editorCursor.foreground": colors.accent } : {}),
      },
    });
    // The wrapper may request a newly selected theme before it is registered.
    // Activate it after defining it, including the first switch to light mode.
    monaco.editor.setTheme(dark ? "novel-dark" : "novel-light");
  };
  useEffect(defineAppearance, [p.customColors, p.theme]);
  const latest = useRef(p);
  latest.current = p;
  const engine = useRef<EditorEngine | null>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const disposed = useRef(p.onDispose);
  disposed.current = p.onDispose;
  const synchronizing = useRef(false);
  const refreshFocus = useRef<() => void>(() => {});
  useEffect(() => refreshFocus.current(), [p.textFocus, p.typewriter, p.path]);
  const synchronize = (ed: monaco.editor.IStandaloneCodeEditor) => {
    const current = latest.current,
      model = ed.getModel();
    if (!model || model.uri.toString() !== current.path) return;
    // Applying the authoritative document/EOL must not become a user edit.
    // In particular setEOL emits content events before the text is replaced.
    synchronizing.current = true;
    try {
      model.setEOL(
        current.eol === "CRLF"
          ? monaco.editor.EndOfLineSequence.CRLF
          : monaco.editor.EndOfLineSequence.LF,
      );
      adapter(ed).replaceAllUndoable(current.value);
    } finally {
      synchronizing.current = false;
    }
  };
  useLayoutEffect(() => {
    const ed = editor.current;
    const model = ed?.getModel();
    if (!ed || !model || model.uri.toString() !== p.path) return;
    // The React wrapper calls setValue for every controlled-value update while
    // read-only, even when the approved model edit already has the same text.
    // Synchronize through model edits so approval/recovery never clears Undo.
    synchronize(ed);
  }, [p.path, p.value, p.eol]);
  useEffect(
    () => () => {
      const ed = editor.current;
      const uri = ed?.getModel()?.uri.toString();
      const state = ed?.saveViewState();
      if (uri && state) viewStates.set(uri, state);
      if (engine.current) disposed.current?.(engine.current);
      editor.current = null;
    },
    [],
  );
  const options = useMemo<monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      editContext: false,
      accessibilitySupport: "off",
      disableMonospaceOptimizations: true,
      readOnly: !!p.readOnly,
      // Monaco 0.55's word highlighter leaves a rejected Delayer promise on
      // model switches. Prose uses explicit search and link diagnostics instead.
      occurrencesHighlight: "off",
      fontSize: p.fontSize,
      fontFamily:
        p.customFontFamily ||
        editorFonts[p.editorFont || "serif"] ||
        editorFonts.serif,
      lineHeight: Math.round(p.fontSize * (p.lineHeight || 2)),
      lineNumbers: p.lineNumbers ? "on" : "off",
      wordWrap: p.wrap ? "on" : "off",
      rulers: p.proseGuide ? [40] : [],
      minimap: { enabled: false },
      padding: { top: 28, bottom: 40 },
      scrollBeyondLastLine: !!p.typewriter,
      automaticLayout: true,
      renderWhitespace: "selection",
      quickSuggestions: false,
      tabCompletion: "on",
      unicodeHighlight: {
        ambiguousCharacters: false,
        invisibleCharacters: false,
      },
      smoothScrolling: !p.reduceMotion,
    }),
    [
      p.fontSize,
      p.editorFont,
      p.customFontFamily,
      p.reduceMotion,
      p.lineHeight,
      p.lineNumbers,
      p.wrap,
      p.proseGuide,
      p.readOnly,
      p.typewriter,
    ],
  );
  return (
    <Editor
      path={p.path}
      language="markdown"
      theme={p.theme === "dark" ? "novel-dark" : "novel-light"}
      defaultValue={p.value}
      keepCurrentModel
      saveViewState={false}
      onChange={(v) => {
        if (synchronizing.current) return;
        // Monaco's controlled-value effect can fire before the React wrapper
        // replaces its old onChange listener during a document switch. Route
        // by the current model URI and current props, never a captured document.
        const current = latest.current;
        if (editor.current?.getModel()?.uri.toString() !== current.path) return;
        const value = v || "";
        if (value !== current.value) current.onChange(value);
      }}
      beforeMount={defineAppearance}
      onMount={(ed) => {
        editor.current = ed;
        const focusDecoration = ed.createDecorationsCollection();
        let composing = false,
          destroyed = false,
          imeRaf = 0;
        const cancelImeSync = () => {
          if (imeRaf) {
            cancelAnimationFrame(imeRaf);
            imeRaf = 0;
          }
        };
        const syncImeTextArea = () => {
          cancelImeSync();
          imeRaf = requestAnimationFrame(() => {
            imeRaf = 0;
            if (!composing || destroyed) return;
            const ta = ed
              .getDomNode()
              ?.querySelector<HTMLTextAreaElement>("textarea.inputarea");
            if (!ta || !ta.classList.contains("ime-input")) return;
            const lineHeight = ed.getOption(
              monaco.editor.EditorOption.lineHeight,
            );
            const pos = ed.getPosition();
            const vis = pos ? ed.getScrolledVisiblePosition(pos) : null;
            if (!vis) return;
            const taHeight = parseFloat(ta.style.height || "0");
            const taTop = parseFloat(ta.style.top || "0");
            if (needsWrappedImeFallback(taHeight, taTop, vis.top, lineHeight)) {
              ta.style.top = `${vis.top}px`;
              ta.style.left = `${Math.max(0, vis.left)}px`;
              ta.style.width = "1px";
              ta.style.height = `${lineHeight}px`;
              ta.style.lineHeight = `${lineHeight}px`;
              ta.dataset.imeWrappedFallback = "true";
            } else {
              delete ta.dataset.imeWrappedFallback;
            }
          });
        };
        const domNode = ed.getDomNode();
        const onDomCompositionUpdate = () => {
          if (composing) syncImeTextArea();
        };
        domNode?.addEventListener("compositionupdate", onDomCompositionUpdate, true);
        const updateFocus = (follow = false) => {
          if (composing || destroyed) return;
          const model = ed.getModel(),
            position = ed.getPosition();
          if (!model || !position) return;
          if (
            !latest.current.textFocus ||
            latest.current.textFocus === "none"
          ) {
            focusDecoration.clear();
          } else {
            // Bounded parsing even when the manuscript is one enormous line.
            const cursor = model.getOffsetAt(position);
            const begin = Math.max(0, cursor - 8192),
              finish = Math.min(model.getValueLength(), cursor + 8192);
            const a = model.getPositionAt(begin),
              b = model.getPositionAt(finish);
            const text = model.getValueInRange(
              new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column),
            );
            const [start, end] = focusSpan(
              text,
              cursor - begin,
              latest.current.textFocus,
            );
            const from = model.getPositionAt(begin + start),
              to = model.getPositionAt(begin + end);
            const last = model.getFullModelRange();
            focusDecoration.set([
              {
                range: new monaco.Range(1, 1, from.lineNumber, from.column),
                options: { inlineClassName: "novel-unfocused" },
              },
              {
                range: new monaco.Range(
                  to.lineNumber,
                  to.column,
                  last.endLineNumber,
                  last.endColumn,
                ),
                options: { inlineClassName: "novel-unfocused" },
              },
            ]);
          }
          if (
            follow &&
            latest.current.typewriter &&
            ed.getSelection()?.isEmpty() &&
            !latest.current.readOnly
          )
            ed.revealPositionInCenter(
              position,
              monaco.editor.ScrollType.Immediate,
            );
        };
        refreshFocus.current = () => updateFocus();
        const readingSubscriptions = [
          ed.onMouseMove((event) => {
            if (
              composing ||
              !(event.event.ctrlKey || event.event.metaKey) ||
              !event.target.position
            )
              return;
            const model = ed.getModel(),
              position = event.target.position;
            if (!model) return;
            const line = model.getLineContent(position.lineNumber);
            for (const match of line.matchAll(
              /\[[^\]]*\]\(novel:([a-zA-Z0-9-]+)\)/g,
            ))
              if (
                position.column - 1 >= match.index &&
                position.column - 1 <= match.index + match[0].length
              )
                latest.current.onReference?.(match[1]);
          }),
          ed.onMouseDown((event) => {
            if (composing || !event.target.position || !event.event.altKey)
              return;
            const model = ed.getModel(),
              position = event.target.position;
            if (!model) return;
            const line = model.getLineContent(position.lineNumber);
            const col = Math.max(0, position.column - 1);
            const sep = /[\s「」『』（）()【】〈〉《》、。・！？…―,.;:!?[\]]/;
            let start = col;
            while (start > 0 && !sep.test(line[start - 1])) start--;
            let end = col;
            while (end < line.length && !sep.test(line[end])) end++;
            const query = line.slice(start, end).trim().slice(0, 24);
            if (query) latest.current.onQuickLookup?.(query);
          }),
          ed.onDidChangeCursorSelection(() => {
            if (composing || destroyed) return;
            const model = ed.getModel();
            const sel = ed.getSelection();
            if (!model || !sel || sel.isEmpty()) {
              latest.current.onSelectionChange?.(null);
              return;
            }
            const text = model.getValueInRange(sel);
            if (!text.trim() || text.length > 2000) {
              latest.current.onSelectionChange?.(null);
              return;
            }
            latest.current.onSelectionChange?.({
              text,
              start: codePointAt(model, model.getOffsetAt(sel.getStartPosition())),
              end: codePointAt(model, model.getOffsetAt(sel.getEndPosition())),
            });
          }),
          ed.onDidCompositionStart(() => {
            composing = true;
            syncImeTextArea();
          }),
          ed.onDidCompositionEnd(() => {
            composing = false;
            cancelImeSync();
            const ta = ed
              .getDomNode()
              ?.querySelector<HTMLTextAreaElement>("textarea.inputarea");
            if (ta) delete ta.dataset.imeWrappedFallback;
            queueMicrotask(() => updateFocus(true));
          }),
          ed.onDidChangeCursorPosition((e) =>
            updateFocus(e.source === "keyboard"),
          ),
          ed.onDidChangeModelContent((e) => {
            if (!synchronizing.current) {
              updateFocus(!e.isUndoing && !e.isRedoing && !e.isFlush);
            }
            if (composing) syncImeTextArea();
          }),
          ed.onDidChangeModel(() => updateFocus()),
        ];
        ed.onDidDispose(() => {
          destroyed = true;
          cancelImeSync();
          domNode?.removeEventListener(
            "compositionupdate",
            onDomCompositionUpdate,
            true,
          );
          for (const subscription of readingSubscriptions)
            subscription.dispose();
          focusDecoration.clear();
          refreshFocus.current = () => {};
        });
        const restore = () => {
          const uri = ed.getModel()?.uri.toString();
          const state = uri && viewStates.get(uri);
          if (state) ed.restoreViewState(state);
        };
        ed.onDidBlurEditorText(() => {
          const uri = ed.getModel()?.uri.toString();
          const state = ed.saveViewState();
          if (uri && state) viewStates.set(uri, state);
        });
        restore();
        ed.onDidChangeModel(() => {
          const model = ed.getModel();
          // Finish Monaco's model-switch notifications before editing the new
          // model. A synchronous replacement here can send an edit to a worker
          // whose initial mirror still contains the preceding line layout.
          queueMicrotask(() => {
            if (
              editor.current !== ed ||
              !model ||
              model.isDisposed() ||
              ed.getModel() !== model ||
              model.uri.toString() !== latest.current.path
            )
              return;
            synchronize(ed);
            restore();
            if (engine.current) latest.current.onViewReady?.(engine.current);
          });
        });
        synchronize(ed);
        ed.onDidFocusEditorText(p.onFocus);
        engine.current = adapter(ed);
        synchronize(ed);
        p.onReady(engine.current);
        latest.current.onViewReady?.(engine.current);
        updateFocus();
      }}
      options={options}
    />
  );
}
export function DiffEditor(p: DiffEditorProps) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const models = useRef<monaco.editor.IDiffEditorModel | null>(null);
  useEffect(() => {
    const ed = monaco.editor.createDiffEditor(container.current!, {
      automaticLayout: true,
      readOnly: true,
      originalEditable: false,
      renderSideBySide: true,
      ignoreTrimWhitespace: false,
      renderWhitespace: "all",
      ...p.options,
      occurrencesHighlight: "off",
      theme: p.theme || "vs-dark",
    });
    const original = monaco.editor.createModel(
      p.original || "",
      p.language || "markdown",
    );
    const modified = monaco.editor.createModel(
      p.modified || "",
      p.language || "markdown",
    );
    models.current = { original, modified };
    editor.current = ed;
    // Own the computation as well as its text models. Monaco releases the
    // implicit view model on a later timer when setModel(null) is called;
    // removing text first can make an in-flight worker return no diff result.
    const viewModel = ed.createViewModel(models.current);
    ed.setModel(viewModel);
    p.onMount?.(ed, monaco);
    return () => {
      viewModel.dispose();
      ed.setModel(null);
      ed.dispose();
      original.dispose();
      modified.dispose();
      editor.current = null;
      models.current = null;
    };
  }, []);
  useEffect(() => {
    const m = models.current;
    if (m && m.original.getValue() !== p.original)
      m.original.setValue(p.original || "");
    if (m && m.modified.getValue() !== p.modified)
      m.modified.setValue(p.modified || "");
  }, [p.original, p.modified]);
  return <div ref={container} style={{ width: "100%", height: "100%" }} />;
}

export function registerDocumentLinks(
  projectId: string,
  nodes: { id: string; title: string }[],
) {
  const provider = monaco.languages.registerCompletionItemProvider("markdown", {
    triggerCharacters: [":", "["],
    provideCompletionItems: (model, position) => {
      if (!(model.uri.authority === projectId)) return { suggestions: [] };
      const prefix = model
        .getLineContent(position.lineNumber)
        .slice(0, position.column - 1);
      const link = prefix.match(/novel:([a-zA-Z0-9-]*)$/);
      if (!link) return { suggestions: [] };
      return {
        suggestions: nodes.map((n) => ({
          label: n.title,
          detail: n.id,
          kind: monaco.languages.CompletionItemKind.Reference,
          insertText: n.id,
          filterText: n.title + " " + n.id,
          range: new monaco.Range(
            position.lineNumber,
            position.column - link[1].length,
            position.lineNumber,
            position.column,
          ),
        })),
      };
    },
  });
  const timers = new Map<
    monaco.editor.ITextModel,
    ReturnType<typeof setTimeout>
  >();
  const lint = (model: monaco.editor.ITextModel) => {
    if (!(model.uri.authority === projectId) || model.isDisposed()) return;
    const markers: monaco.editor.IMarkerData[] = [];
    const text = model.getValue(),
      ids = new Set(nodes.map((n) => n.id));
    for (const match of text.matchAll(/\]\(novel:([^\s)]+)\)/g)) {
      if (ids.has(match[1])) continue;
      const pos = model.getPositionAt(match.index! + 2);
      markers.push({
        severity: monaco.MarkerSeverity.Warning,
        message: "内部リンクの文書が見つかりません",
        startLineNumber: pos.lineNumber,
        startColumn: pos.column,
        endLineNumber: pos.lineNumber,
        endColumn: pos.column + match[1].length + 6,
      });
    }
    const unclosed = unclosedFenceOffset(text);
    if (unclosed !== null) {
      const pos = model.getPositionAt(unclosed);
      markers.push({
        severity: monaco.MarkerSeverity.Warning,
        message: "コードブロックを閉じてください",
        startLineNumber: pos.lineNumber,
        startColumn: 1,
        endLineNumber: pos.lineNumber,
        endColumn: 4,
      });
    }
    monaco.editor.setModelMarkers(model, "novel-markdown", markers);
  };
  const watches = new Map<monaco.editor.ITextModel, monaco.IDisposable>();
  const watch = (model: monaco.editor.ITextModel) => {
    if (!(model.uri.authority === projectId) || watches.has(model)) return;
    lint(model);
    const changed = model.onDidChangeContent(() => {
      clearTimeout(timers.get(model));
      timers.set(
        model,
        setTimeout(() => {
          timers.delete(model);
          lint(model);
        }, 600),
      );
    });
    const disposed = model.onWillDispose(() => {
      clearTimeout(timers.get(model));
      timers.delete(model);
      watches.get(model)?.dispose();
      watches.delete(model);
    });
    watches.set(model, {
      dispose() {
        changed.dispose();
        disposed.dispose();
      },
    });
  };
  monaco.editor.getModels().forEach(watch);
  const created = monaco.editor.onDidCreateModel(watch);
  return {
    dispose() {
      for (const timer of timers.values()) clearTimeout(timer);
      provider.dispose();
      created.dispose();
      for (const [model, listener] of watches) {
        listener.dispose();
        if (!model.isDisposed())
          monaco.editor.setModelMarkers(model, "novel-markdown", []);
      }
    },
  };
}
