import React, { useEffect, useMemo, useState } from "react";
import { marked, type TokensList } from "marked";
import DOMPurify from "dompurify";
import { rubyToken, boutenToken, escapeRubyHtml } from "./japanese";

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
    {
      name: "japaneseBouten",
      level: "inline",
      start: (source: string) => source.indexOf("《《"),
      tokenizer(source: string) {
        const token = boutenToken(source);
        if (token) return { type: "japaneseBouten", ...token };
      },
      renderer(token) {
        return `<em class="novel-bouten">${escapeRubyHtml(token.text)}</em>`;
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
  return sanitizeManuscriptHTML(html, projectId, documentPath);
}
function sanitizeManuscriptHTML(
  html: string,
  projectId: string,
  documentPath: string,
  combineDigits = false,
) {
  const clean = DOMPurify.sanitize(html, {
    FORBID_TAGS: ["iframe", "object", "embed", "script", "style", "form"],
    FORBID_ATTR: ["style"],
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|novel):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
  const document = new DOMParser().parseFromString(clean, "text/html");
  if (combineDigits) {
    const walker = document.createTreeWalker(document.body, 4);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    for (const node of texts) {
      if (node.parentElement?.closest("pre,code,rt")) continue;
      const text = node.textContent || "";
      const matches = [...text.matchAll(/(?<!\d)\d{2}(?!\d)/g)];
      if (!matches.length) continue;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      for (const match of matches) {
        fragment.append(
          document.createTextNode(text.slice(cursor, match.index)),
        );
        const span = document.createElement("span");
        span.className = "novel-tcy";
        span.textContent = match[0];
        fragment.append(span);
        cursor = match.index + match[0].length;
      }
      fragment.append(document.createTextNode(text.slice(cursor)));
      node.replaceWith(fragment);
    }
  }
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

export function renderNavigableManuscript(
  content: string,
  projectId: string,
  documentPath: string,
) {
  const normalized = content.replace(/\r\n?/g, "\n");
  const options = { ...marked.defaults, breaks: true };
  const tokens = marked.lexer(normalized, options);
  let cursor = 0,
    line = 1;
  const html = tokens
    .map((token) => {
      const start = normalized.indexOf(token.raw, cursor);
      if (start < 0) return "";
      for (let i = cursor; i < start; i++) if (normalized[i] === "\n") line++;
      const sourceLine = line;
      for (const char of token.raw) if (char === "\n") line++;
      cursor = start + token.raw.length;
      const chunk = [token] as TokensList;
      chunk.links = tokens.links;
      return token.type === "space"
        ? ""
        : `<div data-source-line="${sourceLine}" tabindex="0" role="group" aria-label="原稿${sourceLine}行目">${marked.parser(chunk, options)}</div>`;
    })
    .join("");
  return sanitizeManuscriptHTML(html, projectId, documentPath, true);
}

export function useNavigablePreview(p: {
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
  const html = useMemo(
    () =>
      p.enabled && source.key === p.key
        ? renderNavigableManuscript(source.content, p.projectId, p.documentPath)
        : "",
    [p.enabled, p.key, p.projectId, p.documentPath, source],
  );
  return {
    html,
    content: source.content,
    updating: source.key !== p.key || source.content !== p.content,
  };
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
