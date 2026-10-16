import { GuideButton } from "./guide-button";
import React, { useState } from "react";
import {
  japaneseIssues,
  manuscriptCharacters,
  type WritingIssue,
} from "./japanese";
export function JapanesePanel({
  content,
  jump,
}: {
  content: string;
  jump: (line: number) => void;
}) {
  const [result, setResult] = useState<{
    source: string;
    count: number;
    issues: WritingIssue[];
  }>();
  return (
    <section className="japanese-panel">
      <h3>日本語原稿の点検</h3>
      <GuideButton guide="15-05" label="日本語点検の使い方" />
      <p className="muted">
        括弧・約物の候補を表示します。作風や提出先の規則に合わせて判断してください。
      </p>
      <button
        onClick={() =>
          setResult({
            source: content,
            count: manuscriptCharacters(content),
            issues: japaneseIssues(content),
          })
        }
      >
        開いている原稿を点検
      </button>
      {result && (
        <>
          <p role="status">
            {result.source !== content
              ? "原稿が変わりました。再点検してください。"
              : `本文の文字数（空白・ルビの読みを除く）${result.count.toLocaleString()} / 400字詰め換算 約${Math.ceil(result.count / 400)}枚`}
          </p>
          {result.issues.length ? (
            <ul>
              {result.issues.map((issue, i) => (
                <li key={i}>
                  <button
                    disabled={result.source !== content}
                    onClick={() => jump(issue.line)}
                  >
                    {issue.line}行: {issue.message}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>この点検規則では候補はありません。</p>
          )}
          {result.issues.length >= 120 && <p>表示は120件までです。</p>}
        </>
      )}
      <p className="muted">
        ルビは「｜漢字《かんじ》」と入力します。プレビューとPDF・DOCX・HTML・EPUB出力で表示できます。
      </p>
    </section>
  );
}
