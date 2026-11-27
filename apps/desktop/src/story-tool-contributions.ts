export const storyToolLabels = {
  scene: "場面インスペクター",
  views: "保存ビュー",
  matrix: "構成マトリクス",
  templates: "資料テンプレート",
  origins: "文章の由来",
  variants: "別案比較",
  transform: "場面の分割・結合",
};
export type StoryTool = keyof typeof storyToolLabels;
export const aiActions = [
  "短くする",
  "会話の調子を見直す",
  "描写を補う",
  "別表現を考える",
  "視点の逸脱を確認する",
];
export const projectTemplates: Record<string, [string, string, string][]> = {
  blank: [],
  "plot-short": [
    [
      "note",
      "プロット",
      "# あらすじ・プロット\n\n# 登場人物\n\n# 世界観・メモ\n",
    ],
    ["scene", "本文", ""],
  ],
  short: [
    ["chapter", "短編", ""],
    ["scene", "最初の場面", ""],
  ],
  long: [
    ["part", "第一部", ""],
    ["chapter", "序盤", ""],
    ["scene", "始まり", ""],
    ["part", "第二部", ""],
    ["chapter", "中盤", ""],
    ["scene", "転換", ""],
    ["part", "第三部", ""],
    ["chapter", "終盤", ""],
    ["scene", "結末", ""],
  ],
  serial: [
    ["chapter", "第1話", ""],
    ["scene", "最初の場面", ""],
    ["note", "連載の方針", "# テーマ\n\n# ゴール\n\n# 次話への引き\n"],
  ],
};
export const projectTemplateLabels: Record<string, string> = {
  blank: "白紙",
  "plot-short": "プロット集約・短編（フラット）",
  short: "短編",
  long: "長編・三部構成",
  serial: "連載",
};
