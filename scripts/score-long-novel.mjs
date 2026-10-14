// Re-score captured, real model responses without performing or substituting inference.
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(".tool-cache/v1.2.1-live");
const output = path.resolve("docs/quality/v1.2.1");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json")));
const documents = Object.fromEntries(
  manifest.scenes.map((scene) => [
    scene.id,
    fs.readFileSync(
      path.join(root, "workspace/projects", manifest.project_id, scene.path),
      "utf8",
    ),
  ]),
);
const inputs = process.argv.slice(2);
if (!inputs.length) throw new Error("Specify captured real-AI report paths");
const reports = inputs.map((file) => JSON.parse(fs.readFileSync(file)));
const cases = new Map();
for (const report of reports) {
  if (
    report.source_sha256 !== manifest.source_sha256 ||
    report.normalization_version !== manifest.normalization_version
  )
    throw new Error("Corpus mismatch");
  for (const item of report.cases) {
    const plain = (text) =>
      text.replace(/\*\*|__/g, "").replace(/[｜|]([^《\s]+)《[^》]+》/g, "$1");
    if (item.id !== "unsupported")
      item.exact_quote_and_source_check = item.quotations.some((quote) =>
        (item.read_ranges || []).some(
          (source) =>
            item.cited_source_ids.includes(source.node_id) &&
            plain(
              Array.from(documents[source.node_id] || "")
                .slice(source.start, source.end)
                .join(""),
            ).includes(plain(quote)),
        ),
      );
    cases.set(item.id, {
      ...item,
      model: report.model,
      inference_started_at: report.started_at,
    });
  }
}
const ordered = ["opening-name", "owner-health", "ending", "unsupported"]
  .map((id) => cases.get(id))
  .filter(Boolean);
const completed =
  ordered.length === 4 && ordered.every((item) => item.terminal === "done");
const passed =
  completed &&
  ordered.every(
    (item) => item.keyword_check && item.exact_quote_and_source_check !== false,
  );
const report = {
  version: "1.2.1",
  provider: "chatgpt-plan",
  models: [...new Set(ordered.map((item) => item.model))],
  source_sha256: manifest.source_sha256,
  normalization_version: manifest.normalization_version,
  source_codepoints: manifest.prose_codepoints,
  scope_document_count: manifest.scenes.length,
  inputs,
  status: passed
    ? "passed"
    : completed
      ? "measured_with_failures"
      : "not_completed",
  cases: ordered,
  scored_at: new Date().toISOString(),
  limitations: ["One public-domain novel and a few cases across different models and progressive candidates; no general or per-model accuracy guarantee", "A familiar novel may be present in model training; exact retrieved quotations and source IDs are checked separately", "Completed cases are reported alongside retained failed, partial and interrupted attempts"],
};
fs.writeFileSync(
  path.join(output, "real-ai-validation.json"),
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  JSON.stringify({
    status: report.status,
    cases: ordered.map(
      ({ id, keyword_check, exact_quote_and_source_check }) => ({
        id,
        keyword_check,
        exact_quote_and_source_check,
      }),
    ),
  }),
);
