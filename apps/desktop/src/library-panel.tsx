import React, { useEffect, useRef, useState } from "react";
import { GuideButton } from "./guide-button";
import type { ResearchConnection, ResearchConfig } from "./library-contract";

const api = window.novel;
const sourceKinds: Record<string, string> = {
  official: "公式",
  wiki: "Wiki",
  analysis: "考察",
  forum: "掲示板",
  fanwork: "創作",
  user: "手元資料",
  unknown: "未分類",
};
const natures: Record<string, string> = {
  statement: "出典の記述",
  interpretation: "解釈",
  hypothesis: "仮説",
  original: "独自設定",
};
const modes: Record<string, string> = {
  original: "原作世界の別短編",
  if: "特定時点からのIF",
  au: "別世界・パロディ",
};
const roles: Record<string, string> = {
  coordinator: "親Pi",
  collector: "調査Pi",
  librarian: "整理Pi",
  verifier: "点検Pi",
};
const states: Record<string, string> = {
  queued: "待機",
  running: "実行中",
  done: "完了",
  waiting: "再開待ち",
  paused: "一時停止",
  cancelled: "取消",
  failed: "要確認",
};
const premiseKinds: Record<string, string> = {
  adopted: "採用設定",
  override: "この作品だけの変更",
  reference: "参考情報",
};
type Props = {
  projectId: string;
  nodes: { id: string; title: string; kind: string }[];
  current?: any;
  aiConnection?: ResearchConnection;
  save: () => Promise<boolean>;
  open: (id: string) => void;
  openProject?: (id: string) => Promise<void>;
};
export function LibraryPanel(p: Props) {
  const [libraries, setLibraries] = useState<any[]>([]),
    [lid, setLid] = useState(""),
    [branch, setBranch] = useState<any>(),
    [catalog, setCatalog] = useState<any>(),
    [tab, setTab] = useState("materials");
  const [name, setName] = useState(""),
    [theme, setTheme] = useState(""),
    [query, setQuery] = useState(""),
    [offset, setOffset] = useState(0);
  const [inbox, setInbox] = useState<any>(),
    [inboxState, setInboxState] = useState("unfinished"),
    [inboxOffset, setInboxOffset] = useState(0);
  const [sourceTitle, setSourceTitle] = useState(""),
    [sourceBody, setSourceBody] = useState(""),
    [sourceURL, setSourceURL] = useState(""),
    [sourceKind, setSourceKind] = useState("user"),
    [source, setSource] = useState<any>();
  const [note, setNote] = useState<any>(),
    [dirty, setDirty] = useState(false),
    [history, setHistory] = useState<any[]>([]);
  const [premiseText, setPremiseText] = useState(""),
    [comparison, setComparison] = useState<any>(),
    [forkName, setForkName] = useState(""),
    [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState<any>(),
    [task, setTask] = useState(""),
    [config, setConfig] = useState<ResearchConfig>(),
    [key, setKey] = useState(""),
    [keyConfigured, setKeyConfigured] = useState(false);
  const [jobHistory, setJobHistory] = useState<any>(),
    [jobHistoryOffset, setJobHistoryOffset] = useState(0);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    working = useRef(false),
    noteRequest = useRef(0),
    pendingNoteSave = useRef<any>(undefined),
    alive = useRef(true),
    forkOperation = useRef(crypto.randomUUID()),
    request = useRef(0),
    branchDirty = useRef(false),
    flushDraft = useRef<() => void>(() => {});
  useEffect(
    () => () => {
      alive.current = false;
      generation.current++;
      flushDraft.current();
    },
    [],
  );
  async function refresh() {
    const gen = generation.current;
    const [list, b] = await Promise.all([
      api.call("library.list"),
      api.call("world_branch.get", { project_id: p.projectId }),
    ]);
    if (!alive.current || gen !== generation.current) return;
    setLibraries(list);
    if (!branchDirty.current) setBranch(b);
    setLid((current) => current || b.data.library_id || list[0]?.id || "");
  }
  useEffect(() => {
    generation.current++;
    branchDirty.current = false;
    setBusy(false);
    setLid("");
    setBranch(undefined);
    setNote(undefined);
    setDirty(false);
    setSelected(
      p.nodes
        .filter((n) => !["chapter", "part"].includes(n.kind))
        .map((n) => n.id),
    );
    void refresh().catch((e) => setError(e.message));
  }, [p.projectId]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`novel-library-draft:${p.projectId}`);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (draft.version !== 1) return;
      if (draft.note && typeof draft.note.content === "string") {
        setNote(draft.note);
        setDirty(true);
        setLid(draft.library_id || "");
      }
      if (typeof draft.sourceTitle === "string")
        setSourceTitle(draft.sourceTitle);
      if (typeof draft.sourceBody === "string") setSourceBody(draft.sourceBody);
      if (typeof draft.sourceURL === "string") setSourceURL(draft.sourceURL);
    } catch {
      setError("保存した資料の下書きを読み込めませんでした。");
    }
  }, [p.projectId]);
  useEffect(() => {
    const save = () => {
      try {
        const key = `novel-library-draft:${p.projectId}`;
        if (!dirty && !sourceTitle && !sourceBody && !sourceURL) {
          localStorage.removeItem(key);
          return;
        }
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            library_id: lid,
            note: dirty ? note : undefined,
            sourceTitle,
            sourceBody,
            sourceURL,
          }),
        );
      } catch {
        setError(
          "資料の下書きを一時保存できません。ノートを保存してください。",
        );
      }
    };
    flushDraft.current = save;
    const timer = setTimeout(save, 200);
    return () => clearTimeout(timer);
  }, [p.projectId, lid, note, dirty, sourceTitle, sourceBody, sourceURL]);
  async function refreshCatalog() {
    if (!lid) return;
    const seq = ++request.current,
      gen = generation.current;
    const [result, intake] = await Promise.all([
      api.call("library.catalog", {
        library_id: lid,
        query,
        offset,
      }),
      api.call("library.inbox.list", {
        library_id: lid,
        state: inboxState,
        offset: inboxOffset,
      }),
    ]);
    if (
      alive.current &&
      seq === request.current &&
      gen === generation.current
    ) {
      setCatalog(result);
      setInbox(intake);
    }
  }
  useEffect(() => {
    setCatalog(undefined);
    const timer = setTimeout(
      () => void refreshCatalog().catch((e) => setError(e.message)),
      200,
    );
    return () => {
      clearTimeout(timer);
      request.current++;
    };
  }, [lid, query, offset, inboxState, inboxOffset]);
  useEffect(
    () =>
      api.onEvent(({ event, data }: any) => {
        if (event === "library.changed" && data.library_id === lid)
          void refreshCatalog().catch((e) => setError(e.message));
        if (event === "world_branch.changed" && data.project_id === p.projectId)
          void refresh().catch((e) => setError(e.message));
        if (event === "research.runtime.error") setError(data.message);
      }),
    [lid, p.projectId, query, offset, inboxState, inboxOffset],
  );
  useEffect(() => {
    if (!lid) return;
    let current = true;
    const read = async () => {
      const [s, k] = await Promise.all([
        api.system("research_job.status", { library_id: lid }),
        api.system("research.search_key.status"),
      ]);
      if (current) {
        setStatus(s);
        setConfig((c) => c || s.config);
        setKeyConfigured(k.configured);
      }
    };
    setConfig(undefined);
    void read().catch((e) => current && setError(e.message));
    const timer = setInterval(
      () => void read().catch((e) => current && setError(e.message)),
      2500,
    );
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [lid]);
  async function work(fn: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    const gen = generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      if (gen === generation.current) await refresh();
    } catch (e: any) {
      if (gen === generation.current) setError(e.message || String(e));
    } finally {
      working.current = false;
      if (alive.current && gen === generation.current) setBusy(false);
    }
  }
  function discard() {
    return (
      !dirty || window.confirm("編集中の資料ノートを保存せずに移動しますか？")
    );
  }
  function chooseLibrary(value: string) {
    if (!discard()) return;
    generation.current++;
    setBusy(false);
    setLid(value);
    setNote(undefined);
    setDirty(false);
    setSource(undefined);
    setHistory([]);
    setComparison(undefined);
    setOffset(0);
    setInboxOffset(0);
    setInbox(undefined);
    setJobHistory(undefined);
    setJobHistoryOffset(0);
    setQuery("");
  }
  async function openNote(id: string) {
    if (!discard()) return;
    const gen = generation.current;
    const token = ++noteRequest.current;
    const result = await api.call("library.note.read", {
      library_id: lid,
      note_id: id,
    });
    if (
      !alive.current ||
      gen !== generation.current ||
      token !== noteRequest.current
    )
      return;
    const parts = result.data.path.slice(6).split("/");
    parts.pop();
    setNote({
      ...result.data,
      note_id: id,
      revision: result.revision,
      folder: parts.join("/"),
    });
    setSource(undefined);
    setDirty(false);
    setHistory([]);
    setPremiseText(result.data.content.slice(0, 8192));
  }
  async function openSource(id: string) {
    if (!discard()) return;
    const gen = generation.current;
    const token = ++noteRequest.current;
    const s = await api.call("library.source.read", {
      library_id: lid,
      source_id: id,
    });
    if (
      !alive.current ||
      gen !== generation.current ||
      token !== noteRequest.current
    )
      return;
    setSource(s);
    setNote(undefined);
    setDirty(false);
  }
  function editNote(key: string, value: any) {
    setNote((n: any) => ({ ...n, [key]: value }));
    setDirty(true);
  }
  async function saveNote() {
    const gen = generation.current;
    const payload = {
      library_id: lid,
      note_id: note.note_id,
      operation_id: crypto.randomUUID(),
      revision: note.revision,
      title: note.title,
      content: note.content,
      folder: note.folder,
      tags: note.tags,
      nature: note.nature,
      sources: note.sources,
      links: note.links || [],
    };
    let request = pendingNoteSave.current;
    if (
      !request ||
      request.library_id !== lid ||
      request.note_id !== note.note_id ||
      request.revision !== note.revision
    )
      request = payload;
    pendingNoteSave.current = request;
    let saved = await api.call("library.note.write", request);
    pendingNoteSave.current = undefined;
    if (!alive.current || gen !== generation.current) return;
    const newer = Object.keys(payload).some(
      (key) =>
        !["operation_id", "revision"].includes(key) &&
        JSON.stringify(request[key]) !==
          JSON.stringify(payload[key as keyof typeof payload]),
    );
    if (newer) {
      pendingNoteSave.current = { ...payload, revision: saved.revision };
      saved = await api.call("library.note.write", pendingNoteSave.current);
      pendingNoteSave.current = undefined;
      if (!alive.current || gen !== generation.current) return;
    }
    setNote((n: any) => ({ ...n, ...saved.data, revision: saved.revision }));
    setDirty(false);
    setNotice("資料ノートを保存しました。");
    await refreshCatalog();
  }
  function editBranch(data: any) {
    branchDirty.current = true;
    setBranch(data);
  }
  async function saveBranch(data: any) {
    const gen = generation.current;
    const b = await api.call("world_branch.save", {
      project_id: p.projectId,
      revision: branch.revision,
      data,
    });
    if (!alive.current || gen !== generation.current)
      throw Error(
        "STALE: 保存先の作品または資料庫が変わりました。現在の前提を確認してください",
      );
    branchDirty.current = false;
    setBranch(b);
    return b;
  }
  async function adopt(kind: string) {
    if (branch?.data.library_id !== lid)
      throw Error("先に、この資料庫を作品へ紐付けてください。");
    if (!premiseText.trim())
      throw Error("この作品で使う前提を入力してください。");
    if (dirty) throw Error("資料ノートを保存してから採用してください。");
    const premise: any = { id: crypto.randomUUID(), text: premiseText, kind };
    if (note) {
      premise.note_id = note.note_id;
      premise.source_revision = note.revision;
    }
    await saveBranch({
      ...branch.data,
      premises: [...branch.data.premises, premise],
    });
    setNotice("この作品の前提へ追加しました。資料庫は変更していません。");
  }
  async function startResearch() {
    const connection = p.aiConnection || config!.connection;
    const c = { ...config!, connection, enabled: true };
    await api.system("research_job.configure", { library_id: lid, config: c });
    setConfig(c);
    if (task.trim())
      await api.system("research_job.start", {
        library_id: lid,
        task,
        ...(branch?.data.library_id === lid ? { project_id: p.projectId } : {}),
      });
    setStatus(await api.system("research_job.status", { library_id: lid }));
    setNotice("自律調査を開始しました。執筆を続けられます。");
  }
  return (
    <section className="library-panel" aria-label="資料庫と世界観">
      <GuideButton
        section={tab === "premises" ? "11" : tab === "research" ? "12" : "10"}
        label="資料庫のこの画面の使い方"
      />
      <p className="muted">
        原作資料や解釈を集め、作品ごとの前提を選んで書けます。資料の追加で採用設定は変わりません。
      </p>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <fieldset disabled={busy}>
        <label>
          資料庫
          <select value={lid} onChange={(e) => chooseLibrary(e.target.value)}>
            <option value="">資料庫を選択</option>
            {libraries.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <details open={!libraries.length}>
          <summary>原作世界の資料庫を作る</summary>
          <label>
            資料庫名
            <input
              value={name}
              maxLength={500}
              onChange={(e) => setName(e.target.value)}
              placeholder="原作名・世界の名前"
            />
          </label>
          <label>
            調査の関心・書きたい題材
            <textarea
              value={theme}
              maxLength={2000}
              onChange={(e) => setTheme(e.target.value)}
            />
          </label>
          <button
            disabled={!name.trim()}
            onClick={() =>
              void work(async () => {
                const l = await api.call("library.create", { name, theme });
                setName("");
                await refresh();
                chooseLibrary(l.id);
                setNotice("資料庫を作成しました。");
              })
            }
          >
            資料庫を作成
          </button>
        </details>
        {lid && (
          <>
            <nav aria-label="資料庫の表示" className="library-tabs">
              {[
                ["materials", "関連資料"],
                ["premises", "この作品の前提"],
                ["research", "調査状況"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={tab === id}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </nav>
            {branch?.data.library_id !== lid && (
              <div className="library-attachment">
                <p>現在の資料庫は、まだこの作品に紐付いていません。</p>
                <button
                  onClick={() =>
                    void work(async () => {
                      if (
                        branch.data.library_id &&
                        branch.data.premises.length &&
                        !window.confirm(
                          "資料庫を切り替え、この作品の採用設定を空にしますか？",
                        )
                      )
                        return;
                      await saveBranch({
                        ...branch.data,
                        library_id: lid,
                        premises:
                          branch.data.library_id === lid
                            ? branch.data.premises
                            : [],
                      });
                      setNotice("この作品に資料庫を紐付けました。");
                    })
                  }
                >
                  この作品で使う
                </button>
              </div>
            )}
            {tab === "materials" && (
              <>
                <details>
                  <summary>資料を投入する</summary>
                  <label>
                    情報源の種類
                    <select
                      value={sourceKind}
                      onChange={(e) => setSourceKind(e.target.value)}
                    >
                      {Object.entries(sourceKinds).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    資料の題名
                    <input
                      value={sourceTitle}
                      maxLength={500}
                      onChange={(e) => setSourceTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    資料の本文
                    <textarea
                      value={sourceBody}
                      maxLength={500000}
                      onChange={(e) => setSourceBody(e.target.value)}
                      placeholder="設定メモや原作の抜粋を貼り付け"
                    />
                  </label>
                  <button
                    disabled={!sourceTitle.trim() || !sourceBody.trim()}
                    onClick={() =>
                      void work(async () => {
                        await api.call("library.ingest", {
                          library_id: lid,
                          id: crypto.randomUUID(),
                          title: sourceTitle,
                          content: sourceBody,
                          source_kind: sourceKind,
                          url: sourceURL,
                        });
                        setSourceTitle("");
                        setSourceBody("");
                        setNotice("取得時点の資料として保存しました。");
                        await refreshCatalog();
                      })
                    }
                  >
                    テキストを資料庫へ追加
                  </button>
                  <label>
                    資料のURL
                    <input
                      value={sourceURL}
                      maxLength={4096}
                      onChange={(e) => setSourceURL(e.target.value)}
                      placeholder="https://…"
                    />
                  </label>
                  <button
                    disabled={!sourceURL.trim()}
                    onClick={() =>
                      void work(async () => {
                        await api.system("library.fetch", {
                          library_id: lid,
                          url: sourceURL,
                          source_kind: sourceKind,
                        });
                        setNotice("Web資料を保存しました。");
                        await refreshCatalog();
                      })
                    }
                  >
                    URLから資料を取得
                  </button>
                  <button
                    onClick={() =>
                      void work(async () => {
                        const result = await api.system("library.import", {
                          library_id: lid,
                          source_kind: sourceKind,
                        });
                        setNotice(
                          result.cancelled
                            ? "取り込みを取り消しました。"
                            : `${result.sources.length}件の資料を追加しました。${result.failures?.length ? `${result.failures.length}件は投入箱から確認・再開できます。` : ""}`,
                        );
                        await refreshCatalog();
                      })
                    }
                  >
                    ファイルを取り込む（TXT・MD・DOCX）
                  </button>
                </details>
                <details>
                  <summary>
                    投入箱・取り込みの履歴{" "}
                    {inbox?.total ? `(${inbox.total}件)` : ""}
                  </summary>
                  <p className="muted">
                    途中で終了した取り込みは、次回起動時に続きから処理します。失敗した資料はここから再開できます。
                  </p>
                  <label>
                    投入箱の表示
                    <select
                      value={inboxState}
                      onChange={(e) => {
                        setInboxState(e.target.value);
                        setInboxOffset(0);
                      }}
                    >
                      <option value="unfinished">待機・失敗</option>
                      <option value="all">投入履歴すべて</option>
                    </select>
                  </label>
                  {inbox?.items.map((item: any) => (
                    <article key={item.id}>
                      <strong>{item.title}</strong>
                      <p>
                        {item.state === "done"
                          ? "取り込み済み"
                          : item.state === "failed"
                            ? "取り込みに失敗"
                            : "取り込み待ち・処理中"}
                      </p>
                      {item.error && <p>{item.error}</p>}
                      {item.state !== "done" && (
                        <button
                          onClick={() =>
                            void work(async () => {
                              await api.system("library.inbox.retry", {
                                library_id: lid,
                                id: item.id,
                              });
                              await refreshCatalog();
                            })
                          }
                        >
                          この取り込みを再開
                        </button>
                      )}
                      {item.source_id && (
                        <button
                          onClick={() =>
                            void work(() => openSource(item.source_id))
                          }
                        >
                          取得した資料を開く：{item.title}
                        </button>
                      )}
                    </article>
                  ))}
                  <button
                    disabled={!inboxOffset}
                    onClick={() =>
                      setInboxOffset(Math.max(0, inboxOffset - 50))
                    }
                  >
                    前の投入履歴
                  </button>
                  <button
                    disabled={!inbox?.next_offset}
                    onClick={() => setInboxOffset(inbox.next_offset)}
                  >
                    次の投入履歴
                  </button>
                </details>
                <label>
                  資料の検索
                  <input
                    value={query}
                    maxLength={500}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setOffset(0);
                    }}
                    placeholder="人物・場所・設定・タグ"
                  />
                </label>
                <div className="library-catalog">
                  <div>
                    <h3>整理済みノート</h3>
                    <button
                      onClick={() => {
                        if (!discard()) return;
                        setNote({
                          note_id: crypto.randomUUID(),
                          revision: "",
                          title: "新しいノート",
                          content: "",
                          folder: "未分類",
                          tags: [],
                          nature: "original",
                          sources: [],
                          links: [],
                        });
                        setSource(undefined);
                        setDirty(true);
                      }}
                    >
                      ノートを作成
                    </button>
                    {catalog?.notes.map((n: any) => (
                      <button
                        className="library-result"
                        key={n.id}
                        onClick={() => void work(() => openNote(n.id))}
                      >
                        <strong>{n.title}</strong>
                        <small>
                          {n.path.slice(6)} · {natures[n.nature]} ·{" "}
                          {n.tags.join(" / ")}
                        </small>
                      </button>
                    ))}
                    {catalog && !catalog.notes.length && (
                      <p className="muted">
                        ノートはまだありません。資料を投入して整理Piを動かすか、自分で作成できます。
                      </p>
                    )}
                  </div>
                  <div>
                    <h3>取得時点の原資料</h3>
                    {catalog?.sources.map((s: any) => (
                      <button
                        className="library-result"
                        key={s.id}
                        onClick={() => void work(() => openSource(s.id))}
                      >
                        <strong>{s.title}</strong>
                        <small>{sourceKinds[s.source_kind]}</small>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="library-pagination">
                  <button
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - 50))}
                  >
                    前の資料
                  </button>
                  <span>{offset + 1}件目から</span>
                  <button
                    disabled={
                      !catalog ||
                      offset + 50 >=
                        Math.max(catalog.total, catalog.source_total)
                    }
                    onClick={() => setOffset(offset + 50)}
                  >
                    次の資料
                  </button>
                </div>
                {source && (
                  <article className="library-source">
                    <h3>{source.title}</h3>
                    <p>
                      {sourceKinds[source.source_kind]} ·{" "}
                      {new Date(Number(source.retrieved_at)).toLocaleString()}
                    </p>
                    <p className="muted">
                      保存した原資料。整理ノートは別に編集します。
                    </p>
                    {source.url && (
                      <button
                        onClick={() =>
                          void work(async () => {
                            await api.system("research.browser.open", {
                              project_id: p.projectId,
                              url: source.url,
                            });
                          })
                        }
                      >
                        出典のページを開く
                      </button>
                    )}
                    <pre>{source.content}</pre>
                    <button
                      onClick={() => {
                        setNote({
                          note_id: crypto.randomUUID(),
                          revision: "",
                          title: source.title,
                          content: source.content,
                          folder: "未分類",
                          tags: [],
                          nature: "statement",
                          sources: [source.id],
                          links: [],
                        });
                        setSource(undefined);
                        setDirty(true);
                      }}
                    >
                      この資料からノートを作る
                    </button>
                  </article>
                )}
                {note && (
                  <article
                    className="library-note"
                    aria-label="資料ノートの編集"
                  >
                    <label>
                      ノート名
                      <input
                        value={note.title}
                        maxLength={500}
                        onChange={(e) => editNote("title", e.target.value)}
                      />
                    </label>
                    <label>
                      分類フォルダー
                      <input
                        value={note.folder}
                        maxLength={256}
                        onChange={(e) => editNote("folder", e.target.value)}
                        placeholder="人物/主人公"
                      />
                    </label>
                    <label>
                      タグ（カンマ区切り）
                      <input
                        value={note.tags.join(", ")}
                        maxLength={2000}
                        onChange={(e) =>
                          editNote(
                            "tags",
                            e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          )
                        }
                      />
                    </label>
                    <label>
                      情報の性質
                      <select
                        value={note.nature}
                        onChange={(e) => editNote("nature", e.target.value)}
                      >
                        {Object.entries(natures).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      ノート本文
                      <textarea
                        className="library-note-body"
                        value={note.content}
                        maxLength={500000}
                        onChange={(e) => editNote("content", e.target.value)}
                      />
                    </label>
                    <details>
                      <summary>出典と相互参照</summary>
                      <p>出典を選ぶと、取得時点の資料へ戻れます。</p>
                      {catalog?.sources.map((s: any) => (
                        <label key={s.id}>
                          <input
                            type="checkbox"
                            checked={note.sources.includes(s.id)}
                            onChange={(e) =>
                              editNote(
                                "sources",
                                e.target.checked
                                  ? [...note.sources, s.id]
                                  : note.sources.filter(
                                      (id: string) => id !== s.id,
                                    ),
                              )
                            }
                          />
                          {s.title}
                        </label>
                      ))}
                      <label>
                        参照ノートID（カンマ区切り）
                        <input
                          value={(note.links || []).join(", ")}
                          onChange={(e) =>
                            editNote(
                              "links",
                              e.target.value
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            )
                          }
                        />
                      </label>
                      {note.links?.map((id: string) => (
                        <button
                          key={id}
                          onClick={() => void work(() => openNote(id))}
                        >
                          参照ノートを開く {id.slice(0, 8)}
                        </button>
                      ))}
                    </details>
                    <button
                      disabled={!dirty || !note.title.trim()}
                      onClick={() => void work(saveNote)}
                    >
                      ノートを保存
                    </button>
                    <span>{dirty ? "未保存の変更があります" : "保存済み"}</span>
                    {note.revision && (
                      <>
                        <button
                          onClick={() =>
                            void work(async () =>
                              setHistory(
                                await api.call("library.note.history", {
                                  library_id: lid,
                                  note_id: note.note_id,
                                }),
                              ),
                            )
                          }
                        >
                          ノートの履歴
                        </button>
                        {history.map((h) => (
                          <div key={h.revision}>
                            <span>
                              {new Date(Number(h.updated_at)).toLocaleString()}{" "}
                              {h.title}
                            </span>
                            <button
                              onClick={() =>
                                void work(async () => {
                                  if (!discard()) return;
                                  await api.call("library.note.restore", {
                                    library_id: lid,
                                    note_id: note.note_id,
                                    revision: note.revision,
                                    snapshot_revision: h.revision,
                                  });
                                  setDirty(false);
                                  await openNote(note.note_id);
                                  setNotice("資料ノートを復元しました。");
                                })
                              }
                            >
                              この版を復元
                            </button>
                          </div>
                        ))}
                      </>
                    )}
                  </article>
                )}
                <label>
                  この作品で使う前提
                  <textarea
                    value={premiseText}
                    maxLength={8192}
                    onChange={(e) => setPremiseText(e.target.value)}
                    placeholder="例：この短編では二人は幼なじみ"
                  />
                </label>
                {Object.entries(premiseKinds).map(([kind, label]) => (
                  <button
                    key={kind}
                    disabled={
                      !premiseText.trim() ||
                      branch?.data.library_id !== lid ||
                      dirty
                    }
                    onClick={() => void work(() => adopt(kind))}
                  >
                    {label}として追加
                  </button>
                ))}
              </>
            )}
            {tab === "premises" && branch && (
              <>
                <label>
                  世界観の分岐
                  <select
                    value={branch.data.mode}
                    onChange={(e) =>
                      editBranch({
                        ...branch,
                        data: { ...branch.data, mode: e.target.value },
                      })
                    }
                  >
                    {Object.entries(modes).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  分岐点・舞台の置き換え
                  <textarea
                    value={branch.data.boundary}
                    maxLength={4096}
                    onChange={(e) =>
                      editBranch({
                        ...branch,
                        data: { ...branch.data, boundary: e.target.value },
                      })
                    }
                  />
                </label>
                <p className="muted">
                  採用設定は固定した資料の版に基づきます。新しい資料や別作品の変更では更新されません。
                </p>
                {branch.data.premises.map((r: any) => (
                  <div className="library-premise" key={r.id}>
                    <strong>{premiseKinds[r.kind]}</strong>
                    {r.note_id && (
                      <small>
                        採用資料の固定版：{r.source_revision?.slice(0, 12)}
                        （資料庫の更新とは別です）
                      </small>
                    )}
                    <textarea
                      aria-label={`${premiseKinds[r.kind]}の内容`}
                      value={r.text}
                      maxLength={8192}
                      onChange={(e) =>
                        editBranch({
                          ...branch,
                          data: {
                            ...branch.data,
                            premises: branch.data.premises.map((x: any) =>
                              x.id === r.id
                                ? { ...x, text: e.target.value }
                                : x,
                            ),
                          },
                        })
                      }
                    />
                    {r.snapshot && (
                      <details>
                        <summary>採用時の資料：{r.snapshot.title}</summary>
                        <pre>{r.snapshot.content}</pre>
                      </details>
                    )}
                    <button
                      onClick={() =>
                        editBranch({
                          ...branch,
                          data: {
                            ...branch.data,
                            premises: branch.data.premises.filter(
                              (x: any) => x.id !== r.id,
                            ),
                          },
                        })
                      }
                    >
                      この前提を外す
                    </button>
                  </div>
                ))}
                <button
                  disabled={branch.data.library_id !== lid}
                  onClick={() =>
                    void work(async () => {
                      await saveBranch(branch.data);
                      setNotice("作品の前提を保存しました。");
                    })
                  }
                >
                  作品の前提を保存
                </button>
                <button
                  onClick={() =>
                    void work(async () =>
                      setComparison(
                        await api.call("world_branch.compare", {
                          project_id: p.projectId,
                        }),
                      ),
                    )
                  }
                >
                  資料の更新と比較
                </button>
                {comparison?.items.map((r: any) => (
                  <div key={r.id}>
                    <p>
                      {r.before.title}：
                      {r.unavailable
                        ? "参照先を確認してください"
                        : r.changed
                          ? "資料に新しい版があります"
                          : "採用時と同じ版です"}
                    </p>
                    {r.changed && (
                      <details>
                        <summary>固定版と現在版を見る</summary>
                        <h4>固定した版</h4>
                        <small>
                          {comparison.branch.data.premises
                            .find((x: any) => x.id === r.id)
                            ?.source_revision?.slice(0, 12)}
                        </small>
                        <pre>{r.before.content}</pre>
                        <h4>現在の版</h4>
                        <small>
                          {r.current.revision.slice(0, 12)}
                          （採用するまで作品の固定版は変わりません）
                        </small>
                        <pre>{r.current.data.content}</pre>
                        <button
                          onClick={() =>
                            void work(async () => {
                              const data = {
                                ...branch.data,
                                premises: branch.data.premises.map((x: any) =>
                                  x.id === r.id
                                    ? {
                                        ...x,
                                        source_revision: r.current.revision,
                                      }
                                    : x,
                                ),
                              };
                              await saveBranch(data);
                              setComparison(
                                await api.call("world_branch.compare", {
                                  project_id: p.projectId,
                                }),
                              );
                              setNotice(
                                "選んだ資料の版を更新しました。作品の前提文は保持しています。",
                              );
                            })
                          }
                        >
                          この資料の現在版を採用
                        </button>
                      </details>
                    )}
                  </div>
                ))}
                <button
                  onClick={() =>
                    void work(async () => {
                      const b = await saveBranch(branch.data);
                      const n = await api.call("world_branch.setting", {
                        project_id: p.projectId,
                        revision: b.revision,
                      });
                      p.open(n.id);
                      setNotice(
                        "作品の設定文書を追加しました。場面の設定や「設定変更の影響」で参照できます。",
                      );
                    })
                  }
                >
                  採用設定を作品の設定文書へ追加
                </button>
                <details>
                  <summary>この短編から別案を分岐する</summary>
                  <label>
                    新しい短編名
                    <input
                      value={forkName}
                      maxLength={500}
                      onChange={(e) => {
                        setForkName(e.target.value);
                        forkOperation.current = crypto.randomUUID();
                      }}
                    />
                  </label>
                  <p>
                    複製する原稿と資料を選択してください。原稿や場面カードが参照する人物・文書も選びます。元の作品は保持します。
                  </p>
                  {p.nodes
                    .filter((n) => !["chapter", "part"].includes(n.kind))
                    .map((n) => (
                      <label key={n.id}>
                        <input
                          type="checkbox"
                          checked={selected.includes(n.id)}
                          onChange={(e) => {
                            setSelected(
                              e.target.checked
                                ? [...selected, n.id]
                                : selected.filter((id) => id !== n.id),
                            );
                            forkOperation.current = crypto.randomUUID();
                          }}
                        />
                        {n.title}
                      </label>
                    ))}
                  <button
                    disabled={!forkName.trim()}
                    onClick={() =>
                      void work(async () => {
                        if (!(await p.save()))
                          throw Error("原稿を保存してから分岐してください。");
                        const b = await saveBranch(branch.data);
                        const created = await api.call("world_branch.fork", {
                          project_id: p.projectId,
                          operation_id: forkOperation.current,
                          revision: b.revision,
                          name: forkName,
                          node_ids: selected,
                        });
                        setNotice("独立した短編を作成しました。");
                        if (p.openProject)
                          await p.openProject(created.project_id);
                      })
                    }
                  >
                    別の短編として分岐
                  </button>
                </details>
                {branch.data.parent && (
                  <p className="muted">元作品から分岐した独立した短編です。</p>
                )}
              </>
            )}
            {tab === "research" && (
              <>
                <p>
                  調査Piが収集し、整理Piがタグ・階層・相互参照を整えます。作品に必要な調査の後、世界全体へ広げます。
                </p>
                <label>
                  調べてほしいこと
                  <textarea
                    value={task}
                    maxLength={4000}
                    onChange={(e) => setTask(e.target.value)}
                    placeholder="登場人物の関係や、この舞台の日常を調べる"
                  />
                </label>
                <p>
                  AI接続：
                  {p.aiConnection?.provider ||
                    config?.connection.provider} /{" "}
                  {p.aiConnection?.model || config?.connection.model}
                </p>
                <p className="muted">
                  執筆画面のAI接続を使います。模擬接続は操作確認用で、Web調査や文章の品質を評価できません。
                </p>
                {config && (
                  <>
                    <label>
                      ワークスペース全体の背景モデル呼び出し上限（1時間）
                      <input
                        type="number"
                        min={10}
                        max={10000}
                        value={config.model_calls_per_hour}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            model_calls_per_hour: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      ワークスペース全体のWeb検索上限（1時間）
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={config.searches_per_hour}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            searches_per_hour: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <button onClick={() => void work(startResearch)}>
                      自律調査を開始
                    </button>
                    <button
                      disabled={!status?.config.enabled}
                      onClick={() =>
                        void work(async () => {
                          const s = await api.system("research_job.pause", {
                            library_id: lid,
                          });
                          setStatus(s);
                          setConfig(s.config);
                        })
                      }
                    >
                      自律調査を一時停止
                    </button>
                  </>
                )}
                <details>
                  <summary>
                    Web検索の接続{" "}
                    {keyConfigured ? "（設定済み）" : "（未設定）"}
                  </summary>
                  <p>
                    Brave Search
                    APIキーを設定します。未設定でも手元資料と指定URLの取得は利用できます。
                  </p>
                  <label>
                    検索APIキー
                    <input
                      type="password"
                      value={key}
                      autoComplete="off"
                      maxLength={4096}
                      onChange={(e) => setKey(e.target.value)}
                    />
                  </label>
                  <button
                    onClick={() =>
                      void work(async () => {
                        const s = await api.system("research.search_key.set", {
                          key,
                        });
                        setKeyConfigured(s.configured);
                        setKey("");
                        setNotice(
                          s.configured
                            ? "検索接続を保存しました。"
                            : "検索接続を解除しました。",
                        );
                      })
                    }
                  >
                    検索接続を保存
                  </button>
                </details>
                <p role="status">
                  {status?.config.enabled
                    ? "自律調査が有効です"
                    : "自律調査は停止しています"}{" "}
                  · 実行中 {status?.active.length || 0}件
                </p>
                {status?.usage && (
                  <p className="muted">
                    直近1時間：モデル {status.usage.model_calls} /{" "}
                    {status.usage.limits.model_calls_per_hour}回、Web検索{" "}
                    {status.usage.web_searches} /{" "}
                    {status.usage.limits.searches_per_hour}
                    回。処理中の予約を含みます。
                  </p>
                )}
                {status?.active.map((a: any) => (
                  <p key={a.id}>
                    {roles[a.role]}：モデル {a.progress.turns}回・ツール{" "}
                    {a.progress.tools}回、実行期限まで最大{" "}
                    {Math.max(
                      0,
                      Math.ceil((a.progress.expires_at - Date.now()) / 1000),
                    )}
                    秒
                  </p>
                ))}
                {status?.jobs.map((j: any) => (
                  <details key={j.id} className="library-job">
                    <summary>
                      {roles[j.role]} · {states[j.state]} ·{" "}
                      {j.task.slice(0, 70)}
                    </summary>
                    <p>{j.task}</p>
                    {j.parent_id && (
                      <small>親の調査：{j.parent_id.slice(0, 8)}</small>
                    )}
                    {j.summary && <pre>{j.summary}</pre>}
                    {j.error && <p>{j.error}</p>}
                    <p>
                      モデル {j.turns || 0}回 / ツール {j.tools || 0}回
                    </p>
                    {["waiting", "paused", "failed", "cancelled"].includes(
                      j.state,
                    ) && (
                      <button
                        onClick={() =>
                          void work(async () => {
                            await api.system("research_job.resume", {
                              library_id: lid,
                              id: j.id,
                            });
                            setStatus(
                              await api.system("research_job.status", {
                                library_id: lid,
                              }),
                            );
                          })
                        }
                      >
                        この調査を再開
                      </button>
                    )}
                    {["queued", "running", "waiting"].includes(j.state) && (
                      <button
                        onClick={() =>
                          void work(async () =>
                            setStatus(
                              await api.system("research_job.cancel", {
                                library_id: lid,
                                id: j.id,
                              }),
                            ),
                          )
                        }
                      >
                        この調査を取り消す
                      </button>
                    )}
                  </details>
                ))}
                <button
                  onClick={() =>
                    void work(async () => {
                      setJobHistory(
                        await api.system("research_job.history", {
                          library_id: lid,
                          offset: 0,
                        }),
                      );
                      setJobHistoryOffset(0);
                    })
                  }
                >
                  以前の調査履歴を表示
                </button>
                {jobHistory && (
                  <section aria-label="以前の調査履歴">
                    <p>
                      完了した調査の履歴 {jobHistory.total}
                      件。成果物と会話記録は資料庫に保持しています。
                    </p>
                    {jobHistory.items.map((j: any) => (
                      <details key={j.id}>
                        <summary>
                          {roles[j.role]} · 完了 · {j.task.slice(0, 70)}
                        </summary>
                        <p>{j.task}</p>
                        <pre>{j.summary}</pre>
                        <p>
                          モデル {j.turns || 0}回 / ツール {j.tools || 0}回
                        </p>
                      </details>
                    ))}
                    <button
                      disabled={!jobHistoryOffset}
                      onClick={() =>
                        void work(async () => {
                          const offset = Math.max(0, jobHistoryOffset - 50);
                          setJobHistory(
                            await api.system("research_job.history", {
                              library_id: lid,
                              offset,
                            }),
                          );
                          setJobHistoryOffset(offset);
                        })
                      }
                    >
                      前の調査履歴
                    </button>
                    <button
                      disabled={!jobHistory.next_offset}
                      onClick={() =>
                        void work(async () => {
                          const offset = jobHistory.next_offset;
                          setJobHistory(
                            await api.system("research_job.history", {
                              library_id: lid,
                              offset,
                            }),
                          );
                          setJobHistoryOffset(offset);
                        })
                      }
                    >
                      次の調査履歴
                    </button>
                  </section>
                )}
              </>
            )}
          </>
        )}
      </fieldset>
    </section>
  );
}
