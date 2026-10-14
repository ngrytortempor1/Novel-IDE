const plain = (text) =>
  text.replace(/\*\*|__/g, "").replace(/[｜|]([^《\s]+)《[^》]+》/g, "$1");

// Invocation-local caches over already loaded documents. Slice in Unicode
// codepoints before normalizing; never cache files or infer missing evidence.
export function createQuoteMatcher(documents) {
  const characters = new Map(),
    ranges = new Map();
  const excerpt = (source) => {
    const id = source.node_id;
    let starts = ranges.get(id);
    if (!starts) ranges.set(id, (starts = new Map()));
    let ends = starts.get(source.start);
    if (!ends) starts.set(source.start, (ends = new Map()));
    if (!ends.has(source.end)) {
      if (!characters.has(id))
        characters.set(id, Array.from(documents[id] || ""));
      ends.set(
        source.end,
        plain(characters.get(id).slice(source.start, source.end).join("")),
      );
    }
    return ends.get(source.end);
  };
  return (quotations, sources, citedIds) => {
    const cited = new Set(citedIds);
    return quotations.some((quote) => {
      // Lazy normalization preserves the old some/short-circuit order.
      let normalized;
      return sources.some((source) => {
        if (!cited.has(source.node_id)) return false;
        const text = excerpt(source);
        normalized ??= plain(quote);
        return text.includes(normalized);
      });
    });
  };
}
