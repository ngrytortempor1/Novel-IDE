import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { firstBy, childrenByParent } from "../dist/collection-index.mjs";
import { unclosedFenceOffset, stripLinkText } from "../dist/markdown-scans.mjs";
import { readPiFrames } from "../dist/pi-harness.mjs";
import { createQuoteMatcher } from "../scripts/quote-matcher.mjs";
import { productionDependencyIds } from "../scripts/dependency-graph.mjs";

function enumerate(alphabet, depth, visit, prefix = "") {
  visit(prefix);
  if (depth)
    for (const char of alphabet)
      enumerate(alphabet, depth - 1, visit, prefix + char);
}

test("A09–A13: indices keep first match, stable sibling order and original selected/plugin order", () => {
  for (let seed = 0; seed < 100; seed++) {
    const nodes = Array.from({ length: 80 }, (_, i) => ({
      id: `n${i % 23}`,
      parent: `n${(seed + i) % 11}`,
      title: i ? `本文${i}` : "",
      order: (seed + i) % 4,
    }));
    const first = firstBy(nodes, (n) => n.id),
      children = childrenByParent(nodes);
    for (const id of [...nodes.map((n) => n.id), "absent", "", undefined])
      assert.equal(
        first.get(id),
        nodes.find((n) => n.id === id),
      );
    for (const parent of [...nodes.map((n) => n.parent), "absent", ""])
      assert.deepEqual(
        children.get(parent) || [],
        nodes
          .filter((n) => n.parent === parent)
          .sort((a, b) => a.order - b.order),
      );
    const selected = ["n4", "n2", "n4", "n7"],
      allowed = new Set(selected);
    assert.deepEqual(
      nodes.filter((n) => allowed.has(n.id)),
      nodes.filter((n) => selected.includes(n.id)),
    );
    assert.deepEqual(selected, ["n4", "n2", "n4", "n7"]);
  }
});

