import React, { useEffect, useState } from "react";

type Choice = { id: string; name: string; reasoning: boolean };
export function OpenAIModelSelect(p: { model: string; disabled?: boolean; change(model: string): void }) {
  const [models, setModels] = useState<Choice[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setFailed(false);
    window.novel.system("ai.models", { provider: "openai" }).then(
      (value) => { if (current) setModels(value); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [retry]);
  const known = models?.some((model) => model.id === p.model);
  return <div>
    <label>モデル名
      <select aria-label="モデル名" value={p.model} disabled={p.disabled || !models?.length}
        onChange={(event) => p.change(event.target.value)}>
        {!known && <option value={p.model} disabled>{p.model || "モデルを選択"}{models && "（未登録）"}</option>}
        {models?.map((model) => <option key={model.id} value={model.id}>{model.name} · {model.id}</option>)}
      </select>
    </label>
    {failed ? <p role="alert">モデル一覧を読み込めませんでした。
      <button disabled={p.disabled} onClick={() => setRetry((value) => value + 1)}>モデル一覧を再取得</button>
    </p> : !models ? <p className="muted">モデル一覧を確認中…</p> : <p className="muted">
      アプリが対応するモデルです。アカウントの利用権限はAI実行時に確認します。
      {!known && " 保存済みのモデルは未登録です。一覧から選んでください。"}
    </p>}
  </div>;
}
