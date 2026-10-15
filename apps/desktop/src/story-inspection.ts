import { useEffect, useRef, useState } from "react";
export type StoryProps = {
  projectId: string;
  nodes: { id: string; title: string; kind: string }[];
  current?: any;
  selection: () => { text: string; start: number; end: number } | null;
  save: () => Promise<boolean>;
  open: (id: string) => void;
  inspect?: (source: any) => Promise<void>;
};
export function useStoryWork(p: StoryProps) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const running = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const call = (method: string, args: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...args });
  const saved = async () => {
    if (!(await p.save()))
      throw new Error("原稿と構成の保存を確認してください");
  };
  const work = async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      if (alive.current) setError(e.message || String(e));
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return { busy, error, call, saved, work, alive };
}
