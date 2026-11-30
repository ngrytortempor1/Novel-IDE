import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { guideSections, allGuides, searchGuides } from "./guide-catalog";
import type { GuideRequest } from "./guide-types";

export default function HelpPanel(p: {
  request: GuideRequest;
  keybindings: Record<string, string>;
  ready(value: boolean): void;
  close(): void;
}) {
  const [section, setSection] = useState(p.request.section || "");
  const [query, setQuery] = useState(p.request.query || "");
  const [selected, setSelected] = useState(p.request.guide || "");
  const [visibleCount, setVisibleCount] = useState(40);
  const search = useRef<HTMLInputElement>(null);
  const article = useRef<HTMLElement>(null);
  const reading = allGuides.find((g) => g.id === selected);
  const sectionInfo = guideSections.find((s) => s.id === section);
  const results = useMemo(() => searchGuides(query, section), [query, section]);
  const text = (value: string) =>
    value.replace(
      /\{\{(\w+)\}\}/g,
      (_, key: string) => p.keybindings[key] || "設定画面のショートカット",
    );
  useEffect(() => {
    setSection(p.request.section || "");
    setQuery(p.request.query || "");
    setSelected(p.request.guide || "");
  }, [p.request.section, p.request.query, p.request.guide]);
  useEffect(() => {
    search.current?.focus();
  }, []);
  useEffect(() => {
    p.ready(true);
  }, [p.ready]);
  useEffect(() => {
    setVisibleCount(40);
  }, [query, section]);
  useEffect(() => {
    if (reading) {
      article.current?.focus();
      article.current?.parentElement?.scrollTo({ top: 0 });
    }
  }, [selected]);
  function chooseSection(id: string) {
    setSection(id);
    setSelected("");
    setQuery("");
  }
  return (
    <div className="overlay feature-help-overlay" onMouseDown={p.close}>
      <div
        className="modal feature-help"
        role="dialog"
        aria-modal="true"
        aria-labelledby="feature-help-title"
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-title">
          <h2 id="feature-help-title">使い方・ショートカット</h2>
          <button aria-label="ダイアログを閉じる" onClick={p.close}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="guide-intro">
          原稿・人物・資料をひとつの作品に。説明を読んでも本文の変更やAIへの送信は始まりません。
        </p>
        <label className="guide-search">
          機能名・困りごとで探す
          <input
            ref={search}
            type="search"
            value={query}
            maxLength={200}
            placeholder="例：新しい作品、資料を並べる、文字の大きさ"
            onChange={(e) => {
              setQuery(e.target.value);
              setSection("");
              setSelected("");
            }}
          />
        </label>
        <div className="guide-layout">
          <nav aria-label="ガイドの分類" className="guide-sections">
            <button
              aria-current={
                !section && !reading && selected !== "shortcuts"
                  ? "page"
                  : undefined
              }
              onClick={() => chooseSection("")}
            >
              入門・すべての機能
            </button>
            {guideSections.map((s) => (
              <button
                key={s.id}
                aria-current={
                  (reading?.sectionId || section) === s.id ? "page" : undefined
                }
                onClick={() => chooseSection(s.id)}
              >
                {s.title}
              </button>
            ))}
            <button
              aria-current={selected === "shortcuts" ? "page" : undefined}
              onClick={() => {
                chooseSection("");
                setSelected("shortcuts");
              }}
            >
              現在のショートカット
            </button>
          </nav>
          <section className="guide-main" aria-label="ガイドの内容">
            {reading ? (
              <article
                ref={article}
                tabIndex={-1}
                className="guide-article"
                aria-label={reading.title}
              >
                <button
                  onClick={() => {
                    setSelected("");
                    search.current?.focus();
                  }}
                >
                  一覧へ戻る
                </button>
                <p className="muted">{reading.sectionTitle}</p>
                <h3>{reading.title}</h3>
                <h4>こんなときに使います</h4>
                <p>{text(reading.when)}</p>
                <h4>始める前に</h4>
                <p>{text(reading.before)}</p>
                <h4>開き方</h4>
                <p>{text(reading.entry)}</p>
                <h4>まず一度使ってみる</h4>
                <ol>
                  {reading.steps.map((step, i) => (
                    <li key={i}>{text(step)}</li>
                  ))}
                </ol>
                <h4>結果の見方</h4>
                <p>{text(reading.result)}</p>
                <h4>変更されるもの・戻し方</h4>
                <p>{text(reading.changes)}</p>
                <h4>うまくいかないとき</h4>
                <p>{text(reading.trouble)}</p>
                <h4>次にできること</h4>
                <div className="guide-related">
                  {allGuides
                    .filter(
                      (g) =>
                        g.sectionId === reading.sectionId &&
                        g.id !== reading.id,
                    )
                    .map((g) => (
                      <button key={g.id} onClick={() => setSelected(g.id)}>
                        {g.title}
                      </button>
                    ))}
                </div>
              </article>
            ) : selected === "shortcuts" ? (
              <section aria-label="現在のショートカット">
                <h3>現在のショートカット</h3>
                <dl className="shortcut-list">
                  {Object.entries({
                    quick: "文書を開く",
                    search: "全文検索",
                    palette: "コマンドを検索",
                    save: "保存",
                    focus: "集中モード",
                    snippet: "定型文を挿入",
                    split: "エディタを分割",
                    export: "原稿を書き出す",
                    sidebar: "サイドバーを表示／非表示",
                    bottom: "出力ジョブ・診断ログ",
                    ai: "AIアシスタント",
                    help: "このヘルプ",
                  }).map(([key, label]) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>
                        <kbd>{p.keybindings[key]}</kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
                <p>
                  設定で変更できます。日本語変換中は確定してから操作してください。
                </p>
              </section>
            ) : (
              <>
                {!section && !query && (
                  <section
                    className="guide-start"
                    aria-label="最初の作品の手順"
                  >
                    <h3>まず一度、短い作品を書いてみる</h3>
                    <ol>
                      <li>「新しい作品」で作品名と型を選びます。</li>
                      <li>
                        章・シーンを追加し、本文を書いて保存済みの表示を確認します。
                      </li>
                      <li>
                        「出力」で対象を選び、PDFなどの生成物を確認します。
                      </li>
                    </ol>
                    <p>
                      編集と保存、同梱ツールによる通常の書き出しはオフラインで使えます。ダイアログはEscで閉じ、Tabで操作できます。
                    </p>
                    <nav
                      className="guide-related"
                      aria-label="やりたいことから探す"
                    >
                      {guideSections.map((s) => (
                        <button key={s.id} onClick={() => chooseSection(s.id)}>
                          {s.purpose}
                        </button>
                      ))}
                    </nav>
                  </section>
                )}
                <h3>
                  {sectionInfo?.purpose ||
                    (query ? "検索結果" : "やりたいことから機能を選ぶ")}
                </h3>
                <p role="status">
                  {results.length}件の説明{query ? `：「${query}」` : ""}
                </p>
                {!results.length && (
                  <p>
                    該当する説明がありません。短い言葉に変えるか、分類から選んでください。
                  </p>
                )}
                <div className="guide-results">
                  {results.slice(0, visibleCount).map((g) => (
                    <button key={g.id} onClick={() => setSelected(g.id)}>
                      <strong>{g.title}</strong>
                      <span>{g.when}</span>
                    </button>
                  ))}
                </div>
                {results.length > visibleCount && (
                  <button onClick={() => setVisibleCount((n) => n + 40)}>
                    続きを表示（残り{results.length - visibleCount}件）
                  </button>
                )}
              </>
            )}
          </section>
        </div>
        <div className="guide-footer">
          <button onClick={p.close}>説明を閉じて作業に戻る</button>
          <span>Escでも戻れます。入力内容は元の画面に残ります。</span>
        </div>
      </div>
    </div>
  );
}
