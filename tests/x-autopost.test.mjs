import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildXIntentUrl,
  countXWeightedLength,
  evaluateAutoPostGuard,
  postToX,
  renderXProgressPost,
  signOAuth1Header,
  truncateForX,
  validateWebhookUrl,
} from "../dist/x-autopost.mjs";

test("countXWeightedLength & truncateForX follow X CJK and URL weighting", () => {
  assert.equal(countXWeightedLength("abc"), 3);
  assert.equal(countXWeightedLength("あいう"), 6);
  assert.equal(countXWeightedLength("https://example.com/very/long/path"), 23);

  const longJp = "あ".repeat(160);
  const truncated = truncateForX(longJp, 280);
  assert.ok(countXWeightedLength(truncated) <= 280);
  assert.ok(truncated.endsWith("…"));
});

test("renderXProgressPost substitutes placeholders and creates valid intent URL", () => {
  const post = renderXProgressPost("milestone", {
    project: "星屑のノート",
    written: 1500,
    total: 12000,
    target: 3000,
    percent: 50,
    hashtags: "#小説執筆 #進捗",
  });
  assert.ok(post.includes("星屑のノート"));
  assert.ok(post.includes("+1,500字"));
  assert.ok(post.includes("50%"));
  assert.ok(countXWeightedLength(post) <= 280);

  const intent = buildXIntentUrl(post);
  assert.ok(intent.startsWith("https://x.com/intent/tweet?text="));
});

test("signOAuth1Header produces deterministic RFC 5849 Authorization header", () => {
  const h1 = signOAuth1Header({
    method: "POST",
    url: "https://api.x.com/2/tweets",
    apiKey: "ck",
    apiSecret: "cs",
    accessToken: "tk",
    accessTokenSecret: "ts",
    nonce: "fixednonce123",
    timestamp: "1700000000",
  });
  const h2 = signOAuth1Header({
    method: "POST",
    url: "https://api.x.com/2/tweets",
    apiKey: "ck",
    apiSecret: "cs",
    accessToken: "tk",
    accessTokenSecret: "ts",
    nonce: "fixednonce123",
    timestamp: "1700000000",
  });
  assert.equal(h1, h2);
  assert.ok(h1.startsWith("OAuth "));
  assert.ok(h1.includes('oauth_signature_method="HMAC-SHA1"'));
  assert.ok(h1.includes('oauth_signature="'));
});

test("evaluateAutoPostGuard enforces cooldown, daily cap, and duplicate suppression", () => {
  const now = new Date(2026, 10, 30, 15, 0, 0, 0).getTime();
  const recent = [
    {
      id: "1",
      ts: now - 120_000,
      event: "milestone",
      mode: "oauth2",
      ok: true,
      text: "テスト投稿",
    },
  ];
  const cooled = evaluateAutoPostGuard(recent, {
    cooldownSec: 600,
    maxPerDay: 12,
    text: "別本文",
    nowMs: now,
  });
  assert.equal(cooled.allowed, false);

  const dup = evaluateAutoPostGuard(recent, {
    cooldownSec: 60,
    maxPerDay: 12,
    text: "テスト投稿",
    nowMs: now,
  });
  assert.equal(dup.allowed, false);

  const maxReached = evaluateAutoPostGuard(recent, {
    cooldownSec: 10,
    maxPerDay: 1,
    text: "別本文",
    nowMs: now,
  });
  assert.equal(maxReached.allowed, false);

  const ok = evaluateAutoPostGuard(recent, {
    cooldownSec: 60,
    maxPerDay: 12,
    text: "新しい進捗です",
    nowMs: now,
  });
  assert.equal(ok.allowed, true);
});

test("postToX works across intent, oauth1, oauth2, webhook, and dryRun", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ data: { id: "999888" } }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };

  const rIntent = await postToX({
    mode: "intent",
    event: "manual",
    text: "執筆テスト",
  });
  assert.equal(rIntent.ok, true);
  assert.ok(rIntent.intentUrl?.includes("x.com/intent/tweet"));

  const rDry = await postToX({
    mode: "oauth1",
    event: "manual",
    text: "検証のみ",
    dryRun: true,
    credentials: {
      apiKey: "k",
      apiSecret: "s",
      accessToken: "t",
      accessTokenSecret: "ts",
    },
    fetchImpl: mockFetch,
  });
  assert.equal(rDry.ok, true);
  assert.equal(calls.length, 0);

  const rOAuth1 = await postToX({
    mode: "oauth1",
    event: "milestone",
    text: "+500字達成",
    credentials: {
      apiKey: "k",
      apiSecret: "s",
      accessToken: "t",
      accessTokenSecret: "ts",
    },
    fetchImpl: mockFetch,
  });
  assert.equal(rOAuth1.ok, true);
  assert.equal(rOAuth1.tweetId, "999888");

  const rOAuth2 = await postToX({
    mode: "oauth2",
    event: "manual",
    text: "Bearerテスト",
    credentials: { oauth2AccessToken: "tok123" },
    fetchImpl: mockFetch,
  });
  assert.equal(rOAuth2.ok, true);
  assert.equal(calls[1].init.headers.Authorization, "Bearer tok123");

  const rWebhook = await postToX({
    mode: "webhook",
    event: "sprint_success",
    text: "Webhook通知",
    credentials: { webhookUrl: "https://hooks.example.com/abc" },
    fetchImpl: mockFetch,
  });
  assert.equal(rWebhook.ok, true);
  assert.throws(() => validateWebhookUrl("ftp://invalid.local"));
});
