import { GuideButton } from "./guide-button";
import React, { useEffect, useMemo, useState } from "react";
import type {
  BridgeGrant,
  WasmPluginManifest,
} from "../../../packages/plugin-sdk/src/index";
import { describeError } from "./errors";

const labels: Record<string, string> = {
  structure: "構成と文書名",
  document: "本文",
  metadata: "文書の項目",
  collections: "文書の絞り込み",
  references: "原稿間の参照",
  research: "調査・構成・開示",
  series: "選んだシリーズ設定",
  annotations: "注釈",
  progress: "執筆記録",
  tasks: "工程と質問",
  memory: "執筆方針の候補と採否",
  history: "選んだ文書の保存履歴",
};
const proposalLabels: Record<string, string> = {
  annotation: "注釈",
  task: "作業の目的と手順",
  link: "人物・文書・構成カードの関連",
  metadata: "選んだ文書の項目",
  memory: "執筆方針の候補",
  snippet: "スニペット",
};
type Node = { id: string; title: string; kind: string };
type RecordOption = { domain: string; id: string; title: string };
type Approval = Omit<BridgeGrant, "id">;
const refKeys = [
  "node_id",
  "from",
  "to",
  "setup_id",
  "payoff_id",
  "character_id",
  "pov_id",
  "place_id",
  "world_id",
  "source_node_id",
  "target_node_id",
];
export function PluginGrantPanel(p: {
  manifest: WasmPluginManifest;
  projectId?: string;
  nodes: Node[];
  currentId?: string;
  activate: (approval: Approval) => Promise<void>;
}) {
  const [proposalKinds, setProposalKinds] = useState<
    Approval["proposal_kinds"]
  >([]);
  const declared = p.manifest.bridge?.domains || [];
  const [ids, setIds] = useState<string[]>(p.currentId ? [p.currentId] : []);
  const [domains, setDomains] = useState<string[]>(
    declared.filter((d) => ["structure", "document"].includes(d)),
  );
  const [records, setRecords] = useState<Record<string, string[]>>({});
  const [options, setOptions] = useState<RecordOption[]>([]);
  const [through, setThrough] = useState(""),
    [pov, setPov] = useState("");
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [recordPage, setRecordPage] = useState(0);
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  const domainKey = domains.slice().sort().join(",");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    setOptions([]);
    setRecordPage(0);
    const jobs: Promise<RecordOption[]>[] = [];
    const call = (method: string) =>
      window.novel.call(method, { project_id: p.projectId });
    if (domains.includes("metadata") || domains.includes("collections"))
      jobs.push(
        call("metadata.schema.get").then((value: any) => [
          ...(domains.includes("metadata")
            ? value.data.fields.map((f: any) => ({
                domain: "metadata",
                id: f.id,
                title: `項目：${f.name || f.title || f.id}`,
              }))
            : []),
          ...(domains.includes("collections")
            ? value.data.collections.map((c: any) => ({
                domain: "collections",
                id: c.id,
                title: `絞り込み：${c.name}`,
              }))
            : []),
        ]),
      );
    if (domains.includes("series"))
      jobs.push(
        call("series.bindings").then((value: any) =>
          value.data.items.map((row: any) => ({
            domain: "series",
            id: `${row.series_id}/${row.entity_id}`,
            title: `シリーズ設定：${row.title || row.name || row.entity_id}`,
          })),
        ),
      );
    if (domains.includes("research"))
      jobs.push(
        call("research.get").then((value: any) =>
          [
            "cards",
            "events",
            "relationships",
            "foreshadows",
            "sources",
            "summaries",
            "scene_cards",
            "knowledge",
          ].flatMap((section) =>
            (value[section] || [])
              .filter((row: any) => refKeys.every((key) => !row[key]))
              .map((row: any) => ({
                domain: "research",
                id: `${section}:${row.id}`,
                title: `文書に未接続：${row.title || row.label || row.id}`,
              })),
          ),
        ),
      );
    if (domains.includes("progress"))
      jobs.push(
        Promise.resolve([
          {
            domain: "progress",
            id: "project-goals",
            title: "作品全体の目標・締め切り",
          },
        ]),
      );
    void Promise.allSettled(jobs).then((results) => {
      if (!alive) return;
      const failures = results.filter((r) => r.status === "rejected");
      setOptions(
        results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
      );
      if (failures.length)
        setError(
          "一部の承認項目を取得できませんでした。情報の種類を選び直して再取得してください。",
        );
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [p.projectId, domainKey]);
  const filtered = useMemo(
    () =>
      p.nodes.filter((n) =>
        n.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
      ),
    [p.nodes, query],
  );
  const selected = new Set(ids);
  const toggle = (rows: string[], id: string) =>
    rows.includes(id) ? rows.filter((v) => v !== id) : [...rows, id];
  return (
    <details className="plugin-grant" open>
      <summary>この作品で共有する範囲</summary>
      <GuideButton guide="27-02" label="拡張への許可の使い方" />
      <p className="muted">
        選んだ文書と情報の種類を共有します。工程や執筆方針は、根拠の文書もすべて範囲内にある記録だけを渡します。
      </p>
      <fieldset disabled={busy}>
        <legend>共有する文書（{ids.length}件）</legend>
        <input
          aria-label="拡張へ共有する文書を探す"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
          placeholder="文書名で探す"
        />
        {filtered.slice(page * 25, page * 25 + 25).map((node) => (
          <label className="checkbox" key={node.id}>
            <input
              type="checkbox"
              checked={selected.has(node.id)}
              onChange={() => {
                setIds(toggle(ids, node.id));
                if (through === node.id) setThrough("");
                if (pov === node.id) setPov("");
              }}
            />
            {node.title}
          </label>
        ))}
        <div>
          <button disabled={!page} onClick={() => setPage(page - 1)}>
            前の文書
          </button>
          <span>
            {page + 1} / {Math.max(1, Math.ceil(filtered.length / 25))}
          </span>
          <button
            disabled={(page + 1) * 25 >= filtered.length}
            onClick={() => setPage(page + 1)}
          >
            次の文書
          </button>
        </div>
        <button
          onClick={() => {
            setIds([]);
            setThrough("");
            setPov("");
          }}
        >
          文書の選択を解除
        </button>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>共有する情報の種類</legend>
        {declared.map((domain) => (
          <label className="checkbox" key={domain}>
            <input
              type="checkbox"
              checked={domains.includes(domain)}
              onChange={() => {
                setDomains(toggle(domains, domain));
                setRecords((prev) => ({ ...prev, [domain]: [] }));
              }}
            />
            {labels[domain]}
          </label>
        ))}
      </fieldset>
      {p.manifest.capabilities.includes("bridge.propose") && (
        <fieldset disabled={busy}>
          <legend>受け取る提案の種類</legend>
          <p className="muted">
            ここでは提案の受取りだけを許可します。登録前に内容と出典を別途確認します。
          </p>
          {(p.manifest.bridge?.proposals || []).map((kind) => (
            <label className="checkbox" key={kind}>
              <input
                type="checkbox"
                checked={proposalKinds.includes(kind)}
                onChange={() =>
                  setProposalKinds((prev) =>
                    prev.includes(kind)
                      ? prev.filter((v) => v !== kind)
                      : [...prev, kind],
                  )
                }
              />
              {proposalLabels[kind]}
            </label>
          ))}
        </fieldset>
      )}
      <fieldset disabled={busy || loading}>
        <legend>追加で共有する項目・記録</legend>
        <p className="muted">
          文書に未接続のメモ、シリーズ設定、作品全体の目標は、ここで個別に選びます。
        </p>
        {options.slice(recordPage * 25, recordPage * 25 + 25).map((row) => (
          <label className="checkbox" key={`${row.domain}:${row.id}`}>
            <input
              type="checkbox"
              checked={records[row.domain]?.includes(row.id) || false}
              onChange={() =>
                setRecords((prev) => ({
                  ...prev,
                  [row.domain]: toggle(prev[row.domain] || [], row.id),
                }))
              }
            />
            {row.title}
          </label>
        ))}
        {options.length > 25 && (
          <div>
            <button
              disabled={!recordPage}
              onClick={() => setRecordPage(recordPage - 1)}
            >
              前の記録
            </button>
            <span>
              {recordPage + 1} / {Math.ceil(options.length / 25)}
            </span>
            <button
              disabled={(recordPage + 1) * 25 >= options.length}
              onClick={() => setRecordPage(recordPage + 1)}
            >
              次の記録
            </button>
          </div>
        )}
      </fieldset>
      <label>
        開示位置
        <select
          value={through}
          disabled={busy}
          onChange={(e) => setThrough(e.target.value)}
        >
          <option value="">選んだ範囲全体</option>
          {p.nodes
            .filter((n) => selected.has(n.id) && n.kind === "scene")
            .map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}まで
              </option>
            ))}
        </select>
      </label>
      <label>
        知識の視点人物
        <select
          value={pov}
          disabled={busy}
          onChange={(e) => setPov(e.target.value)}
        >
          <option value="">選んだ人物全体</option>
          {p.nodes
            .filter((n) => selected.has(n.id) && n.kind === "character")
            .map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
        </select>
      </label>
      <p className="muted">
        拡張専用の保存領域は作品・拡張・承認範囲ごとに分かれます。共有範囲を変えると、以前の広い範囲の保存内容は渡しません。
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        disabled={!p.projectId || busy || loading || !!error}
        onClick={() => {
          setBusy(true);
          setError("");
          void p
            .activate({
              project_id: p.projectId!,
              node_ids: ids,
              domains: domains as Approval["domains"],
              proposal_kinds: proposalKinds,
              records: Object.fromEntries(
                Object.entries(records).filter(([domain]) =>
                  domains.includes(domain),
                ),
              ),
              disclosure: {
                ...(through ? { through_node_id: through } : {}),
                ...(pov ? { pov_id: pov } : {}),
              },
            })
            .catch((e) => setError(describeError(e).message))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? "有効化しています…" : "この範囲で有効化"}
      </button>
    </details>
  );
}