test("A17: linear fence scan preserves the old regex offset across all whitespace and line boundaries", () => {
  const check = (text) => {
    const fences = [...text.matchAll(/^\s*```/gm)];
    assert.equal(
      unclosedFenceOffset(text),
      fences.length % 2 ? fences.at(-1).index : null,
      JSON.stringify(text),
    );
  };
  enumerate(["`", " ", "a", "\n", "\r", "\u2028", "\u00a0"], 6, check);
  for (const space of [
    "\t",
    "\v",
    "\f",
    "\ufeff",
    "\u2000",
    "\u200a",
    "\u2029",
    "\u3000",
  ])
    for (const n of [0, 1, 4, 10])
      check(`${space.repeat(n)}\r\n${space}\`\`\`\`\n日本語𠮷\n${space}\`\`\``);
  assert.equal(unclosedFenceOffset(" \n".repeat(100_000)), null);
  assert.equal(unclosedFenceOffset(" \n".repeat(100_000) + "```"), 0);
});

test("A18: link removal matches malformed/nested/image/Unicode string-level regex semantics", () => {
  const check = (text) =>
    assert.equal(
      stripLinkText(text),
      text.replace(/!?\[[^\]]*\]\([^)]*\)/g, ""),
      JSON.stringify(text),
    );
  enumerate(["[", "]", "(", ")", "!", "a", "\n"], 6, check);
  for (const text of [
    "前![日本語𠮷](url)後",
    "[[a](u)![](v)",
    "![\r\n日本](改行\n)",
    "\\[x](y)",
    "[a]x[b](u)",
    "[a](unclosed[b](ok)",
    "[!![x](y)後",
    "!![x](y)",
  ])
    check(text);
  assert.equal(stripLinkText("[".repeat(100_000)), "[".repeat(100_000));
});

// Frozen 1.2.1 framing reference, retained only to compare observable behavior.
function legacyFrames(stream, receive, fail) {
  let pending = Buffer.alloc(0),
    failed = false;
  stream.on("data", (chunk) => {
    if (failed) return;
    pending = Buffer.concat([pending, chunk]);
    while (true) {
      const end = pending.indexOf(10);
      if (end < 0) break;
      if (end > 2 * 1024 * 1024) {
        failed = true;
        fail(new Error("BUDGET: PiのJSON行が大きすぎます"));
        pending = Buffer.alloc(0);
        return;
      }
      const frame = pending.subarray(0, end);
      pending = pending.subarray(end + 1);
      try {
        receive(JSON.parse(frame.toString("utf8")));
      } catch {
        failed = true;
        fail(new Error("PROTOCOL: Piの応答形式が不正です"));
        pending = Buffer.alloc(0);
        return;
      }
    }
    if (pending.length > 2 * 1024 * 1024) {
      failed = true;
      pending = Buffer.alloc(0);
      fail(new Error("BUDGET: PiのJSON行が大きすぎます"));
    }
  });
  stream.on("end", () => {
    if (!failed && pending.length)
      fail(new Error("PROTOCOL: Piの応答が途中で終了しました"));
    pending = Buffer.alloc(0);
  });
}
function frames(reader, chunks, throws = false) {
  const stream = new EventEmitter(),
    events = [];
  reader(
    stream,
    (value) => {
      events.push(value);
      if (throws) throw Error("callback");
    },
    (e) => events.push(e.message),
  );
  for (const chunk of chunks) stream.emit("data", chunk);
  stream.emit("end");
  return events;
}
test("A14: UTF-8 splits, CRLF, callback errors, EOF and exact byte limits match legacy events", () => {
  const check = (chunks, throws = false) =>
    assert.deepEqual(
      frames(readPiFrames, chunks, throws),
      frames(legacyFrames, chunks, throws),
    );
  for (const value of [
    "",
    "\n",
    "{}\n",
    '{"text":"日本語𠮷😀"}\r\n{}\n',
    "{}\ninvalid\n{}\n",
    "{}\n{",
    "{}\r\n\r\n{}",
  ]) {
    const bytes = Buffer.from(value);
    for (let a = 0; a <= bytes.length; a++)
      for (let b = a; b <= bytes.length; b++)
        check([bytes.subarray(0, a), bytes.subarray(a, b), bytes.subarray(b)]);
    check([...bytes].map((b) => Buffer.from([b])));
    check([bytes], true);
  }
  const limit = 2 * 1024 * 1024;
  for (const extra of [-1, 0, 1]) {
    const body = Buffer.from('{"x":"' + "a".repeat(limit - 8 + extra) + '"}');
    for (const ending of ["", "\n", "\r\n"])
      check([
        Buffer.from("{}\n"),
        body.subarray(0, 17),
        Buffer.concat([body.subarray(17), Buffer.from(ending + "{}\n")]),
      ]);
  }
});
test("A14: fragmented frames copy bytes once rather than copying every unfinished prefix", () => {
  const body = Buffer.from('{"x":"' + "a".repeat(32768) + '"}\n');
  const chunks = Array.from({ length: Math.ceil(body.length / 16) }, (_, i) =>
    body.subarray(i * 16, (i + 1) * 16),
  );
  const concat = Buffer.concat;
  const measure = (reader) => {
    let copied = 0;
    Buffer.concat = (pieces, length) => {
      copied += length ?? pieces.reduce((n, p) => n + p.length, 0);
      return concat(pieces, length);
    };
    try {
      assert.equal(frames(reader, chunks).length, 1);
      return copied;
    } finally {
      Buffer.concat = concat;
    }
  };
  const previous = measure(legacyFrames),
    current = measure(readPiFrames);
  assert.equal(current, body.length - 1);
  assert.ok(previous > current * 1000, `${previous} -> ${current}`);
});

test("A15: head-index FIFO preserves workspace/dev-edge/duplicate/cycle visitation order", () => {
  for (let seed = 0; seed < 100; seed++) {
    const graph = new Map(
      Array.from({ length: 24 }, (_, i) => [
        `p${i}`,
        {
          deps: Array.from({ length: 4 }, (_, j) => ({
            pkg: `p${(i * 7 + j + seed) % 24}`,
            dep_kinds: [{ kind: j % 3 ? null : "dev" }],
          })),
        },
      ]),
    );
    const members = ["p0", "p2", "p0"],
      old = new Set(members),
      queue = [...old];
    while (queue.length)
      for (const dependency of graph.get(queue.shift())?.deps || []) {
        if (
          !dependency.dep_kinds.some((k) => k.kind !== "dev") ||
          old.has(dependency.pkg)
        )
          continue;
        old.add(dependency.pkg);
        queue.push(dependency.pkg);
      }
    assert.deepEqual([...productionDependencyIds(graph, members)], [...old]);
  }
});

test("A16: cached Unicode ranges preserve slice-before-normalization, missing sources and lazy matching", () => {
  const docs = {
    a: "前𠮷😀**引用**｜吾輩《わがはい》とé後",
    b: "__別引用__\n｜猫《ねこ》である",
  };
  const plain = (text) =>
    text.replace(/\*\*|__/g, "").replace(/[｜|]([^《\s]+)《[^》]+》/g, "$1");
  const match = createQuoteMatcher(docs);
  for (const start of [undefined, -100, -3, -1, 0, 1, 2, 6, 20, 100])
    for (const end of [undefined, -3, -1, 0, 1, 7, 20, 100]) {
      const sources = ["absent", "a", "b", "a"].map((node_id) => ({
        node_id,
        start,
        end,
      }));
      for (const quoted of [
        [],
        ["𠮷"],
        ["引用"],
        ["吾輩"],
        ["｜吾輩《わがはい》"],
        ["**引用**"],
        ["wrong", "猫"],
        [""],
        ["é"],
      ])
        for (const cited of [[], ["absent"], ["a", "a"], ["b", "a"]]) {
          const expected = quoted.some((q) =>
            sources.some(
              (s) =>
                cited.includes(s.node_id) &&
                plain(
                  Array.from(docs[s.node_id] || "")
                    .slice(s.start, s.end)
                    .join(""),
                ).includes(plain(q)),
            ),
          );
          assert.equal(match(quoted, sources, cited), expected);
        }
    }
  let reads = 0;
  const lazy = createQuoteMatcher({
    get a() {
      reads++;
      return "日本語𠮷";
    },
    get untouched() {
      throw Error("must stay lazy");
    },
  });
  for (let i = 0; i < 20; i++)
    assert.equal(
      lazy(
        ["日本語"],
        [{ node_id: "a", start: 0, end: 3 }, { node_id: "untouched" }],
        ["a", "untouched"],
      ),
      true,
    );
  assert.equal(reads, 1);
});
