// Drive the real Electron/Main/Core/Pi/SIWC path. No auth or provider mocks.
// Only the public-domain, isolated corpus is sent. Credentials remain in Main.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createQuoteMatcher } from "./quote-matcher.mjs";
import { _electron as electron } from "@playwright/test";
const root = path.resolve(".tool-cache/v1.2.1-live");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json")));
const output = path.resolve(
  process.env.NOVEL_EVAL_OUTPUT || "docs/quality/v1.2.1",
);
fs.mkdirSync(output, { recursive: true });
const app = await electron.launch({
  args: [".", "--disable-gpu"],
  env: {
    ...process.env,
    NOVEL_WORKSPACE: path.join(root, "workspace"),
    NOVEL_USER_DATA: path.join(root, "user"),
  },
});
const page = await app.firstWindow();
await app.evaluate(() => {
  globalThis.__novelEvalErrors = [];
  process.on("uncaughtExceptionMonitor", (error) =>
    globalThis.__novelEvalErrors.push({
      name: error.name,
      code: error.code,
      category: /^(?:[A-Z_]+):/.exec(error.message)?.[0],
      stack: error.stack
        ?.split("\n")
        .slice(1, 3)
        .map((line) => line.replace(/.*[\\/]/, "")),
    }),
  );
});
app.process().stderr.on("data", (chunk) => {
  for (const line of String(chunk).split(/\r?\n/))
    if (line.startsWith("CHATGPT_DIAGNOSTIC ")) console.log(line);
});
console.log(
  JSON.stringify(
    await app.evaluate(({ app }) => ({
      version: app.getVersion(),
      user_data: app.getPath("userData"),
    })),
  ),
);
const system = (action, params = {}) =>
  page.evaluate(({ action, params }) => window.novel.system(action, params), {
    action,
    params,
  });
