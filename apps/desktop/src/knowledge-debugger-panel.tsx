import React, { useEffect, useState } from "react";
import { GuideButton } from "./guide-button";
import { type StoryProps, useStoryWork } from "./story-inspection";

const status: Record<string, string> = {
  consistent: "順序は整合",
  before_learning: "習得・開示前に使用",
  unset: "習得・開示が未設定",
  same_scene: "同じ場面内の順序は未確認",
  needs_review: "出典が古い・削除済み：再確認",
};
export function KnowledgeDebuggerPanel(p: StoryProps) {
  const { busy, error, call, saved, work, alive } = useStoryWork(p);
  const [state, setState] = useState<any>(),
    [report, setReport] = useState<any>(),
    [view, setView] = useState<any>();
  const [id, setId] = useState(""),
    [text, setText] = useState(""),
    [reveal, setReveal] = useState("");
  const [learns, setLearns] = useState<
      { character_id: string; node_id: string }[]
    >([]),
    [uses, setUses] = useState<any[]>([]);
  const [who, setWho] = useState("reader"),
    [scene, setScene] = useState("");
  const scenes = p.nodes.filter((n) => n.kind === "scene"),
    characters = p.nodes.filter((n) => n.kind === "character");
  const title = (nid: string) =>
    p.nodes.find((n) => n.id === nid)?.title || "削除された文書";
  const name = (audience: string) =>
    audience === "reader" ? "読者" : title(audience);
  const factName = (fid: string) =>
    state?.data.facts.find((f: any) => f.id === fid)?.text || "事実";
  const refresh = async () => {
    await saved();
    const s = await call("knowledge.get"),
      r = await call("knowledge.inspect");
    if (alive.current) {
      setState(s);
      setReport(r);
      setView(undefined);
    }
  };
  useEffect(() => {
    void work(refresh);
  }, [p.projectId]);
  useEffect(
    () =>
      window.novel.onEvent(({ event, data }: any) => {
        if (
          data.project_id === p.projectId &&
          [
            "document.saved",
            "dependencies.changed",
            "story.sources.changed",
          ].includes(event)
        ) {
          setReport(undefined);
          setView(undefined);
        }
      }),
    [p.projectId],
  );
  useEffect(() => {
    if (p.current?.dirty) {
      setReport(undefined);
      setView(undefined);
    }
  }, [p.current?.id, p.current?.content, p.current?.dirty]);
  const edit = (fact?: any) => {
    setId(fact?.id || "");
    setText(fact?.text || "");
    setReveal(fact?.reveal?.node_id || "");
    setLearns(
      fact?.learns.map((l: any) => ({
        character_id: l.character_id,
        node_id: l.node_id,
      })) || [],
    );
    setUses(fact?.uses || []);
  };
  const options = (nodes: StoryProps["nodes"]) =>
    nodes.map((n) => (
      <option key={n.id} value={n.id}>
        {n.title}
      </option>
    ));
  return (
    <section className="writing-card" aria-label="知識と開示順の点検">
      <h3>読者・人物の知識を点検する</h3>
      <GuideButton section="14" label="知識と開示順の使い方" />
      <p>
        重要な事実を5件まで登録します。開示・習得・使用は著者が指定した証拠だけを調べます。同じ場面内の順序や、嘘・誤解は自動判定しません。
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <button onClick={() => void work(refresh)}>保存して知識を再点検</button>
        <ul aria-label="登録した事実">
          {state?.data.facts.map((fact: any) => (
            <li key={fact.id}>
              <button onClick={() => edit(fact)}>{fact.text}</button>
              <button
                aria-label={`${fact.text}を削除`}
                onClick={() =>
                  void work(async () => {
                    await call("knowledge.remove", {
                      revision: state.revision,
                      id: fact.id,
                    });
                    if (id === fact.id) edit();
                    await refresh();
                  })
                }
              >
                削除
              </button>
            </li>
          ))}
        </ul>
        <button onClick={() => edit()}>新しい事実を入力</button>
        <label>
          事実の説明
          <textarea
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label>
          読者への開示場面
          <select
            aria-label="読者への開示場面"
            value={reveal}
            onChange={(e) => setReveal(e.target.value)}
          >
            <option value="">未設定</option>
            {options(scenes)}
          </select>
        </label>
        <h4>人物が習得した場面</h4>
        {learns.map((l, i) => (
          <div key={i}>
            <label>
              習得した人物
              <select
                aria-label="習得した人物"
                value={l.character_id}
                onChange={(e) =>
                  setLearns(
                    learns.map((x, j) =>
                      j === i ? { ...x, character_id: e.target.value } : x,
                    ),
                  )
                }
              >
                <option value="">選択</option>
                {options(characters)}
              </select>
            </label>
            <label>
              習得場面
              <select
                aria-label="習得場面"
                value={l.node_id}
                onChange={(e) =>
                  setLearns(
                    learns.map((x, j) =>
                      j === i ? { ...x, node_id: e.target.value } : x,
                    ),
                  )
                }
              >
                <option value="">選択</option>
                {options(scenes)}
              </select>
            </label>
            <button onClick={() => setLearns(learns.filter((_, j) => i !== j))}>
              この習得を外す
            </button>
          </div>
        ))}
        <button
          disabled={learns.length >= 64}
          onClick={() =>
            setLearns([...learns, { character_id: "", node_id: "" }])
          }
        >
          人物の習得を追加
        </button>
        <h4>事実を前提として使用した原稿</h4>
        <label>
          使用者
          <select
            aria-label="使用者"
            value={who}
            onChange={(e) => {
              setWho(e.target.value);
              setView(undefined);
            }}
          >
            <option value="reader">読者</option>
            {options(characters)}
          </select>
        </label>
        <p>
          原稿で該当箇所を選択して追加します。使用者と事実の関係は著者の指定です。
        </p>
        <button
          disabled={p.current?.node?.kind !== "scene" || uses.length >= 256}
          onClick={() =>
            void work(async () => {
              const selected = p.selection(),
                nid = p.current?.id;
              if (!selected?.text || !nid)
                throw new Error("原稿の使用箇所を選択してください");
              await saved();
              const doc = await call("document.read", { node_id: nid });
              if (
                Array.from(doc.content as string)
                  .slice(selected.start, selected.end)
                  .join("") !== selected.text
              )
                throw new Error("本文が変わりました。範囲を選び直してください");
              if (alive.current)
                setUses([
                  ...uses,
                  {
                    id: crypto.randomUUID(),
                    audience: who,
                    node_id: nid,
                    revision: doc.revision,
                    start: selected.start,
                    end: selected.end,
                    quote: selected.text,
                  },
                ]);
            })
          }
        >
          選択範囲を使用箇所に追加
        </button>
        <ul>
          {uses.map((u) => (
            <li key={u.id}>
              {name(u.audience)} / {title(u.node_id)}「{u.quote}」
              <button
                onClick={() =>
                  void work(async () => {
                    await saved();
                    if (p.inspect) await p.inspect(u);
                    else p.open(u.node_id);
                  })
                }
              >
                出典の範囲を見る
              </button>
              <button
                onClick={() => setUses(uses.filter((x) => x.id !== u.id))}
              >
                この使用を外す
              </button>
            </li>
          ))}
        </ul>
        <p>
          保存時に開示・習得の出典を現在版で確認します。古い使用箇所は、原稿の選択範囲から追加し直してください。事実の変更時は並べ替えの基準を解除します。
        </p>
        <button
          disabled={
            !state ||
            !text.trim() ||
            learns.some((l) => !l.node_id || !l.character_id)
          }
          onClick={() =>
            void work(async () => {
              await saved();
              const evidence = async (nid: string) => {
                const d = await call("document.read", { node_id: nid });
                return { node_id: nid, revision: d.revision };
              };
              const fact = {
                id: id || crypto.randomUUID(),
                text,
                reveal: reveal ? await evidence(reveal) : null,
                learns: await Promise.all(
                  learns.map(async (l) => ({
                    character_id: l.character_id,
                    ...(await evidence(l.node_id)),
                  })),
                ),
                uses,
              };
              await call("knowledge.save", { revision: state.revision, fact });
              if (alive.current) edit(fact);
              await refresh();
            })
          }
        >
          事実と出典を保存
        </button>
        <h4>並べ替えと使用順の比較</h4>
        <button
          disabled={!report || !state}
          onClick={() =>
            void work(async () => {
              await saved();
              await call("knowledge.baseline", {
                revision: state.revision,
                token: report.token,
              });
              await refresh();
            })
          }
        >
          現在の順序を比較基準に保存
        </button>
        <p>
          {report?.has_baseline
            ? "比較基準があります。構成を並べ替えてから再点検してください。"
            : "並べ替え前に現在の順序を保存してください。"}
        </p>
        <ul aria-label="開示位置の移動">
          {report?.movements.map((m: any, i: number) => (
            <li key={i}>
              {factName(m.fact_id)} / {name(m.audience)}：
              {m.before == null ? "なし" : `${m.before + 1}番目`} →{" "}
              {m.after == null ? "なし" : `${m.after + 1}番目`}
              <button onClick={() => p.open(m.node_id)}>
                開示・習得の原文
              </button>
            </li>
          ))}
        </ul>
        <ul aria-label="知識の順序点検">
          {report?.checks.map((c: any) => {
            const before = report.previous_checks?.find(
              (x: any) => x.use_id === c.use_id,
            );
            return (
              <li key={c.use_id}>
                <strong>{status[c.status]}</strong> — {factName(c.fact_id)} /{" "}
                {name(c.audience)} / {title(c.source.node_id)}
                {before && before.status !== c.status && (
                  <p>
                    基準時：{status[before.status]} → 現在：{status[c.status]}
                  </p>
                )}
                <blockquote>{c.source.quote}</blockquote>
                <button onClick={() => p.open(c.source.node_id)}>
                  使用した原稿を開く
                </button>
                <button
                  onClick={() =>
                    void work(async () => {
                      await saved();
                      if (p.inspect) await p.inspect(c.source);
                      else p.open(c.source.node_id);
                    })
                  }
                >
                  使用箇所の出典を見る
                </button>
                {c.learned_at && (
                  <button onClick={() => p.open(c.learned_at.node_id)}>
                    開示・習得の出典を開く
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <h4>その時点で知っていること</h4>
        <p>
          選んだ場面の開始時点です。同じ場面内で得る知識や、未開示の事実はこの一覧に含めません。
        </p>
        <label>
          点検時点
          <select
            aria-label="点検時点"
            value={scene}
            onChange={(e) => {
              setScene(e.target.value);
              setView(undefined);
            }}
          >
            <option value="">場面を選択</option>
            {options(scenes)}
          </select>
        </label>
        <button
          disabled={!scene}
          onClick={() =>
            void work(async () => {
              await saved();
              const v = await call("knowledge.view", {
                node_id: scene,
                audience: who,
              });
              if (alive.current) setView(v);
            })
          }
        >
          選んだ使用者の知識を見る
        </button>
        {view && (
          <>
            <p>不明・未設定・開示前・出典再確認：{view.unknown_count}件</p>
            <ul aria-label="この時点の知識">
              {view.known.map((f: any) => (
                <li key={f.id}>
                  {f.text}
                  <button onClick={() => p.open(f.evidence.node_id)}>
                    知識の出典を開く
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </fieldset>
    </section>
  );
}
