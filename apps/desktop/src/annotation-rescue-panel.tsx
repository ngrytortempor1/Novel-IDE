import { GuideButton } from "./guide-button";
import React, { useState } from "react";

/** A rescue never chooses an anchor on behalf of the author. The revision from
 * locate stays fixed even when the surrounding annotation list refreshes. */
export function AnnotationRescuePanel(p: {
  review: any;
  currentId?: string;
  selection: () => { text: string; start: number; end: number } | null;
  save: () => Promise<boolean>;
  call: (method: string, params: any) => Promise<any>;
  work: (action: () => Promise<void>) => Promise<void>;
  close: () => void;
}) {
  const { review: r } = p;
  const a = r.annotation;
  const [selected, setSelected] = useState<number>();
  const candidates = r.candidates || (r.candidate ? [r.candidate] : []);
  async function apply(candidate: any, exact: string) {
    await p.call("annotations.reanchor", {
      revision: r.revision,
      annotation_id: a.id,
      body_revision: candidate.body_revision,
      start: candidate.start,
      end: candidate.end,
      exact,
    });
    p.close();
  }
  return (
    <section className="writing-card" aria-label="注釈の救済机">
      <h3>注釈の救済机</h3>
      <GuideButton guide="15-04" label="注釈の付け直しの使い方" />
      <p>
        元の本文版：<code>{a.body_revision}</code> · 位置 {a.start}–{a.end}
        （コードポイント）
      </p>
      <blockquote>
        {a.prefix}
        <mark>{a.exact || "（空の位置）"}</mark>
        {a.suffix}
      </blockquote>
      <p>{a.note}</p>
      <p>{r.reason}</p>
      <p>
        現在の保存済み版：<code>{r.body_revision}</code>
      </p>
      {candidates.map((c: any, index: number) => (
        <label className="writing-card" key={`${c.start}:${c.end}`}>
          <input
            type="radio"
            name={`rescue-${a.id}`}
            checked={selected === index}
            onChange={() => setSelected(index)}
          />
          位置 {c.start}–{c.end}{" "}
          {c.context_match ? "（前後の文脈も一致）" : "（引用のみ一致）"}
          <blockquote>
            {c.prefix}
            <mark>{a.exact}</mark>
            {c.suffix}
          </blockquote>
        </label>
      ))}
      {r.truncated && (
        <p>候補は先頭20件です。他の位置は原稿で範囲を選択してください。</p>
      )}
      {!candidates.length && (
        <p>同じ引用が見つかりません。原稿で新しい範囲を選択できます。</p>
      )}
      <button
        disabled={selected === undefined}
        onClick={() =>
          void p.work(async () => {
            if (!(await p.save())) throw Error("原稿の保存を確認してください");
            await apply(candidates[selected!], a.exact);
          })
        }
      >
        選んだ候補へ再配置する
      </button>
      <button
        disabled={p.currentId !== a.node_id}
        onClick={() =>
          void p.work(async () => {
            const selection = p.selection();
            if (!selection) throw Error("元の文書で範囲を選択してください");
            if (!(await p.save())) throw Error("原稿の保存を確認してください");
            const doc = await p.call("document.read", { node_id: a.node_id });
            await apply(
              { ...selection, body_revision: doc.revision },
              selection.text,
            );
          })
        }
      >
        現在の選択範囲を確認して再配置
      </button>
      <button
        onClick={() =>
          void p.work(async () => {
            await p.call("annotations.defer", {
              revision: r.revision,
              annotation_id: a.id,
            });
            p.close();
          })
        }
      >
        元の引用と版を保って保留
      </button>
      <button onClick={p.close}>閉じる</button>
    </section>
  );
}
