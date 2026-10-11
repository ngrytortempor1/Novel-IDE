import React, { useEffect, useRef, useState } from "react";
import { documentHeadings } from "./document-headings";

export function DocumentOutline({
  content,
  jump,
}: {
  content: string;
  jump: (line: number) => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const [headings, setHeadings] = useState<ReturnType<typeof documentHeadings>>(
    { entries: [], truncated: false },
  );
  useEffect(() => {
    if (!open) {
      setHeadings({ entries: [], truncated: false });
      return;
    }
    const timer = setTimeout(
      () => setHeadings(documentHeadings(content, query)),
      200,
    );
    return () => clearTimeout(timer);
  }, [open, content, query]);
  const close = () => {
    if (details.current) details.current.open = false;
    details.current?.querySelector<HTMLElement>("summary")?.focus();
  };
  return (
    <details
      className="document-outline"
      ref={details}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
    >
      <summary>見出し</summary>
      {open && (
        <nav aria-label="本文の見出し">
          <input
            aria-label="見出しを絞り込む"
            value={query}
            maxLength={200}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="見出しを検索…"
          />
          <div className="document-outline-items">
            {headings.entries.map((heading) => (
              <button
                key={heading.line}
                style={{ paddingLeft: 10 + (heading.level - 1) * 10 }}
                onClick={() => {
                  close();
                  jump(heading.line);
                }}
              >
                <span>{heading.title}</span>
                <small>{heading.line}行</small>
              </button>
            ))}
          </div>
          {!headings.entries.length && <p>該当する見出しはありません。</p>}
          {headings.truncated && (
            <p>先頭256件を表示。検索語を追加して絞り込めます。</p>
          )}
        </nav>
      )}
    </details>
  );
}
