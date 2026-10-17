import { waitForFirstWindow } from "./first-window";
import { test, expect, _electron as electron } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { waitForStartupSettings } from "./startup-settings";

test("ファイル投入を履歴へ残し、選択していない外部ファイルを自動取込しない", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-library-files-"));
  const file = path.join(root, "手元資料.txt"),
    secret = path.join(root, "選択していない資料.txt");
  fs.writeFileSync(file, "甲の故郷は人工の港。𠮷😀");
  fs.writeFileSync(secret, "モデルへ渡してはいけない人工の秘密");
  const app = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  const page = await waitForFirstWindow(app);
  const call = (method: string, params: any = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  try {
    await waitForStartupSettings(page);
    const project = await call("project.create", { name: "手元資料の投入" });
    const scene = await call("node.create", {
      project_id: project.id,
      title: "人工場面",
      kind: "scene",
      content: "甲は港へ帰る。",
    });
    const library = await call("library.create", {
      name: "人工原作の資料庫",
      theme: "港",
    });
    await call("settings.set", {
      active_project: project.id,
      active: scene.id,
      tabs: [{ id: scene.id, project_id: project.id }],
      bottom: false,
      aiVisible: false,
    });
    await page.reload();
    await expect(
      page.locator(".editor-pane textarea.inputarea").first(),
    ).toBeAttached();
    await page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await page
      .getByRole("button", { name: "資料庫と世界観", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "資料庫と世界観" });
    await panel.getByText("資料を投入する", { exact: true }).click();
    await app.evaluate(({ dialog }, file) => {
      (dialog as any).showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, file);
    await panel
      .getByRole("button", {
        name: "ファイルを取り込む（TXT・MD・DOCX）",
        exact: true,
      })
      .click();
    await expect(panel).toContainText("1件の資料を追加しました。");
    const intake = await call("library.inbox.list", {
      library_id: library.id,
      state: "all",
    });
    expect(intake.items).toHaveLength(1);
    expect(intake.items[0].state).toBe("done");
    expect(intake.items[0].file_path).toBeUndefined();
    const source = await call("library.source.read", {
      library_id: library.id,
      source_id: intake.items[0].source_id,
    });
    expect(source.content).toBe("甲の故郷は人工の港。𠮷😀");
    const id = randomUUID();
    fs.writeFileSync(
      path.join(
        root,
        "workspace",
        "libraries",
        library.id,
        "inbox",
        id + ".json",
      ),
      JSON.stringify({
        schema_version: 1,
        id,
        kind: "file",
        title: "選択していない資料",
        file_path: secret,
        source_kind: "user",
        state: "pending",
        created_at: Date.now(),
        updated_at: Date.now(),
      }),
    );
    await expect
      .poll(
        async () => {
          const list = await call("library.inbox.list", {
            library_id: library.id,
            state: "failed",
          });
          return list.items.find((r: any) => r.id === id)?.error || "";
        },
        { timeout: 15000 },
      )
      .toContain("FILE_PERMISSION");
    const found = await call("library.catalog", {
      library_id: library.id,
      query: "モデルへ渡してはいけない人工の秘密",
    });
    expect(found.sources).toEqual([]);
    expect(fs.readFileSync(secret, "utf8")).toBe(
      "モデルへ渡してはいけない人工の秘密",
    );
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("執筆相談は固定した前提を受け取り、資料の新版と別資料庫を区別する", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-library-consult-"));
  const requests: any[] = [];
  const backgroundPids: number[] = [];
  let noteId = "",
    foreignId = "";
  const server = http.createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      const body = JSON.parse(text);
      requests.push(body);
      const index = body.messages.filter((m: any) => m.role === "tool").length;
      const tool =
        index === 0
          ? { name: "query_library", args: { query: "甲" } }
          : index === 1
            ? { name: "read_library_note", args: { id: foreignId } }
            : index === 2
              ? { name: "read_library_note", args: { id: noteId } }
              : undefined;
      const delta = tool
        ? {
            tool_calls: [
              {
                index: 0,
                id: randomUUID(),
                type: "function",
                function: {
                  name: tool.name,
                  arguments: JSON.stringify(tool.args),
                },
              },
            ],
          }
        : {
            content:
              "この短編では固定した港の設定を優先します。山の設定は未採用の新版です。",
          };
      const base = {
        id: randomUUID(),
        object: "chat.completion.chunk",
        created: 1,
        model: "synthetic-model",
      };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: tool ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const background = http.createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      const body = JSON.parse(text);
      if (!body.tools.some((t: any) => t.function.name === "subagent")) return; // Keep children busy while the author consults.
      const delegated = body.messages.some((m: any) => m.role === "tool");
      const delta = delegated
        ? { content: "人工の調査を子へ委譲しました。" }
        : {
            tool_calls: [
              {
                index: 0,
                id: randomUUID(),
                type: "function",
                function: {
                  name: "subagent",
                  arguments: JSON.stringify({
                    mode: "parallel",
                    tasks: [
                      { role: "collector", task: "人工の人物調査" },
                      { role: "collector", task: "人工の舞台調査" },
                    ],
                  }),
                },
              },
            ],
          };
      const base = {
        id: randomUUID(),
        object: "chat.completion.chunk",
        created: 1,
        model: "synthetic-model",
      };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: delegated ? "stop" : "tool_calls" }] })}\n\ndata: [DONE]\n\n`,
      );
    });
  });
  await new Promise<void>((resolve) =>
    background.listen(0, "127.0.0.1", resolve),
  );
  const app = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  const page = await waitForFirstWindow(app);
  const call = (method: string, params: any = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  try {
    await waitForStartupSettings(page);
    const project = await call("project.create", { name: "採用設定の相談" });
    const node = await call("node.create", {
      project_id: project.id,
      title: "人工の場面",
      kind: "scene",
      content: "甲は港に帰る。",
    });
    const library = await call("library.create", {
      name: "甲の世界",
      theme: "港",
    });
    const other = await call("library.create", {
      name: "別の世界",
      theme: "別作品",
    });
    const write = (library_id: string, content: string) =>
      call("library.note.write", {
        library_id,
        note_id: randomUUID(),
        revision: "",
        title: "甲の故郷",
        content,
        folder: "人物",
        tags: ["甲"],
        nature: "original",
        sources: [],
        links: [],
      });
    const note = await write(library.id, "甲の故郷は港。");
    noteId = note.data.id;
    foreignId = (await write(other.id, "別資料庫の秘密の人工設定")).data.id;
    const branch = await call("world_branch.get", { project_id: project.id });
    const pinned = await call("world_branch.save", {
      project_id: project.id,
      revision: branch.revision,
      data: {
        schema_version: 1,
        library_id: library.id,
        mode: "if",
        boundary: "第三話で分岐",
        parent: null,
        premises: [
          {
            id: randomUUID(),
            kind: "adopted",
            text: "この短編では甲の故郷は港。",
            note_id: noteId,
            source_revision: note.revision,
          },
        ],
      },
    });
    await call("library.note.write", {
      library_id: library.id,
      note_id: noteId,
      revision: note.revision,
      title: "甲の故郷",
      content: "新版では甲の故郷は山。",
      folder: "人物",
      tags: ["甲"],
      nature: "original",
      sources: [],
      links: [],
    });
    await page.evaluate(() => {
      (window as any).__libraryAI = [];
      (window as any).novel.onEvent((m: any) => {
        if (m.event === "ai") (window as any).__libraryAI.push(m.data);
      });
    });
    await page.evaluate(
      async ({ library_id, project_id, endpoint }) => {
        await (window as any).novel.system("research_job.configure", {
          library_id,
          config: {
            enabled: true,
            connection: {
              provider: "local",
              model: "synthetic-model",
              endpoint,
            },
            model_calls_per_hour: 60,
            searches_per_hour: 60,
          },
        });
        await (window as any).novel.call("library.ingest", {
          library_id,
          id: crypto.randomUUID(),
          title: "整理待ちの人工資料",
          content: "人工の港についての資料",
          url: "",
          source_kind: "user",
        });
        await (window as any).novel.system("research_job.start", {
          library_id,
          project_id,
          task: "人工世界を調査",
        });
      },
      {
        library_id: library.id,
        project_id: project.id,
        endpoint: `http://127.0.0.1:${(background.address() as any).port}/v1`,
      },
    );
    const backgroundStatus = () =>
      page.evaluate(
        (library_id) =>
          (window as any).novel.system("research_job.status", { library_id }),
        library.id,
      );
    await expect
      .poll(async () => (await backgroundStatus()).active.length, {
        timeout: 30000,
      })
      .toBe(3);
    backgroundPids.push(
      ...(await backgroundStatus()).active.map((a: any) => a.pid),
    );
    await page.evaluate(
      (input) => (window as any).novel.system("ai.send", input),
      {
        project_id: project.id,
        node_ids: [node.id],
        focus_node_id: node.id,
        session_id: randomUUID(),
        prompt: "固定した設定と資料の新版を区別して相談する",
        mode: "critique",
        provider: "local",
        model: "synthetic-model",
        endpoint: `http://127.0.0.1:${(server.address() as any).port}/v1`,
        consented: true,
      },
    );
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (window as any).__libraryAI.some((e: any) => e.type === "done"),
          ),
        { timeout: 30000 },
      )
      .toBe(true);
    expect(requests).toHaveLength(4);
    expect((await backgroundStatus()).active.length).toBe(3);
    expect(JSON.stringify(requests[0])).toContain("この短編では甲の故郷は港。");
    expect(JSON.stringify(requests[0])).toContain("第三話で分岐");
    expect(JSON.stringify(requests[1])).toContain(
      "reference_candidates_not_adopted_premises",
    );
    expect(JSON.stringify(requests[3])).toContain("新版では甲の故郷は山。");
    expect(JSON.stringify(requests[3])).toContain(
      "reference_material_not_adopted_premises",
    );
    expect(JSON.stringify(requests)).not.toContain("別資料庫の秘密の人工設定");
    expect(
      (await call("world_branch.get", { project_id: project.id })).revision,
    ).toBe(pinned.revision);
    expect(
      (
        await call("document.read", {
          project_id: project.id,
          node_id: node.id,
        })
      ).content,
    ).toBe("甲は港に帰る。");
    // Trusted Main fault injection; no large allocation or production test IPC.
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).novel.system("memory.status")),
      )
      .toMatchObject({ monitorAvailable: true });
    await app.evaluate(({ app }) => {
      const proc = (globalThis as any).process;
      const guard = proc
        .getBuiltinModule("module")
        .createRequire(app.getAppPath() + "/package.json")(
        app.getAppPath() + "/dist/main.cjs",
      ).memoryGuard;
      const original = guard.accept.bind(guard);
      guard.accept = (frame: any) => {
        const sample = structuredClone(frame);
        const bytes = 4 * 1024 ** 3 + 128 * 1024 ** 2;
        sample.processes[0].residentBytes += bytes - sample.totalBytes;
        sample.totalBytes = bytes;
        original(sample);
      };
      guard.accept({ ...guard.getState().sample, time: Date.now() });
    });
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).novel.system("memory.status")),
      )
      .toMatchObject({ locked: true, phase: "blocked" });
    const stateRoot = path.join(
      root,
      "workspace",
      "libraries",
      library.id,
      ".state",
    );
    await expect
      .poll(() =>
        backgroundPids.every((pid) => {
          try {
            process.kill(pid, 0);
            return false;
          } catch {
            return true;
          }
        }),
      )
      .toBe(true);
    await expect
      .poll(() => {
        const jobs = fs
          .readdirSync(path.join(stateRoot, "job"))
          .map((file) =>
            JSON.parse(
              fs.readFileSync(path.join(stateRoot, "job", file), "utf8"),
            ),
          );
        return jobs.some((job) => job.state === "running");
      })
      .toBe(false);
    await page.evaluate(() =>
      (window as any).novel.system("auth.chatgpt.signout"),
    );
    expect(
      JSON.parse(
        fs.readFileSync(
          path.join(
            stateRoot,
            "runtime",
            "00000000-0000-4000-8000-000000000001.json",
          ),
          "utf8",
        ),
      ).config.enabled,
    ).toBe(false);
  } finally {
    server.closeAllConnections();
    server.close();
    await app.close();
    background.closeAllConnections();
    background.close();
    for (const pid of backgroundPids)
      await expect
        .poll(() => {
          try {
            process.kill(pid, 0);
            return true;
          } catch {
            return false;
          }
        })
        .toBe(false);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("資料の投入・編集・採用版の固定・比較・短編の独立分岐を画面から操作する", async () => {
  test.setTimeout(120000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-library-ui-"));
  const app = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  const page = await waitForFirstWindow(app),
    errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const call = (method: string, params: any = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  try {
    await waitForStartupSettings(page);
    const project = await call("project.create", { name: "人工原作の短編" });
    const scene = await call("node.create", {
      project_id: project.id,
      kind: "scene",
      title: "港での場面",
      content: "甲は港に帰った。𠮷😀",
    });
    await call("settings.set", {
      active_project: project.id,
      active: scene.id,
      tabs: [{ id: scene.id, project_id: project.id }],
      bottom: false,
      aiVisible: false,
    });
    await page.reload();
    await expect(
      page.locator(".editor-pane textarea.inputarea").first(),
    ).toBeAttached();
    await page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await page
      .getByRole("button", { name: "資料庫と世界観", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "資料庫と世界観" });
    await panel.getByLabel("資料庫名", { exact: true }).fill("人工の港世界");
    await panel.getByLabel("調査の関心・書きたい題材").fill("甲と乙の関係");
    await panel
      .getByRole("button", { name: "資料庫を作成", exact: true })
      .click();
    await panel
      .getByRole("button", { name: "この作品で使う", exact: true })
      .click();
    const library = (await call("library.list"))[0];
    await panel.getByText("資料を投入する", { exact: true }).click();
    await panel.getByLabel("情報源の種類").selectOption("official");
    await panel.getByLabel("資料の題名", { exact: true }).fill("甲の故郷");
    await panel
      .getByLabel("資料の本文", { exact: true })
      .fill("甲の故郷は港。乙とは港で初めて出会う。");
    await panel.getByRole("button", { name: "テキストを資料庫へ追加" }).click();
    await panel
      .getByRole("button", { name: "甲の故郷 公式", exact: true })
      .click();
    await panel
      .getByRole("button", { name: "この資料からノートを作る" })
      .click();
    await panel.getByLabel("分類フォルダー", { exact: true }).fill("人物/甲");
    await panel.getByLabel("タグ（カンマ区切り）").fill("甲, 港");
    await panel
      .getByRole("button", { name: "ノートを保存", exact: true })
      .click();
    await panel
      .getByLabel("この作品で使う前提", { exact: true })
      .fill("甲と乙は港で初めて出会う。");
    await panel
      .getByRole("button", { name: "採用設定として追加", exact: true })
      .click();
    const pinned = await call("world_branch.get", { project_id: project.id });
    expect(pinned.data.premises[0].snapshot.content).toContain("故郷は港");
    await panel
      .getByRole("textbox", { name: "ノート本文", exact: true })
      .fill("新版：甲の故郷は山。乙とは以前から知り合い。");
    await panel
      .getByRole("button", { name: "ノートを保存", exact: true })
      .click();
    expect(
      (await call("world_branch.get", { project_id: project.id })).revision,
    ).toBe(pinned.revision);
    await panel
      .getByRole("button", { name: "この作品の前提", exact: true })
      .click();
    await panel.getByLabel("世界観の分岐").selectOption("if");
    await panel.getByLabel("分岐点・舞台の置き換え").fill("第三話の帰港で分岐");
    await panel
      .getByRole("button", { name: "作品の前提を保存", exact: true })
      .click();
    await panel
      .getByRole("button", { name: "資料の更新と比較", exact: true })
      .click();
    await expect(panel).toContainText("資料に新しい版があります");
    await panel.getByText("固定版と現在版を見る", { exact: true }).click();
    await expect(panel).toContainText("新版：甲の故郷は山");
    await panel
      .getByText("この短編から別案を分岐する", { exact: true })
      .click();
    await panel
      .getByLabel("新しい短編名", { exact: true })
      .fill("人工世界の別短編");
    await panel
      .getByRole("button", { name: "別の短編として分岐", exact: true })
      .click();
    await expect
      .poll(async () => (await call("workspace.list")).length)
      .toBe(2);
    const fork = (await call("workspace.list")).find(
      (p: any) => p.id !== project.id,
    );
    const forkBranch = await call("world_branch.get", { project_id: fork.id });
    expect(forkBranch.data.parent.project_id).toBe(project.id);
    expect(forkBranch.data.premises[0].snapshot.content).toContain("故郷は港");
    expect(forkBranch.data.mode).toBe("if");
    const structure = await call("project.structure", { project_id: fork.id });
    const forkScene = structure.nodes.find((n: any) => n.kind === "scene");
    const document = await call("document.read", {
      project_id: fork.id,
      node_id: forkScene.id,
    });
    expect(document.content).toBe("甲は港に帰った。𠮷😀");
    await call("document.write", {
      project_id: fork.id,
      node_id: forkScene.id,
      revision: document.revision,
      content: "分岐先だけの本文",
    });
    expect(
      (
        await call("document.read", {
          project_id: project.id,
          node_id: scene.id,
        })
      ).content,
    ).toBe("甲は港に帰った。𠮷😀");
    expect(
      (await call("library.catalog", { library_id: library.id })).sources
        .length,
    ).toBe(1);
    expect(errors).toEqual([]);
    await page.screenshot({
      path: path.join(root, "library-worlds.png"),
      fullPage: true,
    });
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("未保存ノートの保護と、自律調査中の日本語入力・保存・Undo", async () => {
  test.setTimeout(120000);
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "novel-library-draft-ui-"),
  );
  const app = await electron.launch({
    executablePath: process.env.NOVEL_TEST_EXECUTABLE,
    args: process.env.NOVEL_TEST_EXECUTABLE
      ? ["--disable-gpu"]
      : [".", "--disable-gpu"],
    env: {
      ...process.env,
      NOVEL_WORKSPACE: path.join(root, "workspace"),
      NOVEL_USER_DATA: path.join(root, "user"),
    },
  });
  const page = await waitForFirstWindow(app);
  const call = (method: string, params: any = {}) =>
    page.evaluate(
      ({ method, params }) => (window as any).novel.call(method, params),
      { method, params },
    );
  try {
    await waitForStartupSettings(page);
    const project = await call("project.create", { name: "背景調査と執筆" });
    const scene = await call("node.create", {
      project_id: project.id,
      kind: "scene",
      title: "人工の場面",
      content: "最初の本文",
    });
    const library = await call("library.create", {
      name: "人工原作",
      theme: "港",
    });
    await call("library.ingest", {
      library_id: library.id,
      id: crypto.randomUUID(),
      title: "人工の出典",
      content: "甲は港に住む。",
      url: "",
      source_kind: "user",
    });
    const branch = await call("world_branch.get", { project_id: project.id });
    await call("world_branch.save", {
      project_id: project.id,
      revision: branch.revision,
      data: {
        schema_version: 1,
        library_id: library.id,
        mode: "original",
        boundary: "",
        premises: [],
        parent: null,
      },
    });
    await call("settings.set", {
      active_project: project.id,
      active: scene.id,
      tabs: [{ id: scene.id, project_id: project.id }],
      bottom: false,
      aiVisible: false,
      provider: "mock",
      model: "mock",
    });
    await page.reload();
    await expect(
      page.locator(".editor-pane textarea.inputarea").first(),
    ).toBeAttached();
    if (
      !(await page
        .getByRole("button", { name: "資料庫と世界観", exact: true })
        .isVisible())
    )
      await page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await page
      .getByRole("button", { name: "資料庫と世界観", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "資料庫と世界観" });
    await panel
      .getByRole("button", { name: "ノートを作成", exact: true })
      .click();
    await panel
      .getByRole("textbox", { name: "ノート本文", exact: true })
      .fill("未保存の独自設定。𠮷😀");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            Object.keys(localStorage).filter((k) =>
              k.startsWith("novel-library-draft:"),
            ).length,
        ),
      )
      .toBe(1);
    await page.reload();
    await expect(
      page.locator(".editor-pane textarea.inputarea").first(),
    ).toBeAttached();
    if (
      !(await page
        .getByRole("button", { name: "資料庫と世界観", exact: true })
        .isVisible())
    )
      await page.getByRole("button", { name: "執筆管理", exact: true }).click();
    await page
      .getByRole("button", { name: "資料庫と世界観", exact: true })
      .click();
    await expect(
      panel.getByRole("textbox", { name: "ノート本文", exact: true }),
    ).toHaveValue("未保存の独自設定。𠮷😀");
    await panel
      .getByRole("button", { name: "ノートを保存", exact: true })
      .click();
    await panel.getByRole("button", { name: "調査状況", exact: true }).click();
    await panel
      .getByLabel("調べてほしいこと", { exact: true })
      .fill("人工原作の人物と港を調査");
    await panel
      .getByRole("button", { name: "自律調査を開始", exact: true })
      .click();
    await expect(panel).toContainText("自律調査が有効です");
    const input = page.locator(".editor-pane textarea.inputarea").first();
    await input.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("日本語の追記。𠮷😀");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: scene.id,
            })
          ).content,
      )
      .toContain("日本語の追記");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: scene.id,
            })
          ).content,
      )
      .toBe("最初の本文");
    await expect
      .poll(
        async () =>
          (
            await page.evaluate(
              (library_id) =>
                (window as any).novel.system("research_job.status", {
                  library_id,
                }),
              library.id,
            )
          ).jobs.filter((j: any) => j.role === "collector").length,
        { timeout: 30000 },
      )
      .toBeGreaterThanOrEqual(2);
    await panel
      .getByRole("button", { name: "自律調査を一時停止", exact: true })
      .click();
    await expect(panel).toContainText("自律調査は停止しています");
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
