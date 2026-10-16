import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { GuideButton } from "./guide-button";
import { ResearchResumePanel } from "./research-resume-panel";
type Props = {
  projectId: string;
  initialURL?: string;
  navigationKey?: number;
  hidden: boolean;
  inactive?: boolean;
  close: () => void;
};
export function ResearchBrowserPanel(p: Props) {
  const [url, setUrl] = useState("https://www.aozora.gr.jp/"),
    [state, setState] = useState<any>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [capture, setCapture] = useState<any>(),
    [html, setHTML] = useState(""),
    [find, setFind] = useState(""),
    [persistent, setPersistent] = useState(false),
    [tasks, setTasks] = useState<any[]>([]),
    [nextTask, setNextTask] = useState(""),
    [closeConfirm, setCloseConfirm] = useState(false);
  const box = useRef<HTMLDivElement>(null),
    current = useRef<any>(undefined),
    alive = useRef(true),
    hidden = useRef(p.hidden);
  current.current = state;
  hidden.current = p.hidden;
  const params = (s = state) => ({
    project_id: p.projectId,
    tab_id: s?.id,
    generation: s?.generation,
  });
  const api = window.novel;
  useEffect(() => {
    if (!p.initialURL) return;
    setUrl(p.initialURL);
    void api
      .system("research.browser.list", { project_id: p.projectId })
      .then(async (rows) => {
        if (!alive.current) return;
        const existing = rows?.[0];
        const next = existing
          ? await api.system("research.browser.navigate", {
              project_id: p.projectId,
              tab_id: existing.id,
              generation: existing.generation,
              url: p.initialURL,
            })
          : await api.system("research.browser.open", {
              project_id: p.projectId,
              url: p.initialURL,
            });
        if (alive.current && next?.id) setState(next);
      })
      .catch((e) => {
        if (alive.current) setError(e.message);
      });
  }, [p.projectId, p.initialURL, p.navigationKey]);
  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      if (alive.current) setError(e.message || String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  useEffect(() => {
    void api
      .call("writing_task.list", { project_id: p.projectId })
      .then((rows) => {
        if (alive.current)
          setTasks(
            rows.filter((t: any) => !["done", "cancelled"].includes(t.state)),
          );
      })
      .catch((e) => {
        if (alive.current) setError(e.message);
      });
    void api
      .system("research.browser.list", { project_id: p.projectId })
      .then((rows) => {
        if (alive.current && rows?.[0]) {
          setState(rows[0]);
          setUrl(rows[0].url);
        }
      })
      .catch((e) => setError(e.message));
    const unsubscribe = api.onEvent(({ event, data }: any) => {
      if (
        event === "research.browser.state" &&
        (!current.current || data.id === current.current.id) &&
        data.project_id === p.projectId
      ) {
        if (data.generation !== current.current?.generation) {
          setCapture(undefined);
          setHTML("");
        }
        setState(data);
        setUrl(data.url || url);
      }
      if (
        event === "research.browser.closed" &&
        data.tab_id === current.current?.id
      ) {
        setState(undefined);
        p.close();
      }
    });
    return () => {
      alive.current = false;
      unsubscribe();
      void api.system("research.browser.hide");
      const s = current.current;
      if (s)
        void api.system("research.browser.close", params(s)).catch(() => {});
    };
  }, [p.projectId]);
  useLayoutEffect(() => {
    let disposed = false;
    const update = () => {
      if (hidden.current) void api.system("research.browser.hide");
      if (disposed || !box.current || !current.current) return;
      const rect = box.current.getBoundingClientRect();
      void api
        .system("research.browser.bounds", {
          ...params(current.current),
          bounds: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
          visible: !hidden.current && !capture && !closeConfirm,
        })
        .catch(() => {});
    };
    const observer = new ResizeObserver(update);
    if (box.current) observer.observe(box.current);
    window.addEventListener("resize", update);
    update();
    return () => {
      disposed = true;
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [state?.id, state?.generation, p.hidden, capture, closeConfirm]);
  const act = (action: string, extra: any = {}) =>
    work(async () => {
      const s = await api.system("research.browser." + action, {
        ...params(),
        ...extra,
      });
      if (s?.id && alive.current) setState(s);
    });
  return (
    <aside
      className="research-browser-panel"
      aria-label="内蔵資料ブラウザー"
      style={p.inactive ? { display: "none" } : undefined}
    >
      <div className="panel-heading">
        <strong>Web資料</strong>
        <GuideButton section="09" label="Web資料の使い方" />
        <button
          aria-label="資料ブラウザーを閉じる"
          onClick={() => {
            if (state?.pinned?.includes("edited_form")) {
              setCloseConfirm(true);
              return;
            }
            if (state) void act("close");
            else p.close();
          }}
        >
          ×
        </button>
      </div>
      <form
        className="research-address"
        onSubmit={(e) => {
          e.preventDefault();
          void work(async () => {
            if (state) {
              await api.system("research.browser.navigate", {
                ...params(),
                url,
              });
            } else {
              const s = await api.system("research.browser.open", {
                project_id: p.projectId,
                url,
                persistent,
              });
              if (alive.current) setState(s);
            }
          });
        }}
      >
        <label>
          資料URL
          <input
            value={url}
            maxLength={4096}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <button disabled={busy}>開く</button>
      </form>
      {!state && (
        <label className="research-profile">
          <input
            type="checkbox"
            checked={persistent}
            onChange={(e) => setPersistent(e.target.checked)}
          />
          資料専用のログイン情報を次回も保持する
        </label>
      )}
      {state && (
        <>
          <div className="research-controls">
            <button
              disabled={!state.canGoBack || busy}
              onClick={() => act("back")}
            >
              戻る
            </button>
            <button
              disabled={!state.canGoForward || busy}
              onClick={() => act("forward")}
            >
              進む
            </button>
            <button onClick={() => act(state.loading ? "stop" : "reload")}>
              {state.loading ? "停止" : "再読込"}
            </button>
            <button onClick={() => act("external")}>外部で開く</button>
            <button
              disabled={busy || state.loading}
              onClick={() =>
                work(async () => {
                  const c = await api.system(
                    "research.browser.capture",
                    params(),
                  );
                  if (alive.current) {
                    setCapture(c.capture);
                    setHTML("");
                  }
                })
              }
            >
              選択を引用
            </button>
            <button
              disabled={busy || state.loading}
              onClick={() =>
                work(async () => {
                  const c = await api.system(
                    "research.browser.reader",
                    params(),
                  );
                  if (alive.current) {
                    setCapture(c.capture);
                    setHTML(c.reader?.html || "");
                  }
                })
              }
            >
              本文を読みやすく表示
            </button>
            <button
              aria-pressed={state.pinned.includes("author")}
              onClick={() =>
                act("pin", {
                  reason: "author",
                  pinned: !state.pinned.includes("author"),
                })
              }
            >
              保持
            </button>
          </div>
          <form
            className="research-find"
            onSubmit={(e) => {
              e.preventDefault();
              void act("find", { query: find });
            }}
          >
            <label>
              ページ内検索
              <input
                value={find}
                maxLength={256}
                onChange={(e) => setFind(e.target.value)}
              />
            </label>
            <button disabled={!find}>検索</button>
          </form>
          <small className="research-status">
            {state.title} · {state.loading ? "読込中" : state.url}
          </small>
        </>
      )}
      {(error || state?.error) && (
        <p role="alert" className="writing-error">
          {error || state.error}
        </p>
      )}
      {closeConfirm && (
        <section className="research-confirm">
          <p>資料ページに入力した内容があります。破棄して閉じますか？</p>
          <button onClick={() => setCloseConfirm(false)}>資料に戻る</button>
          <button onClick={() => act("close", { discard_form: true })}>
            入力を破棄して閉じる
          </button>
        </section>
      )}
      {capture && (
        <section className="research-confirm">
          <h3>取り込みを確認</h3>
          <strong>{capture.title}</strong>
          <p>{capture.url}</p>
          <time>{new Date(capture.retrieved_at).toLocaleString("ja-JP")}</time>
          <p className="muted">
            資料として保存します。原稿への挿入とAIへの送信は行いません。
          </p>
          {html ? (
            <iframe
              title="Reader本文"
              sandbox=""
              srcDoc={
                '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><style>body{font-family:serif;line-height:1.9;padding:16px;color:#222;background:#fff;overflow-wrap:anywhere}a{pointer-events:none}</style>' +
                DOMPurify.sanitize(html)
              }
            />
          ) : (
            <blockquote>{capture.quote}</blockquote>
          )}
          {capture.quote_truncated && (
            <p>
              引用表示は保存記事の冒頭64
              KiBまでです。記事本文は別の資料ファイルに保存します。
            </p>
          )}
          <button
            disabled={busy}
            onClick={() =>
              work(async () => {
                const r = await api.call("research.get", {
                  project_id: p.projectId,
                });
                await api.system("research.browser.clip", {
                  ...params(),
                  capture_id: capture.id,
                  research_revision: r._revision,
                });
                setCapture(undefined);
                setHTML("");
              })
            }
          >
            出典付きで資料に保存
          </button>
          <label>
            次に使う工程
            <select
              value={nextTask}
              onChange={(e) => setNextTask(e.target.value)}
            >
              <option value="">作品の取材として保存</option>
              {tasks.map((task) => (
                <option value={task.id} key={task.id}>
                  {String(task.goal ?? task.id).slice(0, 100)}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy}
            onClick={() =>
              void work(async () => {
                const research = await api.call("research.get", {
                  project_id: p.projectId,
                });
                const result = await api.system("research.browser.pause", {
                  ...params(),
                  capture_id: capture.id,
                  research_revision: research._revision,
                  ...(nextTask ? { task_id: nextTask } : {}),
                });
                if (!alive.current) return;
                setCapture(undefined);
                setHTML("");
                if (!result.closed)
                  setError(
                    "引用と再開票は保存済みです。資料ページが閉じる操作を保留しています。",
                  );
              })
            }
          >
            引用と再開先を保存して閉じる
          </button>
          <button
            onClick={() =>
              work(async () => {
                await api.system("research.browser.discard", {
                  capture_id: capture.id,
                });
                setCapture(undefined);
                setHTML("");
              })
            }
          >
            資料表示に戻る
          </button>
        </section>
      )}
      <div
        ref={box}
        className="research-browser-surface"
        aria-label="外部資料の表示領域"
      >
        {!state && !busy && (
          <p className="muted">URLを開くと、原稿の横で資料を読めます。</p>
        )}
      </div>
      <ResearchResumePanel projectId={p.projectId} />
    </aside>
  );
}
