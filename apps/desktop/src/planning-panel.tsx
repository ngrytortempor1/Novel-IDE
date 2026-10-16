import { firstBy, siblingPositions } from "./collection-index";
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { describeError } from "./errors";
import { GuideButton } from "./guide-button";
import { orderedScenes, type PlanningNode } from "./scene-planning";

type Card = {
  id: string;
  kind: "note" | "node";
  title: string;
  text: string;
  color: string;
  node_id: string;
  x: number;
  y: number;
};
type Edge = { id: string; from: string; to: string; label: string };
type Event = {
  id: string;
  title: string;
  date: string;
  node_id: string;
  order?: string;
  lane?: string;
  memo?: string;
};
type Data = {
  _revision: string;
  cards: Card[];
  links: Edge[];
  events: Event[];
  scene_cards: any[];
  [key: string]: any;
};
type Draft = {
  collection: "cards" | "events" | "links" | "scene_cards";
  item: any;
  changed: boolean;
};
export type PlanningHandle = {
  editScene(id: string): Promise<void>;
  save(): Promise<boolean>;
  dirty(): boolean;
  stats(): { bytes: number; dirty: number; saving: boolean };
  releaseUnused(emergency?: boolean): number;
};
type Props = {
  pid: string;
  nodes: PlanningNode[];
  visible: boolean;
  locked: boolean;
  close(): void;
  dock?(): void;
  open(id: string): Promise<any>;
  reorder(id: string, delta: number): Promise<void>;
};
const api = window.novel;
const size = 4000,
  cardWidth = 200,
  cardHeight = 160;
const clamp = (n: number) => Math.round(Math.max(0, Math.min(3800, n)));
const colors: Record<string, string> = {
  yellow: "黄",
  pink: "桃",
  blue: "青",
  green: "緑",
};
const collator = new Intl.Collator("ja", { numeric: true });

