import { useEffect, useRef, useState } from "react";
export type StoryProps = {
  projectId: string;
  nodes: { id: string; title: string; kind: string }[];
  current?: any;
  selection: () => { text: string; start: number; end: number } | null;
  save: () => Promise<boolean>;
  sourceVersion?: () => number;
  open: (id: string) => void;
  inspect?: (source: any) => Promise<void>;
};
export function useStoryWork(p: StoryProps) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const running = useRef(false),
    alive = useRef(true),
    owner = useRef(p.projectId),
    run = useRef(0),
    sources = useRef(0);
  const selectedSource = useRef({
    id: p.current?.id,
    content: p.current?.content,
  });
  // Compare source text during render: an effect may run after save() has
  // completed and a new scan has started. Dirty -> saved changes no source.
  if (
    !p.sourceVersion &&
    (selectedSource.current.id !== p.current?.id ||
      selectedSource.current.content !== p.current?.content)
  ) {
    selectedSource.current = {
      id: p.current?.id,
      content: p.current?.content,
    };
    sources.current++;
  }
  owner.current = p.projectId;
  useEffect(() => {
    alive.current = true;
    running.current = false;
    run.current++;
    setBusy(false);
    setError("");
    return () => {
      alive.current = false;
      run.current++;
    };
  }, [p.projectId]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }) => {
        if (
          data.project_id === p.projectId &&
          [
            "document.saved",
            "dependencies.changed",
            "story.sources.changed",
            "project.changed",
          ].includes(event)
        )
          sources.current++;
      }),
    [p.projectId],
  );
  const ensure = () => {
    if (!alive.current || owner.current !== p.projectId)
      throw new Error("CANCELLED: 点検対象の作品が変わりました");
  };
  const call = async (method: string, args: any = {}) => {
    ensure();
    let source = sources.current;
    const version = p.sourceVersion?.();
    const params = {
      project_id: p.projectId,
      ...args,
    };
    let result = await window.novel.call(method, params);
    ensure();
    const inspected = [
      "impact.scan",
      "impact.context",
      "knowledge.inspect",
      "knowledge.view",
    ].includes(method);
    // A committed save's event may arrive after the following RPC started.
    // Local edits always invalidate. For a saved-source event, discard the first
    // result and obtain one fresh, internally versioned Core snapshot instead.
    if (
      inspected &&
      version === p.sourceVersion?.() &&
      source !== sources.current
    ) {
      source = sources.current;
      result = await window.novel.call(method, params);
      ensure();
    }
    if (
      inspected &&
      (source !== sources.current || version !== p.sourceVersion?.())
    )
      throw new Error(
        "STALE: 点検中に原稿または構成が変わりました。保存して再点検してください",
      );
    return result;
  };
  const saved = async () => {
    ensure();
    if (!(await p.save()))
      throw new Error("原稿と構成の保存を確認してください");
    ensure();
  };
  const work = async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    const token = ++run.current;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      if (alive.current && token === run.current)
        setError(e.message || String(e));
    } finally {
      if (token === run.current) {
        running.current = false;
        if (alive.current) setBusy(false);
      }
    }
  };
  return { busy, error, call, saved, work, alive };
}
