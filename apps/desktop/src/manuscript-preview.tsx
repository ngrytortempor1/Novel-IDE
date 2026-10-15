import React, { useEffect, useMemo, useState } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { rubyToken, escapeRubyHtml } from "./japanese";

marked.use({
  extensions: [
    {
      name: "japaneseRuby",
      level: "inline",
      start: (source: string) => source.search(/[｜|]/u),
      tokenizer(source: string) {
        const token = rubyToken(source);
        if (token) return { type: "japaneseRuby", ...token };
      },
      renderer(token) {
        return `<ruby>${escapeRubyHtml(token.base)}<rt>${escapeRubyHtml(token.reading)}</rt></ruby>`;
      },
    },
  ],
});
// Native memory samples update the parent every second. Preserve the parsed
// document and its scroll/layout state until the actual preview HTML changes.
export const MarkdownProse = React.memo(function MarkdownProse({
  html,
}: {
  html: string;
}) {
  return <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />;
});

export function renderExtensionMarkdown(content: string) {
  return DOMPurify.sanitize(marked.parse(content) as string);
}

export function renderManuscriptMarkdown(
  content: string,
  projectId: string,
  documentPath: string,
) {
  const html = marked.parse(content, { breaks: true }) as string;
  const clean = DOMPurify.sanitize(html, {
    FORBID_TAGS: ["iframe", "object", "embed", "script", "style", "form"],
    FORBID_ATTR: ["style"],
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|novel):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
  const document = new DOMParser().parseFromString(clean, "text/html");
  document.querySelectorAll("img").forEach((image) => {
    const src = image.getAttribute("src") || "";
    if (src.startsWith("http") || src.startsWith("data:")) {
      image.remove();
      return;
    }
    try {
      image.src = new URL(
        src,
        new URL(`novel-asset://${projectId}/${documentPath}`),
      ).href;
    } catch {
      image.remove();
    }
  });
  return document.body.innerHTML;
}

/** Delay expensive parsing and discard a previous document's pending preview. */
export function useManuscriptPreview(p: {
  enabled: boolean;
  key: string;
  content: string;
  projectId: string;
  documentPath: string;
  delay: number;
}) {
  const [source, setSource] = useState({ key: "", content: "" });
  useEffect(() => {
    if (!p.enabled) {
      setSource({ key: "", content: "" });
      return;
    }
    const timer = setTimeout(
      () => setSource({ key: p.key, content: p.content }),
      p.delay,
    );
    return () => clearTimeout(timer);
  }, [p.enabled, p.key, p.content, p.delay]);
  return useMemo(
    () =>
      p.enabled && source.key === p.key
        ? renderManuscriptMarkdown(source.content, p.projectId, p.documentPath)
        : "",
    [p.enabled, p.key, p.projectId, p.documentPath, source],
  );
}
