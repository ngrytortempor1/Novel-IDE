import { GuideButton } from "./guide-button";
import React, { useEffect, useState } from "react";
export function SeriesPanel(p: { projectId: string }) {
  const [series, setSeries] = useState<any[]>([]),
    [selected, setSelected] = useState(""),
    [catalog, setCatalog] = useState<any>(),
    [entity, setEntity] = useState<any>(),
    [bindings, setBindings] = useState<any>(),
    [comparison, setComparison] = useState<any>(),
    [view, setView] = useState<any>(),
    [dependencies, setDependencies] = useState<any[]>([]);
  const [seriesName, setSeriesName] = useState(""),
    [name, setName] = useState(""),
    [kind, setKind] = useState("character"),
    [fields, setFields] = useState<Record<string, string>>({}),
    [field, setField] = useState(""),
    [value, setValue] = useState(""),
    [overrides, setOverrides] = useState<Record<string, any>>({}),
    [resolutions, setResolutions] = useState<Record<string, string>>({}),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const api = window.novel;
  const refresh = async () => {
    const [s, b] = await Promise.all([
      api.call("series.list"),
      api.call("series.bindings", { project_id: p.projectId }),
    ]);
    setSeries(s);
    setBindings(b);
  };
  useEffect(() => {
    let alive = true;
    void Promise.all([
      api.call("series.list"),
      api.call("series.bindings", { project_id: p.projectId }),
    ])
      .then(([s, b]) => {
        if (alive) {
          setSeries(s);
          setBindings(b);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [p.projectId]);
  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function choose(sid: string) {
    setSelected(sid);
    setEntity(undefined);
    setView(undefined);
    setComparison(undefined);
    setFields({});
    setName("");
    setCatalog(
      sid ? await api.call("series.read", { series_id: sid }) : undefined,
    );
  }
  async function edit(eid: string) {
    const e = await api.call("series.entity.get", {
      series_id: selected,
      entity_id: eid,
    });
    setEntity(e);
    setName(e.data.name);
    setKind(e.data.kind);
    setFields(e.data.fields);
    setDependencies(
      await api.call("series.dependencies", {
        series_id: selected,
        entity_id: eid,
      }),
    );
  }
  const reference = (b: any) => ({
    project_id: p.projectId,
    series_id: b.series_id,
    entity_id: b.entity_id,
  });
  return (
    <section aria-label="シリーズ共通設定">
      <GuideButton guide="17-05" label="シリーズ共通設定の使い方" />
      <p className="muted">
        各作品は共通設定の版を固定して参照します。シリーズ側を更新しても、別の巻は自動で変わりません。
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <label>
          新しいシリーズ名
          <input
            value={seriesName}
            maxLength={256}
            onChange={(e) => setSeriesName(e.target.value)}
          />
        </label>
        <button
          disabled={!seriesName.trim()}
          onClick={() =>
            work(async () => {
              const s = await api.call("series.create", { name: seriesName });
              setSeriesName("");
              await choose(s.data.id);
            })
          }
        >
          シリーズを作成
        </button>
        <label>
          シリーズ
          <select
            value={selected}
            onChange={(e) => work(() => choose(e.target.value))}
          >
            <option value="">選んでください</option>
            {series.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {catalog && (
          <>
            <h3>共通設定</h3>
            {catalog.entities.map((e: any) => (
              <button
                className="writing-result"
                key={e.id}
                onClick={() => work(() => edit(e.id))}
              >
                {e.name}
              </button>
            ))}
            {catalog.next_cursor != null && (
              <button
                onClick={() =>
                  work(async () => {
                    const next = await api.call("series.read", {
                      series_id: selected,
                      cursor: catalog.next_cursor,
                    });
                    setCatalog({
                      ...next,
                      entities: [...catalog.entities, ...next.entities],
                    });
                  })
                }
              >
                次の設定を表示
              </button>
            )}
            <button
              onClick={() => {
                setEntity(undefined);
                setName("");
                setFields({});
                setDependencies([]);
              }}
            >
              新しい設定
            </button>
            <label>
              設定名
              <input
                value={name}
                maxLength={256}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              種類
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="character">人物</option>
                <option value="world">世界</option>
                <option value="place">場所</option>
                <option value="term">用語</option>
              </select>
            </label>
            {Object.entries(fields).map(([key, value]) => (
              <label key={key}>
                {key}
                <textarea
                  value={value}
                  maxLength={8192}
                  onChange={(e) =>
                    setFields({ ...fields, [key]: e.target.value })
                  }
                />
                <button
                  onClick={() => {
                    const next = { ...fields };
                    delete next[key];
                    setFields(next);
                  }}
                >
                  項目を削除
                </button>
              </label>
            ))}
            <label>
              新しい項目名
              <input
                value={field}
                maxLength={128}
                onChange={(e) => setField(e.target.value)}
              />
            </label>
            <label>
              内容
              <textarea
                value={value}
                maxLength={8192}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <button
              disabled={!field.trim()}
              onClick={() => {
                setFields({ ...fields, [field]: value });
                setField("");
                setValue("");
              }}
            >
              項目を追加
            </button>
            <button
              disabled={!name.trim()}
              onClick={() =>
                work(async () => {
                  const result = await api.call("series.entity.update", {
                    series_id: selected,
                    entity_id: entity?.data.id || crypto.randomUUID(),
                    series_revision: catalog.revision,
                    revision: entity?.revision || "",
                    name,
                    kind,
                    fields,
                  });
                  setEntity(result);
                  setCatalog(
                    await api.call("series.read", { series_id: selected }),
                  );
                })
              }
            >
              共通設定の新しい版を保存
            </button>
            {entity && (
              <>
                <button
                  disabled={bindings?.data.items.some(
                    (b: any) =>
                      b.series_id === selected &&
                      b.entity_id === entity.data.id,
                  )}
                  onClick={() =>
                    work(async () => {
                      await api.call("series.attach", {
                        project_id: p.projectId,
                        series_id: selected,
                        entity_id: entity.data.id,
                        entity_revision: entity.revision,
                        revision: bindings.revision,
                        overrides: {},
                      });
                    })
                  }
                >
                  この版を作品で参照
                </button>
                <p>
                  参照している作品：
                  {dependencies.map((d) => d.project.name).join("、") || "なし"}
                </p>
              </>
            )}
          </>
        )}
        <h3>この作品で固定した設定</h3>
        {bindings?.data.items.slice(0, 50).map((b: any) => (
          <section
            className="writing-card"
            key={`${b.series_id}:${b.entity_id}`}
          >
            <strong>
              {b.series_name} / {b.entity_name}
            </strong>
            <small> 版 {b.entity_revision.slice(0, 8)}</small>
            <div>
              <button
                onClick={() =>
                  work(async () => {
                    const v = await api.call("series.view", reference(b));
                    setView(v);
                    setOverrides(v.binding.overrides);
                    setComparison(undefined);
                  })
                }
              >
                巻の差分を確認
              </button>
              <button
                onClick={() =>
                  work(async () => {
                    const latest = await api.call("series.entity.get", {
                      series_id: b.series_id,
                      entity_id: b.entity_id,
                    });
                    setComparison(
                      await api.call("series.compare", {
                        ...reference(b),
                        new_revision: latest.revision,
                      }),
                    );
                    setResolutions({});
                  })
                }
              >
                新しい共通版と比較
              </button>
            </div>
          </section>
        ))}
        {view && (
          <section className="writing-card">
            <h3>{view.binding.entity_name}：この巻の設定</h3>
            {Object.entries(view.base.fields).map(([key, v]) => (
              <label key={key}>
                {key}
                <textarea
                  value={
                    overrides[key]?.action === "set"
                      ? overrides[key].value
                      : String(v)
                  }
                  onChange={(e) =>
                    setOverrides({
                      ...overrides,
                      [key]: { action: "set", value: e.target.value },
                    })
                  }
                />
                <button
                  onClick={() =>
                    setOverrides({ ...overrides, [key]: { action: "delete" } })
                  }
                >
                  この巻から削除
                </button>
                <button
                  onClick={() => {
                    const next = { ...overrides };
                    delete next[key];
                    setOverrides(next);
                  }}
                >
                  共通版に従う
                </button>
                {overrides[key]?.action === "delete" && (
                  <small>この巻では削除する差分です</small>
                )}
              </label>
            ))}
            <button
              onClick={() =>
                work(async () => {
                  await api.call("series.attach", {
                    ...reference(view.binding),
                    entity_revision: view.binding.entity_revision,
                    revision: bindings.revision,
                    overrides,
                  });
                  setView(undefined);
                })
              }
            >
              この巻の差分だけを保存
            </button>
          </section>
        )}
        {comparison && (
          <section className="writing-card">
            <h3>共通版の変更を確認</h3>
            {comparison.changes.map((c: any) => (
              <section key={c.field}>
                <h4>{c.field}</h4>
                <p>
                  旧共通版：{c.before.present ? c.before.value : "項目なし"}
                </p>
                <p>
                  新共通版：{c.new_base.present ? c.new_base.value : "項目なし"}
                </p>
                <p>この巻：{c.local.present ? c.local.value : "項目なし"}</p>
                {c.conflict && (
                  <label>
                    競合の採用方法
                    <select
                      value={resolutions[c.field] || ""}
                      onChange={(e) =>
                        setResolutions({
                          ...resolutions,
                          [c.field]: e.target.value,
                        })
                      }
                    >
                      <option value="">選んでください</option>
                      <option value="keep_override">この巻の差分を保持</option>
                      <option value="use_new_base">新しい共通版を採用</option>
                    </select>
                  </label>
                )}
              </section>
            ))}
            <button
              onClick={() =>
                work(async () => {
                  await api.call("series.adopt", {
                    ...reference(comparison.old.binding),
                    new_revision: comparison.latest.revision,
                    revision: bindings.revision,
                    resolutions,
                  });
                  setComparison(undefined);
                })
              }
            >
              比較した共通版をこの作品に採用
            </button>
          </section>
        )}
      </fieldset>
    </section>
  );
}
