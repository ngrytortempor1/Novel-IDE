import { waitForFirstWindow } from "./first-window";
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
} from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { waitForStartupSettings } from "./startup-settings";
const fixtureEncryptionKey = randomBytes(32).toString("hex");

// Only this test process replaces browser/provider boundaries. Production has
// no fake-auth flag, arbitrary OAuth endpoint, or credential injection IPC.
async function mockProvider(app: ElectronApplication) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  await app.evaluate(
    async ({ shell, safeStorage }, params) => {
      const crypto = process.getBuiltinModule(
        "crypto",
      ) as typeof import("node:crypto");
      const http = process.getBuiltinModule(
        "http",
      ) as typeof import("node:http");
      if (
        process.platform === "linux" &&
        safeStorage.getSelectedStorageBackend() === "basic_text"
      ) {
        // Headless CI has no unlocked OS vault. Replace this test process's
        // encryption boundary with ephemeral authenticated encryption for
        // synthetic credentials only. Windows keeps native DPAPI coverage.
        const key = Buffer.from(params.encryptionKey, "hex");
        safeStorage.isEncryptionAvailable = () => true;
        safeStorage.getSelectedStorageBackend = () => "gnome_libsecret";
        safeStorage.encryptString = (text) => {
          const nonce = crypto.randomBytes(12);
          const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
          const ciphertext = Buffer.concat([
            cipher.update(text, "utf8"),
            cipher.final(),
          ]);
          return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
        };
        safeStorage.decryptString = (bytes) => {
          const decipher = crypto.createDecipheriv(
            "aes-256-gcm",
            key,
            bytes.subarray(0, 12),
          );
          decipher.setAuthTag(bytes.subarray(12, 28));
          return Buffer.concat([
            decipher.update(bytes.subarray(28)),
            decipher.final(),
          ]).toString("utf8");
        };
      }
      const fixture = ((globalThis as any).__chatgptFixture = {
        account: 1,
        opens: 0,
        calls: [] as any[],
        node: "",
        mode: "tools",
        authorization: "",
        invalidNonce: false,
      });
      shell.openExternal = async (url: string) => {
        if (url === "https://chatgpt.com/settings/usage") return;
        fixture.opens++;
        const authorization = new URL(url);
        fixture.authorization = url;
        const callback = new URL(
          authorization.searchParams.get("redirect_uri")!,
        );
        callback.searchParams.set("code", "synthetic-code");
        callback.searchParams.set(
          "state",
          authorization.searchParams.get("state")!,
        );
        callback.searchParams.set(
          "client_id",
          authorization.searchParams.get("client_id") === "dynamic_agent_client"
            ? `novel_test_${fixture.account}`
            : authorization.searchParams.get("client_id")!,
        );
        if (fixture.mode === "cancel-login") return;
        await new Promise<void>((resolve, reject) => {
          http
            .get(callback, (response: any) => {
              response.resume();
              response.on("end", resolve);
            })
            .on("error", reject);
        });
      };
      globalThis.fetch = async (url: any, options: any = {}) => {
        url = String(url);
        if (url === "https://auth.openai.com/.well-known/openid-configuration")
          return Response.json({
            issuer: "https://auth.openai.com",
            authorization_endpoint: "https://auth.openai.com/authorize",
            token_endpoint: "https://auth.openai.com/oauth/token",
            jwks_uri: "https://auth.openai.com/jwks",
            revocation_endpoint: "https://auth.openai.com/revoke",
          });
        if (url === "https://auth.openai.com/jwks")
          return Response.json({
            keys: [
              { ...params.jwk, kid: "test-key", alg: "RS256", use: "sig" },
            ],
          });
        if (url === "https://auth.openai.com/oauth/token") {
          const authorization = new URL(fixture.authorization);
          if (
            crypto
              .createHash("sha256")
              .update(options.body.get("code_verifier"))
              .digest("base64url") !==
            authorization.searchParams.get("code_challenge")
          )
            throw new Error("Invalid PKCE");
          const header = Buffer.from(
            JSON.stringify({ alg: "RS256", kid: "test-key" }),
          ).toString("base64url");
          const payload = Buffer.from(
            JSON.stringify({
              iss: "https://auth.openai.com",
              aud: options.body.get("client_id"),
              sub: `test-subject-${fixture.account}`,
              nonce: fixture.invalidNonce
                ? "wrong"
                : authorization.searchParams.get("nonce"),
              email: `account${fixture.account}@example.invalid`,
              exp: Math.floor(Date.now() / 1000) + 3600,
              iat: Math.floor(Date.now() / 1000),
            }),
          ).toString("base64url");
          const unsigned = `${header}.${payload}`;
          const id_token = `${unsigned}.${crypto.sign("RSA-SHA256", Buffer.from(unsigned), params.key).toString("base64url")}`;
          return Response.json({
            access_token: `oauth-test-secret-${fixture.account}`,
            refresh_token: `refresh-test-secret-${fixture.account}`,
            id_token,
            token_type: "Bearer",
            expires_in: 3600,
            scope: "openid offline_access chatgpt.tokens.use.direct",
          });
        }
        if (url === "https://auth.openai.com/revoke")
          return new Response("", { status: 200 });
        if (url === "https://api.openai.com/v1/models")
          return Response.json({
            models: [
              {
                slug: "hidden-model",
                display_name: "Hidden",
                visibility: "hide",
              },
              {
                slug: `account-model-${fixture.account}`,
                display_name: `Account ${fixture.account} Model`,
                visibility: "list",
              },
            ],
          });
        if (url === "https://api.openai.com/v1/responses") {
          const body = JSON.parse(options.body);
          fixture.calls.push(body);
          if (
            options.headers.authorization !==
            `Bearer oauth-test-secret-${fixture.account}`
          )
            throw new Error("Wrong account");
          const outputs = body.input.filter(
            (item: any) => item.type === "function_call_output",
          );
          const read = outputs[0] ? JSON.parse(outputs[0].output) : undefined;
          let item: any;
          if (fixture.mode === "tools" && !outputs.length)
            item = {
              type: "function_call",
              id: "fc_read",
              call_id: "call_read",
              name: "read_scene",
              namespace: "novel",
              arguments: JSON.stringify({ node_id: fixture.node }),
              status: "completed",
            };
          else if (fixture.mode === "tools" && outputs.length === 1)
            item = {
              type: "function_call",
              id: "fc_propose",
              call_id: "call_propose",
              name: "propose_edit",
              namespace: "novel",
              arguments: JSON.stringify({
                node_id: fixture.node,
                base_revision: read.revision,
                after: read.content + "\n接続テストの修正案。",
                reason: "差分確認用",
              }),
              status: "completed",
            };
          else
            item = {
              type: "message",
              id: "msg_result",
              role: "assistant",
              status: "completed",
              content: [
                {
                  type: "output_text",
                  text: "ChatGPT接続テスト成功。",
                  annotations: [],
                },
              ],
            };
          const events: any[] = [
            {
              type: "response.output_item.added",
              output_index: 0,
              item: {
                ...item,
                ...(item.type === "function_call"
                  ? { arguments: "" }
                  : { content: [] }),
              },
            },
          ];
          if (item.type === "function_call")
            events.push({
              type: "response.function_call_arguments.delta",
              output_index: 0,
              delta: item.arguments,
            });
          else
            events.push({
              type: "response.output_text.delta",
              output_index: 0,
              content_index: 0,
              delta: item.content[0].text,
            });
          events.push({
            type: "response.output_item.done",
            output_index: 0,
            item,
          });
          if (fixture.mode !== "truncated")
            events.push({
              type: "response.completed",
              response: {
                id: "resp_test",
                status: "completed",
                output: [item],
                usage: {
                  input_tokens: 10,
                  output_tokens: 10,
                  total_tokens: 20,
                  input_tokens_details: { cached_tokens: 0 },
                  output_tokens_details: { reasoning_tokens: 0 },
                },
              },
            });
          return new Response(
            events
              .map((event) => `data: ${JSON.stringify(event)}\n\n`)
              .join(""),
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        throw new Error("Unexpected provider URL");
      };
    },
    {
      key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      jwk: publicKey.export({ format: "jwk" }),
      encryptionKey: fixtureEncryptionKey,
    },
  );
}

test("実Electronの公式OAuth・暗号保存・Piツール・承認・Undo・アカウント切替", async () => {
  test.setTimeout(120_000);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-chatgpt-login-"));
  const launch = () =>
    electron.launch({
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
  let app = await launch();
  try {
    await mockProvider(app);
    let page = await waitForFirstWindow(app);
    await expect(
      page.getByRole("button", { name: "新しい作品をはじめる" }),
    ).toBeVisible();
    await waitForStartupSettings(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const system = (action: string, params = {}) =>
      page.evaluate(
        ({ action, params }) => window.novel.system(action, params),
        { action, params },
      );
    const call = (method: string, params = {}) =>
      page.evaluate(({ method, params }) => window.novel.call(method, params), {
        method,
        params,
      });
    const project = await call("project.create", {
      name: "ChatGPT接続の人工作品",
    });
    const node = await call("node.create", {
      project_id: project.id,
      kind: "scene",
      title: "承認対象",
      content: "人工作品の本文。\r\n𠮷😀",
    });
    await app.evaluate((_, id) => {
      (globalThis as any).__chatgptFixture.node = id;
    }, node.id);
    await call("settings.set", {
      active_project: project.id,
      tabs: [{ id: node.id, project_id: project.id }],
      active: node.id,
      panel: "explorer",
      aiVisible: true,
    });
    await page.reload();
    await expect(
      page.locator('.editor-pane[data-pane="main"] .breadcrumbs'),
    ).toContainText("承認対象");
    await page.getByLabel("AI接続").selectOption("chatgpt");
    await page
      .getByRole("button", { name: "Sign in with ChatGPT", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "ChatGPTアカウント" }),
    ).toContainText("ChatGPTプラン利用が有効");
    await expect(page.getByLabel("ChatGPTモデル")).toHaveValue(
      "account-model-1",
    );
    const status = await system("auth.chatgpt.status");
    expect(status.account.email).toBe("account1@example.invalid");
    expect(JSON.stringify(status)).not.toMatch(
      /oauth-test-secret|refresh-test-secret/,
    );
    const encryptedFile = path.join(
      root,
      "user",
      "chatgpt",
      "chatgpt-auth.json",
    );
    expect(fs.readFileSync(encryptedFile, "utf8")).not.toMatch(
      /oauth-test-secret|refresh-test-secret|account1@/,
    );
    await page.getByLabel("Reasoning Effort", { exact: true }).selectOption("high");
    await page.getByLabel("AIモード").selectOption("proofread");
    await page.getByLabel("AIへの依頼").fill("この人工作品だけを校正");
    await page.getByRole("button", { name: "送信", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("ChatGPTプラン");
    expect(
      await app.evaluate(
        () => (globalThis as any).__chatgptFixture.calls.length,
      ),
    ).toBe(0);
    await page.getByRole("button", { name: "この範囲を承認して送信" }).click();
    await expect(page.locator(".chat")).toContainText(
      "ChatGPT接続テスト成功。",
      { timeout: 30_000 },
    );
    await expect(
      page.getByRole("button", { name: "差分をレビュー" }),
    ).toBeVisible();
    const reasoningRequests = await app.evaluate(() => (globalThis as any).__chatgptFixture.calls);
    expect(reasoningRequests.length).toBeGreaterThan(0);
    for (const body of reasoningRequests) expect(body.reasoning?.effort).toBe("high");
    const original = (
      await call("document.read", { project_id: project.id, node_id: node.id })
    ).content;
    expect(original).toBe("人工作品の本文。\r\n𠮷😀");
    await page.getByRole("button", { name: "差分をレビュー" }).click();
    await page.getByRole("button", { name: "承認して適用" }).click();
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: node.id,
            })
          ).content,
      )
      .toContain("接続テストの修正案。");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.locator('.editor-pane[data-pane="main"] .view-lines'),
    ).toContainText("接続テストの修正案。");
    await page
      .locator('.editor-pane[data-pane="main"] textarea.inputarea')
      .focus();
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+s");
    await expect
      .poll(
        async () =>
          (
            await call("document.read", {
              project_id: project.id,
              node_id: node.id,
            })
          ).content,
      )
      .toBe(original);
    const bodies = await app.evaluate(
      () => (globalThis as any).__chatgptFixture.calls,
    );
    expect(bodies).toHaveLength(3);
    expect(bodies[0].tools[0].type).toBe("namespace");
    expect(
      bodies[1].input.some((item: any) => item.namespace === "novel"),
    ).toBe(true);
    expect(
      bodies.every(
        (body: any) => body.store === false && !("max_output_tokens" in body),
      ),
    ).toBe(true);
    // The displayed conversation is debounced separately from Main's immediate
    // Pi checkpoint. Observe its persisted state before testing restart reuse.
    await expect
      .poll(
        async () =>
          (await call("session.list", { project_id: project.id })).length,
      )
      .toBe(1);
    await app.close();
    app = await launch();
    await mockProvider(app);
    page = await waitForFirstWindow(app);
    page.on("pageerror", (error) => errors.push(error.message));
    await expect(page.getByLabel("AI接続")).toBeVisible();
    await page.getByLabel("AI接続").selectOption("chatgpt");
    await expect(page.getByLabel("ChatGPTモデル")).toHaveValue(
      "account-model-1",
    );
    expect((await system("auth.chatgpt.status")).account.id).toBe(
      status.account.id,
    );
    expect(
      await app.evaluate(() => (globalThis as any).__chatgptFixture.opens),
    ).toBe(0);
    await app.evaluate(() => {
      const fixture = (globalThis as any).__chatgptFixture;
      fixture.account = 2;
      fixture.mode = "text";
    });
    await page.getByRole("button", { name: "アカウントを追加" }).click();
    await expect(page.getByLabel("ChatGPTモデル")).toHaveValue(
      "account-model-2",
    );
    const second = await system("auth.chatgpt.status");
    expect(second.account.id).not.toBe(status.account.id);
    // Existing checkpoint must not cross the newly registered account.
    const sessions = await call("session.list", { project_id: project.id });
    await page.evaluate(() => {
      (window as any).__events = [];
      window.novel.onEvent((event) => (window as any).__events.push(event));
    });
    await system("ai.send", {
      project_id: project.id,
      node_ids: [node.id],
      session_id: sessions[0].id,
      prompt: "別アカウントで新規相談",
      mode: "proofread",
      provider: "chatgpt",
      model: "account-model-2",
      consented: true,
    });
    await expect
      .poll(
        async () =>
          page.evaluate(() =>
            (window as any).__events.some(
              (event: any) =>
                event.event === "ai" && event.data.type === "done",
            ),
          ),
        { timeout: 30_000 },
      )
      .toBe(true);
    const last = await app.evaluate(() =>
      (globalThis as any).__chatgptFixture.calls.at(-1),
    );
    expect(JSON.stringify(last.input)).not.toContain("人工作品の本文");
    await page.getByRole("button", { name: "ChatGPTからサインアウト" }).click();
    await expect(
      page.getByRole("button", { name: "Sign in with ChatGPT", exact: true }),
    ).toBeVisible();
    expect((await system("auth.chatgpt.status")).connected).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("不正な本人確認・ログイン取消・完了しない推論を成功扱いしない", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "novel-chatgpt-failure-"));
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
  try {
    await mockProvider(app);
    const page = await waitForFirstWindow(app);
    await expect(
      page.getByRole("button", { name: "新しい作品をはじめる" }),
    ).toBeVisible();
    const system = (action: string, params = {}) =>
      page.evaluate(
        ({ action, params }) => window.novel.system(action, params),
        { action, params },
      );
    const call = (method: string, params = {}) =>
      page.evaluate(({ method, params }) => window.novel.call(method, params), {
        method,
        params,
      });
    await waitForStartupSettings(page);
    const project = await call("project.create", { name: "接続失敗テスト" });
    const node = await call("node.create", {
      project_id: project.id,
      kind: "scene",
      title: "失敗時に保持する本文",
      content: "本文を保持する。",
    });
    await call("settings.set", {
      active_project: project.id,
      tabs: [{ id: node.id, project_id: project.id }],
      active: node.id,
      panel: "explorer",
      aiVisible: true,
    });
    await page.reload();
    await page.getByLabel("AI接続").selectOption("chatgpt");
    await app.evaluate(() => {
      (globalThis as any).__chatgptFixture.invalidNonce = true;
    });
    await page
      .getByRole("button", { name: "Sign in with ChatGPT", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: "ChatGPTアカウント" })
        .getByRole("alert"),
    ).toBeVisible();
    expect((await system("auth.chatgpt.status")).connected).toBe(false);
    await app.evaluate(() => {
      const fixture = (globalThis as any).__chatgptFixture;
      fixture.invalidNonce = false;
      fixture.mode = "cancel-login";
    });
    await page
      .getByRole("button", { name: "Sign in with ChatGPT", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "ログインを中止" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "ログインを中止" }).click();
    await expect(
      page.getByRole("button", { name: "Sign in with ChatGPT", exact: true }),
    ).toBeVisible();
    expect((await system("auth.chatgpt.status")).connected).toBe(false);
    await app.evaluate(() => {
      (globalThis as any).__chatgptFixture.mode = "truncated";
    });
    await page
      .getByRole("button", { name: "Sign in with ChatGPT", exact: true })
      .click();
    await expect.poll(async () => (await system("auth.chatgpt.status")).connected,
      { timeout: 15000 }).toBe(true);
    await expect(page.getByLabel("ChatGPTモデル")).toHaveValue(
      "account-model-1",
    );
    await page.evaluate(() => {
      (window as any).__events = [];
      window.novel.onEvent((event) => (window as any).__events.push(event));
    });
    await system("ai.send", {
      project_id: project.id,
      node_ids: [node.id],
      prompt: "途中で接続が切れるテスト",
      mode: "critique",
      provider: "chatgpt",
      model: "account-model-1",
      consented: true,
    });
    await expect
      .poll(async () =>
        page.evaluate(() =>
          (window as any).__events.some(
            (event: any) => event.event === "ai" && event.data.type === "error",
          ),
        ),
      )
      .toBe(true);
    const events = await page.evaluate(() => (window as any).__events);
    expect(
      events.some(
        (event: any) =>
          event.event === "ai" &&
          event.data.type === "done" &&
          !event.data.cancelled,
      ),
    ).toBe(false);
    expect(JSON.stringify(events)).not.toMatch(
      /oauth-test-secret|refresh-test-secret/,
    );
    expect(await call("ai.proposals")).toEqual([]);
    expect(
      (
        await call("document.read", {
          project_id: project.id,
          node_id: node.id,
        })
      ).content,
    ).toBe("本文を保持する。");
  } finally {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
