// Dedicated, killable process: a Promise deadline cannot stop synchronous parsing.
import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import createDOMPurify from "dompurify";
import Turndown from "turndown";
import { createInterface } from "node:readline";
let consumed = false;
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  if (consumed) return;
  consumed = true;
  let dom: JSDOM | undefined;
  try {
    if (Buffer.byteLength(line) > 2 * 1024 * 1024 + 32768)
      throw new Error("LIMIT: Reader入力の上限です");
    const p = JSON.parse(line),
      url = new URL(p.url);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error("NETWORK: 資料URLが不正です");
    if (
      typeof p.html !== "string" ||
      Buffer.byteLength(p.html) > 2 * 1024 * 1024
    )
      throw new Error("LIMIT: HTMLは2 MiBまでです");
    // Neither runScripts nor resources is enabled; no network or page code runs.
    dom = new JSDOM(p.html, { url: url.href });
    if (dom.window.document.getElementsByTagName("*").length > 30000)
      throw new Error("LIMIT: HTML要素は30,000件までです");
    for (const el of dom.window.document.querySelectorAll(
      "script,style,iframe,form,input,textarea,select,button,object,embed,img,video,audio",
    ))
      el.remove();
    const article = new Readability(dom.window.document, {
      maxElemsToParse: 30000,
      disableJSONLD: true,
      charThreshold: 100,
    }).parse();
    if (!article?.content)
      throw new Error(
        "READER: 本文を抽出できませんでした。通常表示を利用してください",
      );
    const purifier = createDOMPurify(dom.window as any);
    const html = purifier.sanitize(article.content, {
      ALLOWED_TAGS: [
        "p",
        "br",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "blockquote",
        "ul",
        "ol",
        "li",
        "strong",
        "em",
        "ruby",
        "rt",
        "rp",
        "a",
        "pre",
        "code",
        "hr",
        "table",
        "thead",
        "tbody",
        "tr",
        "td",
        "th",
        "div",
        "span",
      ],
      ALLOWED_ATTR: ["href", "title", "lang"],
      ALLOW_DATA_ATTR: false,
    });
    const clean = dom.window.document.createElement("article");
    clean.innerHTML = html;
    for (const a of clean.querySelectorAll("a")) {
      try {
        const link = new URL(a.getAttribute("href") || "", url);
        if (
          !["http:", "https:"].includes(link.protocol) ||
          link.username ||
          link.password
        )
          throw new Error();
        a.setAttribute("href", link.href);
      } catch {
        a.removeAttribute("href");
      }
    }
    const output = {
      title: (article.title || p.title || "").slice(0, 512),
      html: clean.innerHTML,
      markdown: new Turndown({
        headingStyle: "atx",
        codeBlockStyle: "fenced",
      }).turndown(clean.innerHTML),
      text: clean.textContent || "",
    };
    if (Buffer.byteLength(JSON.stringify(output)) > 2 * 1024 * 1024)
      throw new Error("LIMIT: Reader本文の上限です");
    process.stdout.write(JSON.stringify({ result: output }) + "\n", () =>
      process.exit(0),
    );
  } catch (e: any) {
    process.stdout.write(
      JSON.stringify({ error: String(e.message || e).slice(0, 1024) }) + "\n",
      () => process.exit(1),
    );
  } finally {
    dom?.window.close();
    input.close();
  }
});
