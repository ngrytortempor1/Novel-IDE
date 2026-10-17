const recovery: Record<string, string> = {
  SETTINGS: "設定を退避して初期化できます。作品と原稿は保持します。",
  IO: "保存先の空き容量と書き込み権限を確認して再試行してください。",
  CONFLICT:
    "差分を確認し、外部版の再読込か未保存分の別文書保存を選んでください。",
  CORE_STOPPED: "未保存の本文を保持しています。Coreへ再接続してください。",
  TIMEOUT:
    "処理状況を確認してください。保存の場合は本文を保持して再接続・再試行できます。",
  ENGINE:
    "書き出しツールが起動できません。WindowsではPDF用ランタイムの導入状況を確認してください。",
  FONT: "出力設定のフォント名を確認してください。",
  PERMISSION: "操作対象と承認した権限を確認してください。",
  PATH: "作品内の有効なファイル・資料を指定してください。",
  LIMIT: "対象範囲やデータ量を減らして再試行してください。",
  BUSY: "実行中の処理が終わるか、キャンセルしてから再試行してください。",
  MODEL: "モデルの接続先・認証・利用制限を確認してください。",
  STALE: "原稿・資料・構成の現在版を確認し、保存してから再点検してください。",
  ENCODING:
    "資料の文字コードを確認してください。取得に失敗した本文を正常な原資料として扱いません。",
  READER: "通常表示で元資料を確認し、対応する資料を再投入してください。",
  BUDGET: "背景処理の共有利用枠と待機理由を確認してください。",
  GIT: "変更の有無とGitの状態を確認してください。ローカルcommitはサーバーへの送信ではありません。",
  PLUGIN_TIMEOUT: "プラグインを停止しました。本文の編集と保存は続けられます。",
  PLUGIN_CRASH:
    "プラグインの異常を隔離しました。本文の編集と保存は続けられます。",
};
/** Electron adds transport prefixes; classify only explicit uppercase codes. */
export function describeError(value: unknown): {
  code: string;
  message: string;
} {
  const raw =
    value instanceof Error ? value.message : String(value ?? "不明なエラー");
  const coded = raw.match(/(?:^|\b)([A-Z][A-Z_]{1,39}):\s*/);
  if (!coded) return { code: "INTERNAL", message: raw.slice(0, 2000) };
  const code = coded[1];
  const detail = raw.slice(coded.index! + coded[0].length).slice(0, 2000);
  return {
    code,
    message: `${code}: ${detail}${recovery[code] ? ` ${recovery[code]}` : ""}`,
  };
}
