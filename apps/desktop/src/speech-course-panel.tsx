import { GuideButton } from "./guide-button";
import React, { useEffect, useRef, useState } from "react";

const kinds = {
  manual: "会話・地の文のコース",
  comparison: "改稿前後の聴き比べ",
  boundaries: "章のつなぎ目",
  pronunciation: "発音辞書の影響試聴",
};
const categories: Record<string, string> = {
  dialogue: "会話",
  narration: "地の文",
  excerpt: "抜粋",
  before: "改稿前",
  after: "改稿後",
  boundary: "章のつなぎ目",
  pronunciation: "発音用例",
  review: "レビュー候補",
  submission: "提出範囲",
};
export function SpeechCoursePanel(p: {
  projectId: string;
  current?: any;
  nodes: { id: string; title: string; kind: string }[];
  selection: () => { text: string; start: number; end: number } | null;
  save: () => Promise<boolean>;
  open: (id: string) => void;
  voice: string;
  rate: number;
  state: any;
}) {
  const [kind, setKind] = useState<keyof typeof kinds>("manual"),
    [title, setTitle] = useState(kinds.manual);
  const [manual, setManual] = useState<any[]>([]),
    [category, setCategory] = useState("dialogue"),
    [entryRate, setEntryRate] = useState(0);
  const [milestones, setMilestones] = useState<any[]>([]),
    [milestoneId, setMilestoneId] = useState("");
  const [nodeIds, setNodeIds] = useState<string[]>([]),
    [word, setWord] = useState(""),
    [reading, setReading] = useState("");
  const [prepared, setPrepared] = useState<any>(),
    [archive, setArchive] = useState<any>(),
    [course, setCourse] = useState<any>();
  const [source, setSource] = useState<any>(),
    [sourceIndex, setSourceIndex] = useState<number>(),
    [page, setPage] = useState(0);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const scope = useRef(0),
    loads = useRef(0),
    sourceLoads = useRef(0),
    working = useRef(false),
    request = useRef<any>(undefined);
  const call = (method: string, params: any = {}) =>
    window.novel.call(method, { project_id: p.projectId, ...params });
  function invalidate() {
    setPrepared(undefined);
    request.current = undefined;
    setNotice("");
  }
  async function refresh(offset = 0) {
    const gen = ++loads.current;
    const [a, m] = await Promise.all([
      call("speech.course.list", { offset }),
      call("milestone.list"),
    ]);
    if (gen !== loads.current) return;
    setArchive(a);
    setMilestones(m);
  }
  useEffect(() => {
    const epoch = ++scope.current;
    setArchive(undefined);
    setCourse(undefined);
    setSource(undefined);
    setPrepared(undefined);
    setManual([]);
    setNodeIds([]);
    setError("");
    request.current = undefined;
    void refresh().catch((e) => {
      if (epoch === scope.current) setError(e.message);
    });
    const off = window.novel.onEvent(({ event, data }) => {
      if (
        data.project_id === p.projectId &&
        [
          "document.saved",
          "project.changed",
          "dependencies.changed",
          "speech.dictionary.changed",
        ].includes(event)
      ) {
        invalidate();
        sourceLoads.current++;
        setSource(undefined);
      }
    });
    return () => {
      scope.current++;
      loads.current++;
      sourceLoads.current++;
      off();
    };
  }, [p.projectId]);
  async function work(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const epoch = scope.current;
    try {
      await action();
    } catch (e: any) {
      if (epoch === scope.current) setError(e.message);
    } finally {
      working.current = false;
      if (epoch === scope.current) setBusy(false);
    }
  }
  function switchKind(value: keyof typeof kinds) {
    setKind(value);
    setTitle(kinds[value]);
    setNodeIds([]);
    invalidate();
  }
  async function addSelection(whole: boolean) {
    const current = p.current,
      selection = p.selection(),
      epoch = scope.current;
    if (!current || current.pid !== p.projectId)
      throw Error("この作品の原稿を開いてください");
    if (
      !whole &&
      (!selection ||
        selection.end <= selection.start ||
        selection.end - selection.start > 4096)
    )
      throw Error("1〜4096文字の範囲を選択してください");
    if (!(await p.save())) throw Error("原稿の保存を確認してください");
    if (epoch !== scope.current) return;
    const doc = await call("document.read", { node_id: current.id });
    if (epoch !== scope.current) return;
    let length = 0,
      selectedText = "";
    for (const char of doc.content as string) {
      if (selection && length >= selection.start && length < selection.end)
        selectedText += char;
      length++;
    }
    if (!whole && selectedText !== selection!.text)
      throw Error("選択範囲の本文が変わりました。選び直してください");
    const start = whole ? 0 : selection!.start,
      end = whole ? length : selection!.end;
    if (start >= end) throw Error("空の原稿はコースへ追加できません");
    setManual((rows) => [
      ...rows,
      {
        node_id: current.id,
        revision: doc.revision,
        source: { kind: "current" },
        start,
        end,
        category,
        rate: entryRate,
        label: `${categories[category]}：${p.nodes.find((n) => n.id === current.id)?.title || current.id}`,
      },
    ]);
    invalidate();
  }
  async function prepare() {
    invalidate();
    const epoch = scope.current;
    if (!(await p.save())) throw Error("原稿の保存を確認してください");
    if (epoch !== scope.current) return;
    let params: any = { kind, title };
    if (kind === "manual") params.items = manual;
    else if (kind === "comparison") {
      if (!p.current || p.current.pid !== p.projectId)
        throw Error("比較する原稿を開いてください");
      const milestone = milestones.find((m) => m.id === milestoneId);
      if (!milestone) throw Error("比較元の固定版を選んでください");
      const doc = await call("document.check", { node_id: p.current.id });
      if (epoch !== scope.current) return;
      params = {
        ...params,
        node_id: p.current.id,
        body_revision: doc.revision,
        milestone_id: milestone.id,
        milestone_revision: milestone.revision,
        rate: 0,
      };
    } else if (kind === "boundaries")
      params = { ...params, node_ids: nodeIds, rate: 0 };
    else
      params = { ...params, node_ids: nodeIds, text: word, reading, rate: 0 };
    const result = await call("speech.course.preview", params);
    if (epoch !== scope.current) return;
    request.current = {
      ...params,
      course_id: crypto.randomUUID(),
      preview_digest: result.digest,
    };
    setPrepared(result.data);
  }
  async function readSource(index: number, offset = 0) {
    const selected = course;
    if (!selected) throw Error("保存したコースを開いてください");
    const gen = ++sourceLoads.current;
    setSource(undefined);
    setSourceIndex(index);
    const result = await call("speech.course.inspect", {
      course_id: selected.data.id,
      revision: selected.revision,
      index,
      offset,
    });
    if (gen === sourceLoads.current) setSource(result);
  }
  function move(index: number, delta: number) {
    setManual((rows) => {
      const next = [...rows];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
    invalidate();
  }
  const shown = course?.data;
  return (
    <section aria-label="版付き聴読コース">
      <h3>版付き聴読コース</h3>
      <GuideButton guide="23-10" label="聴読コースの使い方" />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <fieldset disabled={busy}>
        <button onClick={() => void work(() => refresh(archive?.offset || 0))}>
          固定版とコースを再読込
        </button>
        <label>
          作り方
          <select
            value={kind}
            onChange={(e) => switchKind(e.target.value as keyof typeof kinds)}
          >
            {Object.entries(kinds).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          コース名
          <input
            maxLength={256}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              invalidate();
            }}
          />
        </label>
        {kind === "manual" && (
          <>
            <p>
              会話か地の文かを著者が指定します。選んだ順序と速度を保存します。
            </p>
            <label>
              範囲の種類
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {["dialogue", "narration", "excerpt", "submission"].map(
                  (key) => (
                    <option key={key} value={key}>
                      {categories[key]}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              この範囲の速度
              <input
                type="range"
                min="-10"
                max="10"
                value={entryRate}
                onChange={(e) => setEntryRate(Number(e.target.value))}
              />
              {entryRate}
            </label>
            <button
              disabled={!p.current || manual.length >= 128}
              onClick={() => void work(() => addSelection(false))}
            >
              選択範囲を追加
            </button>
            <button
              disabled={!p.current || manual.length >= 128}
              onClick={() => void work(() => addSelection(true))}
            >
              現在の文書全体を追加
            </button>
            <ol>
              {manual.map((row, index) => (
                <li key={index}>
                  {row.label} · {row.start}–{row.end} · 速度 {row.rate}
                  <button disabled={!index} onClick={() => move(index, -1)}>
                    上へ
                  </button>
                  <button
                    disabled={index === manual.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    下へ
                  </button>
                  <button
                    onClick={() => {
                      setManual((rows) => rows.filter((_, i) => i !== index));
                      invalidate();
                    }}
                  >
                    除く
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
        {kind === "comparison" && (
          <>
            <p>
              現在の文書と固定版の変更段落だけを、改稿前・改稿後の順に交互に並べます。
            </p>
            <label>
              比較元の固定版
              <select
                value={milestoneId}
                onChange={(e) => {
                  setMilestoneId(e.target.value);
                  invalidate();
                }}
              >
                <option value="">選んでください</option>
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {(kind === "boundaries" || kind === "pronunciation") && (
          <label>
            {kind === "boundaries"
              ? "つなぎ目を確認する章"
              : "用例を確認する文書"}
            <select
              multiple
              value={nodeIds}
              onChange={(e) => {
                setNodeIds(
                  Array.from(e.target.selectedOptions, (o) => o.value),
                );
                invalidate();
              }}
            >
              {p.nodes
                .filter((n) => kind !== "boundaries" || n.kind === "chapter")
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
            </select>
          </label>
        )}
        {kind === "boundaries" && (
          <p>
            構成順で隣り合う選択章の末尾800文字と次章冒頭800文字を並べます。未選択・空の章を飛び越えて接続しません。
          </p>
        )}
        {kind === "pronunciation" && (
          <>
            <label>
              表記
              <input
                value={word}
                maxLength={128}
                onChange={(e) => {
                  setWord(e.target.value);
                  invalidate();
                }}
              />
            </label>
            <label>
              試す読み
              <input
                value={reading}
                maxLength={256}
                onChange={(e) => {
                  setReading(e.target.value);
                  invalidate();
                }}
              />
            </label>
            <p>
              用例は原文中の一致候補です。ルビや長い辞書語が優先される場合も含め、前後80文字と一緒に試聴できます。候補辞書の試聴だけでは作品の辞書を変更しません。
            </p>
          </>
        )}
        <button
          disabled={!title.trim() || (kind === "manual" && !manual.length)}
          onClick={() => void work(prepare)}
        >
          再生する原文・順序・版を確認
        </button>
        {prepared && (
          <section className="writing-card">
            <h4>保存前のコース</h4>
            <p>
              {prepared.title} · {prepared.items.length}範囲（コードポイント）
            </p>
            <ol>
              {prepared.items.map((row: any, index: number) => (
                <li key={index}>
                  {row.title} · {row.label} ·{" "}
                  {row.source.kind === "milestone" ? "固定版" : "現在版"} ·{" "}
                  {row.start}–{row.end}
                  <blockquote>
                    {row.excerpt}
                    {row.excerpt_only ? "…（抜粋）" : ""}
                  </blockquote>
                  <small>本文版 {row.revision}</small>
                </li>
              ))}
            </ol>
            <button
              onClick={() =>
                void work(async () => {
                  const params = request.current;
                  if (!params) throw Error("コースを再確認してください");
                  const epoch = scope.current;
                  const result = await call("speech.course.save", params);
                  if (epoch !== scope.current) return;
                  const saved = await call("speech.course.read", {
                    course_id: result.course_id,
                    revision: result.revision,
                  });
                  if (epoch !== scope.current) return;
                  setCourse(saved);
                  setPage(0);
                  setSource(undefined);
                  sourceLoads.current++;
                  invalidate();
                  await refresh();
                  setNotice(
                    "版付きコースを保存しました。再生は下のボタンから開始できます。",
                  );
                })
              }
            >
              確認したコースを保存
            </button>
          </section>
        )}
        <h4>保存したコース</h4>
        {archive?.items.map((row: any) => (
          <button
            key={row.id}
            onClick={() =>
              void work(async () => {
                const epoch = scope.current;
                sourceLoads.current++;
                setSource(undefined);
                setCourse(undefined);
                setPage(0);
                const result = await call("speech.course.read", {
                  course_id: row.id,
                  revision: row.revision,
                });
                if (epoch === scope.current) setCourse(result);
              })
            }
          >
            {row.title} · {row.item_count}範囲
          </button>
        ))}
        <button
          disabled={!archive?.offset}
          onClick={() =>
            void work(() => refresh(Math.max(0, archive.offset - 20)))
          }
        >
          コースの前ページ
        </button>
        <button
          disabled={archive?.next_offset == null}
          onClick={() => void work(() => refresh(archive.next_offset))}
        >
          コースの次ページ
        </button>
        {shown && (
          <section className="writing-card">
            <h4>{shown.title}</h4>
            <p>
              声と全体の速度補正は上の設定を使います。範囲ごとの速度に補正を加え、-10〜10に収めます。
            </p>
            {shown.preview_dictionary && (
              <p>
                このコースは保存した候補辞書で試聴します。全文を聞いても音声確認済みの記録にはしません。
              </p>
            )}
            <button
              disabled={!p.voice}
              onClick={() =>
                void work(async () => {
                  await window.novel.system("speech.course.play", {
                    project_id: p.projectId,
                    course_id: shown.id,
                    revision: course.revision,
                    voice: p.voice,
                    rate: p.rate,
                  });
                })
              }
            >
              コースを最初から再生
            </button>
            <ol start={page * 20 + 1}>
              {shown.items
                .slice(page * 20, (page + 1) * 20)
                .map((row: any, local: number) => {
                  const index = page * 20 + local;
                  return (
                    <li key={index}>
                      <p>
                        {row.title} · {row.label} ·{" "}
                        {row.source.kind === "milestone"
                          ? "固定版の原文"
                          : "現在版の原文"}{" "}
                        · {row.start}–{row.end}
                      </p>
                      <blockquote>
                        {row.excerpt}
                        {row.excerpt_only ? "…" : ""}
                      </blockquote>
                      <button
                        onClick={() => void work(() => readSource(index))}
                      >
                        この版の原文を読む
                      </button>
                      {row.source.kind === "current" && (
                        <button onClick={() => p.open(row.node_id)}>
                          現在の原稿を開く
                        </button>
                      )}
                      <button
                        disabled={!p.voice}
                        onClick={() =>
                          void work(async () => {
                            await window.novel.system("speech.course.play", {
                              project_id: p.projectId,
                              course_id: shown.id,
                              revision: course.revision,
                              voice: p.voice,
                              rate: p.rate,
                              start_index: index,
                            });
                          })
                        }
                      >
                        ここから順に再生
                      </button>
                    </li>
                  );
                })}
            </ol>
            <button disabled={!page} onClick={() => setPage(page - 1)}>
              範囲の前ページ
            </button>
            <button
              disabled={(page + 1) * 20 >= shown.items.length}
              onClick={() => setPage(page + 1)}
            >
              範囲の次ページ
            </button>
            {source && (
              <section aria-label="聴読元の原文">
                <h5>
                  {source.item.source.kind === "milestone"
                    ? "固定版の原文"
                    : "保存済み原文"}
                </h5>
                <p>
                  本文版 {source.item.revision} · 位置{" "}
                  {source.item.start + source.offset}–
                  {Math.min(
                    source.item.end,
                    source.item.start + source.offset + 2000,
                  )}
                  （コードポイント）
                </p>
                <pre style={{ whiteSpace: "pre-wrap" }}>{source.content}</pre>
                <button
                  disabled={!source.offset}
                  onClick={() =>
                    void work(() =>
                      readSource(
                        sourceIndex!,
                        Math.max(0, source.offset - 2000),
                      ),
                    )
                  }
                >
                  原文の前の部分
                </button>
                <button
                  disabled={source.next_offset == null}
                  onClick={() =>
                    void work(() =>
                      readSource(sourceIndex!, source.next_offset),
                    )
                  }
                >
                  原文の次の部分
                </button>
                <button
                  onClick={() => {
                    sourceLoads.current++;
                    setSource(undefined);
                  }}
                >
                  原文を閉じる
                </button>
              </section>
            )}
            {shown.preview_dictionary && (
              <button
                onClick={() =>
                  void work(async () => {
                    const epoch = scope.current;
                    await call("speech.dictionary.set", {
                      revision: shown.preview_dictionary.revision,
                      items: shown.preview_dictionary.items,
                    });
                    if (epoch === scope.current)
                      setNotice(
                        "確認した候補辞書を作品へ保存しました。保存したコースは基準辞書が変わったため、以後は作り直してください。",
                      );
                  })
                }
              >
                試聴した候補辞書を作品へ確定
              </button>
            )}
            <button
              onClick={() => {
                sourceLoads.current++;
                setCourse(undefined);
                setSource(undefined);
              }}
            >
              コースを閉じる
            </button>
          </section>
        )}
        {p.state?.course?.project_id === p.projectId && (
          <p role="status">
            {p.state.course.title} · 範囲 {p.state.course.index + 1}/
            {p.state.course.count} · {p.state.label || "再生準備中"}
            {p.state.dictionary_preview ? "（候補辞書）" : ""}
          </p>
        )}
      </fieldset>
    </section>
  );
}
