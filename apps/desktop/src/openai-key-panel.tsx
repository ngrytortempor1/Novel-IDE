import React from "react";
import { SecureKeyPanel, type SecureKeyConfig } from "./secure-key-panel";

const config: SecureKeyConfig = {
  id: "openai",
  title: "OpenAI APIキー",
  keyLabel: "APIキー",
  inputLabel: "OpenAI APIキー",
  statusAction: "auth.status",
  saveAction: "auth.set",
  removeAction: "auth.signout",
  description:
    "キーはOSの暗号化機能で保存します。ここで保存してもAIへの送信や課金は始まりません。キーの有効性はAI実行時に確認されます。ChatGPTプランのログインとは別の設定です。",
};

export function OpenAIKeyPanel({ disabled = false }: { disabled?: boolean }) {
  return <SecureKeyPanel config={config} disabled={disabled} />;
}