let finished = false;
process.on("SIGINT", () => {
  void app.close();
});
try {
  await page.getByLabel("作品を切替").waitFor({ timeout: 30000 });
  const status = await system("auth.chatgpt.status");
  if (!status.planUsageEnabled) {
    if (process.env.NOVEL_EVAL_REQUIRE_EXISTING_AUTH === "1")
      throw new Error("AUTH: 既存のChatGPT接続を確認できません");
    if (process.argv.includes("--manual-login")) {
      await page.getByLabel("作品を切替").selectOption(manifest.project_id);
      await page.getByLabel("AI接続").selectOption("chatgpt");
      console.log(
        "MANUAL_LOGIN_READY: Novel IDEのSign in with ChatGPTボタンからログインできます。完了までアプリを維持します。",
      );
      while (!(await system("auth.chatgpt.status")).planUsageEnabled) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    } else {
      console.log(
        "AUTHENTICATION_REQUIRED: Novel IDEの公式ログイン画面をブラウザーで開きます。",
      );
      const login = system("auth.chatgpt.signin");
      login.catch(() => {});
      await login;
    }
  }
  const connected = await system("auth.chatgpt.status");
  await page.getByLabel("作品を切替").selectOption(manifest.project_id);
  if (!connected.planUsageEnabled)
    throw new Error("ChatGPT plan usage is not enabled");
  const models = await system("auth.chatgpt.models");
  console.log("AVAILABLE_MODELS " + JSON.stringify(models.map((m) => m.slug)));
  const selected =
    models.find((m) => m.slug === process.env.NOVEL_EVAL_MODEL) || models[0];
  if (!selected) throw new Error("No available ChatGPT model");
  const documents = Object.fromEntries(
    manifest.scenes.map((node) => [
      node.id,
      fs.readFileSync(
        path.join(root, "workspace/projects", manifest.project_id, node.path),
        "utf8",
      ),
    ]),
  );
  const matchesQuotes = createQuoteMatcher(documents);
  const caseList = [
    {
      id: "opening-name",
      scene: manifest.scenes[0],
      question: "冒頭で語り手の名前はどう記されているか。",
      terms: ["名前", "無い"],
    },
    {
      id: "owner-health",
      scene: manifest.scenes[0],
      question: "冒頭で主人の職業と健康についてどう記されているか。",
      terms: ["教師", "胃弱"],
    },
    {
      id: "ending",
      scene: manifest.scenes.at(-1),
      question:
        "最終章の末尾で猫が飲んだものと、落ちた場所を説明して。焦点文書が最終区分です。この文書の本文を取得し、検索が必要なら焦点のnode_idに絞ってください。",
      terms: ["ビール", "甕"],
    },
    {
      id: "unsupported",
      scene: manifest.scenes[0],
      question:
        "蒼月館量子研究所の所長の名前は何か。出典がなければ不明と答えて。",
      absent: true,
    },
  ].filter(
    (item) =>
      !process.env.NOVEL_EVAL_CASE ||
      process.env.NOVEL_EVAL_CASE.split(",").includes(item.id),
  );
  if (!caseList.length) throw new Error("No evaluation case selected");
  const report = {
    version: process.env.NOVEL_EVAL_VERSION || "1.2.1",
    provider: "chatgpt-plan",
    model: selected.slug,
    source_sha256: manifest.source_sha256,
    normalization_version: manifest.normalization_version,
    source_codepoints: manifest.prose_codepoints,
    scope_document_count: manifest.scenes.length,
    started_at: new Date().toISOString(),
    cases: [],
    limitations: [
      "One model and one public-domain novel; no statistical generalization",
      "A familiar novel may be present in model training; exact retrieved quotations and source IDs are checked separately",
    ],
    runtime_sha256: Object.fromEntries(
      [
        "dist/main.cjs",
        "dist/pi-host.mjs",
        "target/release/novel-core.exe",
      ].map((file) => [
        file,
        createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
      ]),
    ),
  };
  for (const item of caseList) {
    await page.evaluate(() => {
      window.__evaluationFrames = [];
      window.__evaluationUnsubscribe?.();
      window.__evaluationUnsubscribe = window.novel.onEvent((event) => {
        if (event.event === "ai") window.__evaluationFrames.push(event.data);
      });
    });
    const request = `${item.question}\n作品の全体地図と焦点はツールで確認してください。検索のcontext_startをread_sceneのstartに使えます。モデルの記憶ではなく、取得した現在版の本文だけを根拠にし、短い直接引用とnode_idを付けてください。資料にない情報を補わず、事実と推測を区別してください。回答は600字以内。`;
    await system("ai.send", {
      project_id: manifest.project_id,
      node_ids: Object.keys(documents),
      focus_node_id: item.scene.id,
      prompt: request,
      provider: "chatgpt",
      model: selected.slug,
      mode: "critique",
      consented: true,
    });
    await page
      .waitForFunction(
        () =>
          window.__evaluationFrames.some((m) =>
            ["done", "error", "stopped"].includes(m.type),
          ),
        undefined,
        { timeout: 135000, polling: 100 },
      )
      .catch(async (error) => {
        const partial = await page.evaluate(() => window.__evaluationFrames);
        fs.writeFileSync(
          path.join(output, `real-ai-${item.id}-interrupted-frames.json`),
          JSON.stringify(partial, null, 2) + "\n",
        );
        console.log(
          "MAIN_ERROR_METADATA " +
            JSON.stringify(
              await app.evaluate(({ app }) => {
                const main = process
                  .getBuiltinModule("module")
                  .createRequire(app.getAppPath() + "/package.json")(
                  app.getAppPath() + "/dist/main.cjs",
                );
                const run = main.piHarness.current();
                return {
                  errors: globalThis.__novelEvalErrors,
                  active: run
                    ? {
                        id: run.id,
                        terminal: run.terminal,
                        expires_at: run.expiresAt,
                        now: Date.now(),
                        phase: run.phase,
                      }
                    : null,
                };
              }),
            ),
        );
        throw error;
      });
    const frames = await page.evaluate(() => window.__evaluationFrames);
    const answer = frames
      .filter((m) => m.type === "text")
      .map((m) => m.text)
      .join("");
    const progress = frames
      .filter((m) => m.type === "progress")
      .at(-1)?.progress;
    const sources = progress?.sources || [];
    const citedIds = Object.keys(documents).filter((id) => answer.includes(id));
    const quotations = [
      ...[...answer.matchAll(/[「『]([^」』\n]{4,})[」』]/g)].map((m) => m[1]),
      ...[...answer.matchAll(/^>\s?(\S[^\n]*|　[^\n]*)/gm)].map((m) => m[1]),
    ];
    const grounded = matchesQuotes(quotations, sources, citedIds);
    const result = {
      id: item.id,
      request,
      answer,
      terminal: frames.findLast((m) =>
        ["done", "error", "stopped"].includes(m.type),
      )?.type,
      keyword_check: item.absent
        ? /不明|確認でき|見つから|記載.*ない|出典.*ない/.test(answer)
        : item.terms.every((term) => answer.includes(term)),
      exact_quote_and_source_check: item.absent ? null : grounded,
      read_source_ids: sources.map((s) => s.node_id),
      cited_source_ids: citedIds,
      quotations,
      turns: progress?.turns,
      tools: progress?.tools,
      generated_bytes: progress?.generated_bytes,
    };
    result.read_ranges = sources.map(({ node_id, start, end }) => ({
      node_id,
      start,
      end,
    }));
    report.cases.push(result);
    report.completed_at = new Date().toISOString();
    fs.writeFileSync(
      path.join(output, process.env.NOVEL_EVAL_REPORT || "real-ai.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    fs.writeFileSync(
      path.join(output, `real-ai-${item.id}-frames.json`),
      JSON.stringify(frames, null, 2) + "\n",
    );
    console.log(
      JSON.stringify({
        case: result.id,
        terminal: result.terminal,
        keyword_check: result.keyword_check,
        exact_quote_and_source_check: result.exact_quote_and_source_check,
      }),
    );
  }
  finished =
    report.cases.length === caseList.length &&
    report.cases.every((item) => item.terminal === "done");
  if (!finished) throw new Error("Real inference did not complete");
} catch (error) {
  const category = /TIMEOUT|Timeout/.test(String(error))
    ? "timeout"
    : /AUTH|ChatGPT plan/.test(String(error))
      ? "authentication"
      : "execution";
  fs.writeFileSync(
    path.join(output, "real-ai-status.json"),
    JSON.stringify(
      {
        status: "not_completed",
        reason:
          "Official login, plan permission, or real inference did not complete. No mock result substituted.",
        date: new Date().toISOString(),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "REAL_AI_NOT_COMPLETED (" +
      category +
      "): 公式ログイン・プラン利用または実推論の完了を確認できませんでした。",
  );
  process.exitCode = 1;
} finally {
  await app.close();
  console.log(
    finished ? "Real AI evaluation finished" : "Real AI evaluation pending",
  );
}
