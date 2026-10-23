import React from "react";
import { SecureKeyPanel, type SecureKeyConfig } from "./secure-key-panel";

const config: SecureKeyConfig = {
  id: "research-search",
  title: "Brave Search APIキー",
  keyLabel: "検索APIキー",
  inputLabel: "検索APIキー",
  statusAction: "research.search_key.status",
  saveAction: "research.search_key.set",
  removeAction: "research.search_key.remove",
  description:
    "キーはOSの暗号化機能で保存します。保存・削除で現在の調査を停止します。利用する場合は調査設定から再開してください。未設定でも手元資料と指定URLの取得は利用できます。",
};

export function SearchKeyPanel({ disabled = false }: { disabled?: boolean }) {
  return <SecureKeyPanel config={config} disabled={disabled} />;
}
