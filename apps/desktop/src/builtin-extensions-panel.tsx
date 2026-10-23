import React, { useState } from "react";
import {
  builtinEntries,
  type Feature,
  type FeatureSettings,
} from "./builtin-extensions";

export function BuiltinExtensionsPanel(p: {
  features: FeatureSettings;
  changeFeature(key: Feature, enabled: boolean): void;
}) {
  const [query, setQuery] = useState("");
  const matches = builtinEntries.filter(([, extension]) =>
    `${extension.id} ${extension.name} ${extension.description}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <section aria-label="同梱拡張" className="builtin-extensions">
      <h3>同梱拡張</h3>
      <p className="muted">
        アプリに含まれる追加機能です。設定画面のオン・オフと連動します。保存済みの原稿と設定は保持します。
      </p>
      <input
        aria-label="同梱拡張を検索"
        type="search"
        placeholder="名前・機能で検索"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {matches.map(([key, extension]) => (
        <article key={extension.id} data-builtin-extension={extension.id}>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={p.features[key]}
              onChange={(e) => p.changeFeature(key, e.target.checked)}
            />
            {extension.name}
          </label>
          <p className="muted">{extension.description}</p>
          <small>{extension.id}</small>
        </article>
      ))}
      {!matches.length && <p role="status">一致する同梱拡張はありません。</p>}
      <p className="muted">
        編集・保存・復旧・メモリ保護は本体の機能として常に利用できます。
      </p>
    </section>
  );
}
