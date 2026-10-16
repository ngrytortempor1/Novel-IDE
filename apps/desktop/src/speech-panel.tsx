import { GuideButton } from "./guide-button";
import React, { useEffect, useState } from "react";
import { SpeechReviewPanel } from "./speech-review-panel";
import { SpeechCoursePanel } from "./speech-course-panel";
export function SpeechPanel(p: {
  projectId: string;
  current?: any;
  selection: () => { text: string; start: number; end: number } | null;
  nodes: { id: string; title: string; kind: string }[];
  save: () => Promise<boolean>;
  open: (id: string) => void;
  openTask: (id: string) => Promise<void>;
}) {
  const [voices, setVoices] = useState<{ name: string; culture: string }[]>([]),
    [voice, setVoice] = useState(""),
    [rate, setRate] = useState(0),
    [state, setState] = useState<any>(),
    [dictionary, setDictionary] = useState<any>(),
    [text, setText] = useState(""),
    [reading, setReading] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const api = window.novel;
  useEffect(() => {
    let alive = true;
    void api
      .system("speech.voices")
      .then((result) => {
        if (!alive) return;
        setVoices(result.voices);
        setVoice(
          result.voices.find((v: any) => v.culture === "ja-JP")?.name || "",
        );
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    void api
      .call("speech.dictionary.get", { project_id: p.projectId })
      .then((result) => {
        if (alive) setDictionary(result);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    void api.system("speech.status").then((result) => {
      if (alive) setState(result);
    });
    const off = api.onEvent(({ event, data }: any) => {
      if (event === "speech.state" && alive) setState(data);
      if (event === "speech.error" && alive) setError(data.message);
      if (
        event === "speech.dictionary.changed" &&
        data.project_id === p.projectId
      )
        void api
          .call("speech.dictionary.get", { project_id: p.projectId })
          .then((result) => {
            if (alive) setDictionary(result);
          })
          .catch((e) => {
            if (alive) setError(e.message);
          });
    });
    return () => {
      alive = false;
      off();
    };
  }, [p.projectId]);
  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function command(action: string) {
    void work(async () => {
      setState(await api.system("speech." + action));
    });
  }
  return (
    <section aria-label="日本語読み上げ">
      <GuideButton section="23" label="日本語読み上げの使い方" />
      <p className="muted">
        Windowsに入っている音声で、原稿を一段落ずつ読みます。ルビの読みを優先します。
      </p>
      {error && <p role="alert">{error}</p>}
      {!voices.some((v) => v.culture === "ja-JP") && (
        <p>
          日本語音声が見つかりません。Windowsの音声設定で日本語の音声を追加してください。
        </p>
      )}
      <fieldset disabled={busy}>
        <label>
          声
          <select value={voice} onChange={(e) => setVoice(e.target.value)}>
            <option value="">選んでください</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}（{v.culture}）
              </option>
            ))}
          </select>
        </label>
        <label>
          速度
          <input
            type="range"
            min="-10"
            max="10"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
          />
          {rate}
        </label>
        <button
          disabled={!voice || !p.current}
          onClick={() =>
            work(async () => {
              const selection = p.selection();
              if (!(await p.save())) throw new Error("原稿を保存してください");
              const d = await api.call("document.read", {
                project_id: p.projectId,
                node_id: p.current.id,
              });
              setState(
                await api.system("speech.play", {
                  project_id: p.projectId,
                  node_id: p.current.id,
                  revision: d.revision,
                  voice,
                  rate,
                  ...(selection
                    ? { start: selection.start, end: selection.end }
                    : {}),
                }),
              );
            })
          }
        >
          選択範囲／この文書を読み上げる
        </button>
        <button
          disabled={!state?.playing}
          onClick={() => command(state?.paused ? "resume" : "pause")}
        >
          {state?.paused ? "再開" : "一時停止"}
        </button>
        <button disabled={!state?.playing} onClick={() => command("stop")}>
          停止
        </button>
        <button disabled={!state?.playing} onClick={() => command("previous")}>
          前の段落
        </button>
        <button disabled={!state?.playing} onClick={() => command("next")}>
          次の段落
        </button>
      </fieldset>
      {state?.playing && (
        <p>
          {state.source?.kind === "milestone" ? "固定版の音声" : "現在版の音声"}
          {state.dictionary_preview ? "（候補辞書）" : ""} · 段落{" "}
          {state.paragraph}/{state.paragraphs} ·{" "}
          {state.paused ? "一時停止中" : "再生中"}
        </p>
      )}
      <SpeechCoursePanel
        projectId={p.projectId}
        current={p.current}
        nodes={p.nodes}
        selection={p.selection}
        save={p.save}
        open={p.open}
        voice={voice}
        rate={rate}
        state={state}
      />
      <SpeechReviewPanel
        projectId={p.projectId}
        state={state}
        open={p.open}
        openTask={p.openTask}
      />
      <h3>作品の発音辞書</h3>
      <fieldset disabled={busy || !dictionary}>
        <label>
          表記
          <input
            value={text}
            maxLength={128}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label>
          読み
          <input
            value={reading}
            maxLength={256}
            onChange={(e) => setReading(e.target.value)}
          />
        </label>
        <button
          disabled={!text || !reading}
          onClick={() =>
            work(async () => {
              const items = dictionary.data.items.filter(
                (v: any) => v.text !== text,
              );
              items.push({ text, reading });
              setDictionary(
                await api.call("speech.dictionary.set", {
                  project_id: p.projectId,
                  revision: dictionary.revision,
                  items,
                }),
              );
              setText("");
              setReading("");
            })
          }
        >
          発音を保存
        </button>
      </fieldset>
      {dictionary?.data.items.map((entry: any) => (
        <div key={entry.text} className="writing-card">
          {entry.text} → {entry.reading}
          <button
            onClick={() =>
              work(async () => {
                setDictionary(
                  await api.call("speech.dictionary.set", {
                    project_id: p.projectId,
                    revision: dictionary.revision,
                    items: dictionary.data.items.filter(
                      (v: any) => v.text !== entry.text,
                    ),
                  }),
                );
              })
            }
          >
            削除
          </button>
        </div>
      ))}
    </section>
  );
}
