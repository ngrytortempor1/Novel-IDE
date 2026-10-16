import { GuideButton } from "./guide-button";
import React, { useEffect, useState } from "react";
import { ReclamationPanel } from "./reclamation-panel";
export function HardwarePanel() {
  const [state, setState] = useState<any>(),
    [error, setError] = useState("");
  async function refresh() {
    setState(await window.novel.system("hardware.status"));
  }
  useEffect(() => {
    let alive = true;
    const update = () =>
      void window.novel
        .system("hardware.status")
        .then((s) => {
          if (alive) setState(s);
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    update();
    const timer = setInterval(update, 2000);
    const off = window.novel.onEvent((m) => {
      if (m.event === "hardware-state") setState(m.data);
    });
    return () => {
      alive = false;
      clearInterval(timer);
      off();
    };
  }, []);
  async function run(action: string, p: object) {
    setError("");
    try {
      await window.novel.system(action, p);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!state)
    return (
      <section aria-label="端末に合わせた調整">
        <h3>端末に合わせた調整</h3>
        {error && <p role="alert">{error}</p>}
      </section>
    );
  const labels: Record<string, string> = {
    retrieval: "保存済み原稿の取得",
    display: "表示・入力",
    export: "組版の速度",
    reader: "記事の解析",
    storage: "保存先の速度",
  };
  const stages: Record<string, string> = {
    unmeasured: "未計測",
    provisional: "初期設定",
    calibrated: "計測済み",
    stale: "条件変更・再確認待ち",
  };
  const override = (values: object, enabled?: boolean) =>
    run("hardware.override", {
      expected_profile_revision: state.profile.profile_revision,
      values: { ...state.profile.overrides, ...values },
      ...(enabled === undefined ? {} : { enabled }),
    });
  return (
    <section className="self-care" aria-label="端末に合わせた調整">
      <GuideButton guide="28-10" label="端末調整の使い方" />
      <h3>端末に合わせた調整</h3>
      <p className="muted">
        起動を待たせず保守的な設定から始めます。合成原稿で読み込んだ原稿の保持量を比較し、差が小さい場合は現在の設定を保ちます。
      </p>
      <p>
        {state.machine.ram_bytes === null
          ? "メモリ容量は不明"
          : `メモリ約${Math.round(state.machine.ram_bytes / 1024 ** 3)} GiB`}{" "}
        · {state.mode === "reduced" ? "負荷を抑えて運転中" : "通常運転"}
      </p>
      <label>
        <input
          type="checkbox"
          checked={state.profile.enabled}
          onChange={(e) => void override({}, e.target.checked)}
        />
        自動で計測・整理する
      </label>
      <p>
        表示・入力、組版、記事解析、保存先の速度は個別に未計測と表示します。取得の計測をアプリ全体の最適化結果として扱いません。
      </p>
      <ul>
        {Object.entries(state.profile.groups).map(
          ([key, value]: [string, any]) => (
            <li key={key}>
              {labels[key]}：{stages[value.state]} — {value.reason}
            </li>
          ),
        )}
      </ul>
      {state.calibration.message && (
        <p role="status">{state.calibration.message}</p>
      )}
      {state.notices.map((notice: string, i: number) => (
        <p key={i}>{notice}</p>
      ))}
      <div className="button-row">
        <button
          disabled={state.calibration.running || !state.safe_to_calibrate}
          onClick={() => void run("hardware.calibrate", { mode: "quick" })}
        >
          端末に合わせて調整
        </button>
        <button
          disabled={!state.calibration.running}
          onClick={() => void run("hardware.cancel", {})}
        >
          調整を中止
        </button>
        <button
          onClick={() =>
            void run("hardware.reset", {
              expected_profile_revision: state.profile.profile_revision,
            })
          }
        >
          端末設定を初期値へ
        </button>
      </div>
      {!state.safe_to_calibrate && (
        <p className="muted">
          原稿を保存して、入力や作業が落ち着いてから調整できます。
        </p>
      )}
      <label>
        検索結果の待ち時間
        <select
          value={state.settings.searchDebounceMs}
          onChange={(e) =>
            void override({ searchDebounceMs: Number(e.target.value) })
          }
        >
          <option value={150}>短め</option>
          <option value={250}>標準</option>
          <option value={400}>長め</option>
        </select>
      </label>
      <ReclamationPanel />
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