export const PlanningPanel = forwardRef<PlanningHandle, Props>(
  function PlanningPanel(
    { pid, nodes, visible, locked, close, open, reorder, dock },
    ref,
  ) {
    const [data, setData] = useState<Data | null>(null),
      [draft, setDraft] = useState<Draft | null>(null);
    const [view, setView] = useState("board"),
      [filter, setFilter] = useState(""),
      [lane, setLane] = useState("");
    const [compositionActive, setCompositionActive] = useState(false);
    const [status, setStatus] = useState(""),
      [busy, setBusy] = useState(false),
      [failed, setFailed] = useState(false);
    const [deleting, setDeleting] = useState(false),
      [page, setPage] = useState(0),
      [edgePage, setEdgePage] = useState(0);
    const [viewport, setViewport] = useState({
      x: 0,
      y: 0,
      width: 800,
      height: 600,
    });
    const [drag, setDrag] = useState<{
      id: string;
      x: number;
      y: number;
    } | null>(null);
    const dataRef = useRef(data),
      draftRef = useRef(draft),
      alive = useRef(true),
      composing = useRef(false);
    const writing = useRef<Promise<boolean> | null>(null),
      loading = useRef(0),
      scroll = useRef<HTMLDivElement>(null);
    const storedBytes = useRef(0),
      draftBytes = useRef(0);
    const scrollPosition = useRef({ x: 0, y: 0 });
    const flushReleased = useRef(false);
    const [, flushAlternate] = useState(0);
    const lockedRef = useRef(locked);
    lockedRef.current = locked;
    const changeDraft = (value: Draft | null) => {
      draftRef.current = value;
      draftBytes.current = value ? JSON.stringify(value).length * 2 : 0;
      setDraft(value);
      setDeleting(false);
    };
    const changeData = (value: Data | null) => {
      dataRef.current = value;
      storedBytes.current = value ? JSON.stringify(value).length * 2 : 0;
      setData(value);
    };
    function releaseUnused(emergency = false) {
      if (
        (lockedRef.current && !emergency) ||
        (visible && !emergency) ||
        draftRef.current?.changed ||
        drag ||
        writing.current ||
        composing.current ||
        !dataRef.current
      )
        return 0;
      const released =
        dataRef.current.cards.length + dataRef.current.links.length;
      loading.current++;
      flushReleased.current = true;
      changeDraft(null);
      changeData(null);
      return released;
    }
    useEffect(() => {
      // During protection, only Main's post-log repair request may release data.
      if (!visible && !locked) releaseUnused();
    }, [visible, locked, busy, compositionActive, draft?.changed, data, drag]);
    useEffect(() => {
      // A second commit lets React's alternate fiber release the previous large
      // data/memo arrays too; never retain them until the next user interaction.
      if (!data && flushReleased.current) {
        flushReleased.current = false;
        flushAlternate((n) => n + 1);
      }
    }, [data]);
    useEffect(() => {
      alive.current = true;
      return () => {
        alive.current = false;
        loading.current++;
      };
    }, []);
    async function load() {
      if (writing.current || lockedRef.current) return;
      const token = ++loading.current;
      try {
        const value = await api.call("research.get", { project_id: pid });
        if (alive.current && token === loading.current) {
          changeData(value);
          const current = draftRef.current;
          if (current && !current.changed) {
            const item = value[current.collection]?.find(
              (row: any) => row.id === current.item.id,
            );
            changeDraft(item ? { ...current, item } : null);
          }
          setFailed(false);
          setStatus("最新版を読み込みました。入力中の内容は保持しています。");
        }
      } catch (e) {
        if (alive.current && token === loading.current) {
          setFailed(true);
          setStatus(describeError(e).message);
        }
      }
    }
    useEffect(() => {
      if (visible && !locked && !draftRef.current?.changed && !writing.current)
        void load();
    }, [visible, locked]);
    useEffect(
      () =>
        api.onEvent(({ event, data }: any) => {
          if (event !== "dependencies.changed" || data.project_id !== pid)
            return;
          // Never discard a draft if an external caller changed the project.
          if (
            draftRef.current?.changed ||
            writing.current ||
            composing.current
          ) {
            setStatus(
              "関連先が変更されました。入力中の内容を保持しています。保存前に最新版と照合してください。",
            );
            return;
          }
          void load();
        }),
      [pid],
    );
    useLayoutEffect(() => {
      if (visible && view === "board" && scroll.current && data) {
        scroll.current.scrollTo({
          left: scrollPosition.current.x,
          top: scrollPosition.current.y,
        });
      }
    }, [visible, view, !!data]);
    useEffect(() => {
      if (!visible || view !== "board" || !scroll.current) return;
      const element = scroll.current;
      const update = () =>
        setViewport({
          x: element.scrollLeft,
          y: element.scrollTop,
          width: element.clientWidth,
          height: element.clientHeight,
        });
      const observer = new ResizeObserver(update);
      observer.observe(element);
      update();
      return () => observer.disconnect();
    }, [visible, view, !!data]);
    useEffect(() => {
      if (locked) {
        if (drag && dataRef.current) {
          const card = dataRef.current.cards.find((c) => c.id === drag.id);
          if (card)
            changeDraft({
              collection: "cards",
              item: { ...card, x: drag.x, y: drag.y },
              changed: true,
            });
        }
        dragOrigin.current = null;
        setDrag(null);
      }
    }, [locked]);
    function select(collection: Draft["collection"], item: any, isNew = false) {
      if (lockedRef.current || writing.current) return;
      if (draftRef.current?.changed) {
        setStatus(
          "入力中の内容を保存、または「入力を破棄」してから選択してください。",
        );
        return;
      }
      changeDraft({ collection, item: { ...item }, changed: isNew });
      setFailed(false);
      setStatus("");
    }
    function edit(key: string, value: string | number) {
      const current = draftRef.current;
      if (
        current &&
        (!lockedRef.current || composing.current) &&
        !writing.current
      )
        changeDraft({
          ...current,
          item: { ...current.item, [key]: value },
          changed: true,
        });
    }
    async function persist(next: Data, clearDraft = false): Promise<boolean> {
      if (writing.current || lockedRef.current || composing.current)
        return false;
      setBusy(true);
      setFailed(false);
      loading.current++;
      const work = (async () => {
        try {
          const result = await api.call("research.set", {
            project_id: pid,
            revision: dataRef.current!._revision,
            data: next,
          });
          if (alive.current) {
            changeData(result);
            if (clearDraft) changeDraft(null);
            setStatus("保存済み");
          }
          return true;
        } catch (e) {
          if (alive.current) {
            setStatus(describeError(e).message);
            setFailed(true);
          }
          return false;
        } finally {
          writing.current = null;
          if (alive.current) setBusy(false);
        }
      })();
      writing.current = work;
      return work;
    }
    async function saveDraft(): Promise<boolean> {
      if (writing.current) {
        if (!(await writing.current)) return false;
      }
      const current = draftRef.current,
        base = dataRef.current;
      if (!current?.changed) return true;
      if (!base || composing.current || lockedRef.current) return false;
      const item = { ...current.item };
      if (current.collection !== "links" && !item.title?.trim()) {
        setStatus("タイトルを入力してください。入力内容は保持しています。");
        setFailed(true);
        return false;
      }
      if (
        current.collection === "events" &&
        item.order &&
        (!Number.isFinite(Number(item.order)) ||
          Math.abs(Number(item.order)) > 1e9)
      ) {
        setStatus("時系列の順序は数値で指定してください。");
        setFailed(true);
        return false;
      }
      const list = base[current.collection];
      const next = {
        ...base,
        [current.collection]: list.some((i: any) => i.id === item.id)
          ? list.map((i: any) => (i.id === item.id ? item : i))
          : [...list, item],
      };
      return persist(next, true);
    }
    useImperativeHandle(ref, () => ({
      editScene: async (id) => {
        if (!(await saveDraft()))
          throw new Error("構成の入力を保存してから場面を選んでください");
        await load();
        if (!dataRef.current)
          throw new Error("場面カードを読み込めませんでした");
        const index = orderedScenes(nodes).findIndex((node) => node.id === id);
        if (index < 0) throw new Error("場面が見つかりません");
        const card = dataRef.current.scene_cards.find(
          (item) => item.node_id === id,
        );
        setView("sequence");
        setPage(Math.floor(index / 50));
        select(
          "scene_cards",
          card || {
            id: crypto.randomUUID(),
            node_id: id,
            title: "",
            pov_id: "",
            conflict: "",
            turn: "",
            consequence: "",
            text: "",
          },
        );
      },
      save: saveDraft,
      releaseUnused,
      dirty: () => !!draftRef.current?.changed || !!writing.current,
      stats: () => ({
        bytes: storedBytes.current + draftBytes.current,
        dirty: draftRef.current?.changed ? 1 : 0,
        saving: !!writing.current,
      }),
    }));
    const names = useMemo(
      () => new Map(nodes.map((n) => [n.id, n.title])),
      [nodes],
    );
    const name = (id: string) => names.get(id) || "参照先が削除されています";
    const scenes = useMemo(() => orderedScenes(nodes), [nodes]);
    const sceneNumbers = useMemo(
      () => new Map(scenes.map((node, i) => [node.id, i + 1])),
      [scenes],
    );
    const siblingIndex = useMemo(() => siblingPositions(nodes), [nodes]);
    const sceneCardIndex = useMemo(
      () =>
        firstBy<any, string>(data?.scene_cards || [], (card) => card.node_id),
      [data?.scene_cards],
    );
    const sceneCard = (id: string) => sceneCardIndex.get(id);
    function selectScene(id: string) {
      select(
        "scene_cards",
        sceneCard(id) || {
          id: crypto.randomUUID(),
          node_id: id,
          title: "",
          pov_id: "",
          conflict: "",
          turn: "",
          consequence: "",
          text: "",
        },
      );
    }
    async function placeScene(node: PlanningNode) {
      if (!(await saveDraft()) || !dataRef.current || lockedRef.current) return;
      if (dataRef.current.cards.some((c) => c.node_id === node.id)) {
        setView("board");
        setFilter(node.title);
        setPage(0);
        return;
      }
      const base = dataRef.current;
      if (base.cards.length >= 1000) {
        setStatus("ボードの上限は1000項目です");
        return;
      }
      const card = {
        id: crypto.randomUUID(),
        kind: "node" as const,
        title: node.title,
        text: "",
        color: "blue",
        node_id: node.id,
        x: clamp(viewport.x + 30),
        y: clamp(viewport.y + 30),
      };
      if (await persist({ ...base, cards: [...base.cards, card] })) {
        setView("board");
        setFilter(node.title);
        setPage(0);
      }
    }
    async function moveScene(node: PlanningNode, delta: number) {
      if (!(await saveDraft()) || lockedRef.current || composing.current)
        return;
      setBusy(true);
      try {
        await reorder(node.id, delta);
        setStatus("原稿・構成ボード・AIのシーン順を更新しました");
      } catch (e) {
        setStatus(describeError(e).message);
        setFailed(true);
      } finally {
        setBusy(false);
      }
    }
    const cards = data?.cards || [],
      edges = data?.links || [];
    const normalizedFilter = filter.toLocaleLowerCase();
    const matching = useMemo(
      () =>
        !filter
          ? cards
          : cards.filter((c) =>
              `${c.title}\n${c.text}\n${names.get(c.node_id) || ""}\n${sceneCardIndex.get(c.node_id)?.title || ""}`
                .toLocaleLowerCase()
                .includes(normalizedFilter),
            ),
      [cards, filter, names, sceneCardIndex],
    );
    const matchingIds = useMemo(
      () => new Set(matching.map((c) => c.id)),
      [matching],
    );
    const positions = useMemo(
      () =>
        new Map(
          cards.map((c) => [
            c.id,
            drag?.id === c.id ? { ...c, x: drag.x, y: drag.y } : c,
          ]),
        ),
      [cards, drag],
    );
    const shown = matching.filter((c) => {
      const p = positions.get(c.id)!;
      return (
        p.x + cardWidth >= viewport.x - 100 &&
        p.y + cardHeight >= viewport.y - 100 &&
        p.x <= viewport.x + viewport.width + 100 &&
        p.y <= viewport.y + viewport.height + 100
      );
    });
    const edgeViewport = {
      x: Math.max(0, viewport.x - 100),
      y: Math.max(0, viewport.y - 100),
      right: Math.min(size, viewport.x + viewport.width + 100),
      bottom: Math.min(size, viewport.y + viewport.height + 100),
    };
    const shownEdges = edges.filter((edge) => {
      if (!matchingIds.has(edge.from) || !matchingIds.has(edge.to))
        return false;
      const a = positions.get(edge.from),
        b = positions.get(edge.to);
      if (!a || !b) return false;
      // Test the full segment's bounding box, not just its endpoints: a line
      // crossing the viewport must survive even when both cards are offscreen.
      // Padding also preserves labels and arrowheads near the viewport edge.
      return (
        Math.max(a.x, b.x) + 100 + 240 >= edgeViewport.x &&
        Math.min(a.x, b.x) + 100 - 240 <= edgeViewport.right &&
        Math.max(a.y, b.y) + 80 + 40 >= edgeViewport.y &&
        Math.min(a.y, b.y) + 80 - 40 <= edgeViewport.bottom
      );
    });
    const events = useMemo(
      () =>
        [...(data?.events || [])]
          .filter(
            (e) =>
              (!lane || e.lane === lane) &&
              `${e.title}\n${e.memo || ""}\n${e.date || ""}`
                .toLocaleLowerCase()
                .includes(normalizedFilter),
          )
          .sort((a, b) => {
            const aOrder = a.order?.trim(),
              bOrder = b.order?.trim();
            if (
              aOrder &&
              bOrder &&
              Number.isFinite(Number(aOrder)) &&
              Number.isFinite(Number(bOrder))
            )
              return (
                Number(aOrder) - Number(bOrder) ||
                collator.compare(a.date || "", b.date || "")
              );
            if (aOrder) return -1;
            if (bOrder) return 1;
            return collator.compare(a.date || "", b.date || "");
          }),
      [data, lane, filter],
    );
    const lanes = [
      ...new Set((data?.events || []).map((e) => e.lane).filter(Boolean)),
    ];
    const field = (
      key: string,
      label: string,
      type = "text",
      maxLength = 200,
    ) => (
      <label>
        {label}
        <input
          aria-label={label}
          data-planning-field={key}
          type={type}
          maxLength={maxLength}
          value={draft?.item[key] ?? ""}
          onChange={(e) =>
            edit(
              key,
              type === "number" && draft?.collection === "cards"
                ? clamp(Number(e.target.value))
                : e.target.value,
            )
          }
        />
      </label>
    );
    const docSelect = (
      <label>
        関連文書
        <select
          aria-label="関連文書"
          value={draft?.item.node_id || ""}
          onChange={(e) => edit("node_id", e.target.value)}
        >
          <option value="">なし</option>
          {draft?.item.node_id && !names.has(draft.item.node_id) && (
            <option value={draft.item.node_id}>
              削除された文書（関連解除が必要）
            </option>
          )}
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
      </label>
    );
    const openDocument = async (id: string) => {
      if (!lockedRef.current) {
        try {
          await open(id);
          close();
        } catch (e) {
          setStatus(describeError(e).message);
        }
      }
    };
    function focusCard(c: Card) {
      scroll.current?.scrollTo({
        left: Math.max(0, c.x - 30),
        top: Math.max(0, c.y - 30),
      });
      select("cards", c);
    }
    function startDrag(e: React.PointerEvent<HTMLButtonElement>, c: Card) {
      if (
        e.button !== 0 ||
        lockedRef.current ||
        writing.current ||
        draftRef.current?.changed
      )
        return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragOrigin.current = {
        id: c.id,
        clientX: e.clientX,
        clientY: e.clientY,
        x: c.x,
        y: c.y,
      };
    }
    const dragOrigin = useRef<{
      id: string;
      clientX: number;
      clientY: number;
      x: number;
      y: number;
    } | null>(null);
    function moveDrag(e: React.PointerEvent) {
      const d = dragOrigin.current;
      if (d && !lockedRef.current)
        setDrag({
          id: d.id,
          x: clamp(d.x + e.clientX - d.clientX),
          y: clamp(d.y + e.clientY - d.clientY),
        });
    }
    async function endDrag(e: React.PointerEvent, c: Card) {
      const d = dragOrigin.current;
      dragOrigin.current = null;
      if (!d || lockedRef.current) {
        setDrag(null);
        return;
      }
      const x = clamp(d.x + e.clientX - d.clientX),
        y = clamp(d.y + e.clientY - d.clientY);
      if (x !== c.x || y !== c.y) {
        const moved = { ...c, x, y };
        // A failed positional save remains a draft, including after memory protection.
        changeDraft({ collection: "cards", item: moved, changed: true });
        await saveDraft();
      }
      setDrag(null);
    }
    async function remove() {
      const current = draftRef.current,
        base = dataRef.current;
      if (!current || !base) return;
      const next = {
        ...base,
        [current.collection]: base[current.collection].filter(
          (i: any) => i.id !== current.item.id,
        ),
      };
      if (current.collection === "cards")
        next.links = base.links.filter(
          (l) => l.from !== current.item.id && l.to !== current.item.id,
        );
      await persist(next, true);
    }
    return (
      <section
        className="planning-panel"
        hidden={!visible}
        aria-label="構成ボード"
      >
        <header className="planning-toolbar">
          <strong>構成ボード</strong>
          <GuideButton section="06" label="構成と場面設計の使い方" />
          <button
            aria-pressed={view === "sequence"}
            onClick={() => {
              setView("sequence");
              setPage(0);
            }}
          >
            シーン順・場面カード
          </button>
          <button
            aria-pressed={view === "board"}
            onClick={() => {
              setView("board");
              setPage(0);
            }}
          >
            付箋・ノード
          </button>
          <button
            aria-pressed={view === "timeline"}
            onClick={() => {
              setView("timeline");
              setPage(0);
            }}
          >
            時系列管理
          </button>
          <span className="spacer" />
          {dock && (
            <button disabled={busy || compositionActive} onClick={dock}>
              本文と並べる
            </button>
          )}
          <button onClick={close}>原稿に戻る</button>
        </header>
        <div className="planning-status" role={failed ? "alert" : "status"}>
          {busy
            ? "保存中…"
            : draft?.changed
              ? `未保存の入力があります。${status}`
              : status}
          {failed && (
            <button disabled={busy || locked} onClick={() => void load()}>
              最新版を読み込む（入力保持）
            </button>
          )}
        </div>
        {!data ? (
          <div className="planning-empty">
            資料を読み込み中…
            {failed && <button onClick={() => void load()}>再読込</button>}
          </div>
        ) : (
          <>
            <div className="planning-actions">
              <input
                aria-label="構成を検索"
                placeholder="付箋・出来事を検索"
                maxLength={200}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              />
              {view === "board" ? (
                <>
                  <button
                    disabled={busy || locked || cards.length >= 1000}
                    onClick={() =>
                      select(
                        "cards",
                        {
                          id: crypto.randomUUID(),
                          kind: "note",
                          title: "",
                          text: "",
                          color: "yellow",
                          node_id: "",
                          x: clamp(viewport.x + 30),
                          y: clamp(viewport.y + 30),
                        },
                        true,
                      )
                    }
                  >
                    付箋を追加
                  </button>
                  <button
                    disabled={busy || locked || cards.length >= 1000}
                    onClick={() =>
                      select(
                        "cards",
                        {
                          id: crypto.randomUUID(),
                          kind: "node",
                          title: "",
                          text: "",
                          color: "blue",
                          node_id: "",
                          x: clamp(viewport.x + 260),
                          y: clamp(viewport.y + 30),
                        },
                        true,
                      )
                    }
                  >
                    ノードを追加
                  </button>
                  <button
                    disabled={
                      busy || locked || cards.length < 2 || edges.length >= 2000
                    }
                    onClick={() =>
                      select(
                        "links",
                        {
                          id: crypto.randomUUID(),
                          from: cards[0].id,
                          to: cards[1].id,
                          label: "",
                        },
                        true,
                      )
                    }
                  >
                    ノードを接続
                  </button>
                </>
              ) : view === "timeline" ? (
                <>
                  <button
                    disabled={busy || locked}
                    onClick={() =>
                      select(
                        "events",
                        {
                          id: crypto.randomUUID(),
                          title: "",
                          date: "",
                          order: "",
                          lane: "",
                          memo: "",
                          node_id: "",
                        },
                        true,
                      )
                    }
                  >
                    出来事を追加
                  </button>
                  <label>
                    レーン
                    <select
                      aria-label="時系列レーン"
                      value={lane}
                      onChange={(e) => {
                        setLane(e.target.value);
                        setPage(0);
                      }}
                    >
                      <option value="">すべて</option>
                      {lanes.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : null}
            </div>
            <div className="planning-body">
              <div className="planning-workspace">
                {!visible ? null : view === "sequence" ? (
                  <div
                    className="planning-sequence"
                    aria-label="原稿のシーン順"
                  >
                    <p>
                      原稿ツリーと同じ順序です。場面カードはボードと資料で共有します。上・下で同じ章内の順序を変えられます。
                    </p>
                    {scenes
                      .filter((node) =>
                        `${node.title}\n${sceneCard(node.id)?.title || ""}`
                          .toLocaleLowerCase()
                          .includes(normalizedFilter),
                      )
                      .slice(page * 50, page * 50 + 50)
                      .map((node) => {
                        const card = sceneCard(node.id);
                        const { index, count } = siblingIndex.get(node.id)!;
                        return (
                          <article key={node.id} data-scene-id={node.id}>
                            <strong>
                              {sceneNumbers.get(node.id)}. {node.title}
                            </strong>
                            <span className="muted">
                              {node.parent ? name(node.parent) : "章未指定"}
                            </span>
                            <p>{card?.title || "場面の目的は未記入"}</p>
                            {card?.pov_id && <p>視点: {name(card.pov_id)}</p>}
                            <button
                              disabled={busy || locked}
                              onClick={() => selectScene(node.id)}
                            >
                              場面カードを編集
                            </button>
                            <button
                              disabled={busy || locked}
                              onClick={() => void placeScene(node)}
                            >
                              ボードに配置
                            </button>
                            <button
                              disabled={busy || locked}
                              onClick={() => void openDocument(node.id)}
                            >
                              原稿を開く
                            </button>
                            <button
                              aria-label={`上へ ${node.title}`}
                              disabled={busy || locked || index <= 0}
                              onClick={() => void moveScene(node, -1)}
                            >
                              上へ
                            </button>
                            <button
                              aria-label={`下へ ${node.title}`}
                              disabled={busy || locked || index >= count - 1}
                              onClick={() => void moveScene(node, 1)}
                            >
                              下へ
                            </button>
                          </article>
                        );
                      })}
                    {scenes.length > 50 && (
                      <nav>
                        <button
                          disabled={page === 0}
                          onClick={() => setPage((p) => p - 1)}
                        >
                          前のシーン
                        </button>
                        <button
                          disabled={
                            (page + 1) * 50 >=
                            scenes.filter((node) =>
                              `${node.title}\n${sceneCard(node.id)?.title || ""}`
                                .toLocaleLowerCase()
                                .includes(normalizedFilter),
                            ).length
                          }
                          onClick={() => setPage((p) => p + 1)}
                        >
                          次のシーン
                        </button>
                      </nav>
                    )}
                  </div>
                ) : view === "board" ? (
                  <>
                    <div
                      className="planning-canvas-scroll"
                      ref={scroll}
                      onScroll={(e) => {
                        const x = e.currentTarget.scrollLeft;
                        const y = e.currentTarget.scrollTop;
                        scrollPosition.current = { x, y };
                        setViewport((v) => ({
                          ...v,
                          x,
                          y,
                        }));
                      }}
                    >
                      <div
                        className="planning-canvas"
                        style={{ width: size, height: size }}
                      >
                        <svg
                          width={edgeViewport.right - edgeViewport.x}
                          height={edgeViewport.bottom - edgeViewport.y}
                          viewBox={`${edgeViewport.x} ${edgeViewport.y} ${edgeViewport.right - edgeViewport.x} ${edgeViewport.bottom - edgeViewport.y}`}
                          style={{ left: edgeViewport.x, top: edgeViewport.y }}
                          className="planning-edges"
                          aria-hidden="true"
                        >
                          <defs>
                            <marker
                              id="planning-arrow"
                              markerWidth="8"
                              markerHeight="8"
                              refX="8"
                              refY="4"
                              orient="auto"
                            >
                              <path d="M0,0 L8,4 L0,8" fill="currentColor" />
                            </marker>
                          </defs>
                          {shownEdges.map((l) => {
                            const a = positions.get(l.from)!,
                              b = positions.get(l.to)!;
                            const dx = b.x - a.x,
                              dy = b.y - a.y,
                              t = Math.min(
                                100 / (Math.abs(dx) || 1),
                                80 / (Math.abs(dy) || 1),
                                0.45,
                              );
                            return (
                              <g key={l.id}>
                                <line
                                  x1={a.x + 100 + dx * t}
                                  y1={a.y + 80 + dy * t}
                                  x2={b.x + 100 - dx * t}
                                  y2={b.y + 80 - dy * t}
                                  markerEnd="url(#planning-arrow)"
                                />
                                <text
                                  textAnchor="middle"
                                  x={(a.x + b.x) / 2 + 100}
                                  y={(a.y + b.y) / 2 + 65}
                                >
                                  {l.label.slice(0, 40)}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                        {shown.map((c) => {
                          const p = positions.get(c.id)!;
                          return (
                            <article
                              key={c.id}
                              className={`planning-card color-${c.color} ${draft?.item.id === c.id ? "selected" : ""}`}
                              style={{ left: p.x, top: p.y }}
                            >
                              <button
                                className="planning-drag"
                                aria-label={`移動 ${c.title}`}
                                onPointerDown={(e) => startDrag(e, c)}
                                onPointerMove={moveDrag}
                                onPointerUp={(e) => void endDrag(e, c)}
                                onPointerCancel={() => {
                                  dragOrigin.current = null;
                                  setDrag(null);
                                }}
                                onLostPointerCapture={() => {
                                  dragOrigin.current = null;
                                }}
                                title="ドラッグで移動。位置は編集欄からも指定できます"
                              >
                                {c.kind === "note" ? "付箋" : "ノード"} · ⠿
                              </button>
                              <button
                                className="planning-card-content"
                                aria-label={`編集 ${c.title}`}
                                onClick={() => select("cards", c)}
                              >
                                <strong>
                                  {sceneNumbers.has(c.node_id)
                                    ? `${sceneNumbers.get(c.node_id)}. ${name(c.node_id)}`
                                    : c.title}
                                </strong>
                                <p>{sceneCard(c.node_id)?.title || c.text}</p>
                              </button>
                              {c.node_id && (
                                <button
                                  className="planning-doc-link"
                                  disabled={!names.has(c.node_id)}
                                  onClick={() => void openDocument(c.node_id)}
                                >
                                  {name(c.node_id)}
                                </button>
                              )}
                              {sceneNumbers.has(c.node_id) && (
                                <button
                                  disabled={busy || locked}
                                  onClick={() => selectScene(c.node_id)}
                                >
                                  場面カードを編集
                                </button>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </div>
                    <div
                      className="planning-index"
                      aria-label="ボードの項目一覧"
                    >
                      {matching.slice(page * 50, page * 50 + 50).map((c) => (
                        <button key={c.id} onClick={() => focusCard(c)}>
                          {c.title}
                        </button>
                      ))}
                      {!matching.length && (
                        <p>
                          思いつきを付箋に、人物や場面をノードにして並べましょう。
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="planning-timeline" aria-label="物語の時系列">
                    {events.slice(page * 50, page * 50 + 50).map((e) => (
                      <article className="timeline-event" key={e.id}>
                        <span>
                          {e.order ? `順序 ${e.order} · ` : ""}
                          {e.date || "日付未指定"}
                        </span>
                        <button onClick={() => select("events", e)}>
                          <strong>{e.title}</strong>
                        </button>
                        <small>{e.lane || "共通"}</small>
                        <p>{e.memo}</p>
                        {e.node_id && (
                          <button
                            disabled={!names.has(e.node_id)}
                            onClick={() => void openDocument(e.node_id)}
                          >
                            {name(e.node_id)}
                          </button>
                        )}
                      </article>
                    ))}
                    {!events.length && (
                      <p>
                        出来事に日付・順序・レーンを付けて、物語の流れを整理できます。
                      </p>
                    )}
                  </div>
                )}
                <div className="planning-pagination">
                  <button
                    disabled={!page}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    前の50件
                  </button>
                  <span>
                    {view === "board"
                      ? `${matching.length}枚・${edges.length}接続`
                      : `${events.length}件`}{" "}
                    · {page + 1}ページ
                  </span>
                  <button
                    disabled={
                      (page + 1) * 50 >=
                      (view === "board" ? matching.length : events.length)
                    }
                    onClick={() => setPage((p) => p + 1)}
                  >
                    次の50件
                  </button>
                </div>
              </div>
              <aside className="planning-inspector">
                {draft ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveDraft();
                    }}
                    onCompositionStart={() => {
                      composing.current = true;
                      setCompositionActive(true);
                    }}
                    onCompositionEnd={(e) => {
                      const target = e.target as
                        HTMLInputElement | HTMLTextAreaElement;
                      const key = target.dataset.planningField;
                      if (key) edit(key, target.value);
                      composing.current = false;
                      setCompositionActive(false);
                    }}
                  >
                    <fieldset disabled={busy || (locked && !compositionActive)}>
                      <legend>
                        {draft.collection === "scene_cards"
                          ? "場面カードの編集"
                          : draft.collection === "cards"
                            ? "付箋・ノードの編集"
                            : draft.collection === "events"
                              ? "出来事の編集"
                              : "接続の編集"}
                      </legend>
                      {draft.collection === "scene_cards" ? (
                        <>
                          <p>
                            シーン {sceneNumbers.get(draft.item.node_id)}:{" "}
                            {name(draft.item.node_id)}
                          </p>
                          <label>
                            視点人物
                            <select
                              aria-label="場面の視点人物"
                              value={draft.item.pov_id || ""}
                              onChange={(e) => edit("pov_id", e.target.value)}
                            >
                              <option value="">未指定</option>
                              {nodes
                                .filter((n) => n.kind === "character")
                                .map((n) => (
                                  <option key={n.id} value={n.id}>
                                    {n.title}
                                  </option>
                                ))}
                            </select>
                          </label>
                          {[
                            ["title", "場面の目的"],
                            ["conflict", "場面の葛藤"],
                            ["turn", "場面の転換"],
                            ["consequence", "場面の結果"],
                            ["text", "執筆上の注意"],
                          ].map(([key, label]) => (
                            <label key={key}>
                              {label}
                              <textarea
                                aria-label={label}
                                data-planning-field={key}
                                maxLength={4000}
                                value={draft.item[key] || ""}
                                onChange={(e) => edit(key, e.target.value)}
                              />
                            </label>
                          ))}
                        </>
                      ) : draft.collection === "links" ? (
                        <>
                          {["from", "to"].map((key) => (
                            <label key={key}>
                              {key === "from" ? "接続元" : "接続先"}
                              <select
                                aria-label={
                                  key === "from" ? "接続元" : "接続先"
                                }
                                value={draft.item[key]}
                                onChange={(e) => edit(key, e.target.value)}
                              >
                                {cards.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.title}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                          {field("label", "接続ラベル")}
                        </>
                      ) : (
                        <>
                          {field(
                            "title",
                            draft.collection === "cards"
                              ? "カードのタイトル"
                              : "出来事のタイトル",
                          )}
                          {draft.collection === "cards" ? (
                            <>
                              <label>
                                種類
                                <select
                                  aria-label="カードの種類"
                                  value={draft.item.kind}
                                  onChange={(e) => edit("kind", e.target.value)}
                                >
                                  <option value="note">付箋</option>
                                  <option value="node">ノード</option>
                                </select>
                              </label>
                              <label>
                                色
                                <select
                                  aria-label="付箋の色"
                                  value={draft.item.color}
                                  onChange={(e) =>
                                    edit("color", e.target.value)
                                  }
                                >
                                  {Object.entries(colors).map(([v, label]) => (
                                    <option key={v} value={v}>
                                      {label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              {field("x", "横位置", "number")}
                              {field("y", "縦位置", "number")}
                            </>
                          ) : (
                            <>
                              {field("date", "物語上の日付")}
                              {field("order", "時系列の順序", "number")}
                              {field("lane", "出来事のレーン")}
                              <p className="muted">
                                順序を指定した出来事を先に数値順で表示します。空欄なら日付を自然順で並べます。
                              </p>
                            </>
                          )}
                          {docSelect}
                          <label>
                            {draft.collection === "cards"
                              ? "メモ本文"
                              : "出来事のメモ"}
                            <textarea
                              data-planning-field={
                                draft.collection === "cards" ? "text" : "memo"
                              }
                              aria-label={
                                draft.collection === "cards"
                                  ? "メモ本文"
                                  : "出来事のメモ"
                              }
                              maxLength={4000}
                              value={
                                draft.item[
                                  draft.collection === "cards" ? "text" : "memo"
                                ] || ""
                              }
                              onChange={(e) =>
                                edit(
                                  draft.collection === "cards"
                                    ? "text"
                                    : "memo",
                                  e.target.value,
                                )
                              }
                            />
                          </label>
                        </>
                      )}
                      <button
                        type="submit"
                        className="primary"
                        disabled={!draft.changed}
                      >
                        変更を保存
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          changeDraft(null);
                          setStatus("入力を破棄しました");
                        }}
                      >
                        入力を破棄
                      </button>
                      {data[draft.collection].some(
                        (i: any) => i.id === draft.item.id,
                      ) && (
                        <button
                          className="danger"
                          type="button"
                          onClick={() => setDeleting(true)}
                        >
                          選択項目を削除
                        </button>
                      )}
                      {deleting && (
                        <div role="alert">
                          <p>
                            この項目を削除します。カードに繋がる接続も削除されます。関連文書は保持します。
                          </p>
                          <button
                            className="danger"
                            type="button"
                            onClick={() => void remove()}
                          >
                            削除を確定
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(false)}
                          >
                            取消
                          </button>
                        </div>
                      )}
                    </fieldset>
                  </form>
                ) : (
                  <p className="muted">
                    項目を選んで編集します。ドラッグで位置を変更できます。保存は「変更を保存」またはCtrl/Cmd+S。閉じても入力は保持します。
                  </p>
                )}
                {view === "board" && (
                  <details className="planning-connections">
                    <summary>接続一覧（{edges.length}）</summary>
                    {edges.slice(edgePage * 50, edgePage * 50 + 50).map((l) => (
                      <button key={l.id} onClick={() => select("links", l)}>
                        {positions.get(l.from)?.title} → {l.label} →{" "}
                        {positions.get(l.to)?.title}
                      </button>
                    ))}
                    <button
                      disabled={!edgePage}
                      onClick={() => setEdgePage((p) => p - 1)}
                    >
                      前の接続50件
                    </button>
                    <button
                      disabled={(edgePage + 1) * 50 >= edges.length}
                      onClick={() => setEdgePage((p) => p + 1)}
                    >
                      次の接続50件
                    </button>
                  </details>
                )}
              </aside>
            </div>
          </>
        )}
      </section>
    );
  },
);
