import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import {
  ResearchNetwork,
  publicAddress,
  webURL,
} from "../dist/research-network.mjs";

const directory = path.resolve(import.meta.dirname, "../dist");
test("公開URLだけを対象にし、表記を変えたローカル・予約アドレスも取得しない", async () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.1.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.1.1",
    "192.0.2.1",
    "198.51.100.1",
    "203.0.113.1",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "fe80::1",
    "2001:db8::1",
    "2001:0db8::1",
    "2::1",
    "3fff::1",
    "2002:7f00:1::",
  ])
    assert.equal(publicAddress(ip), false, ip);
  for (const ip of [
    "1.1.1.1",
    "8.8.8.8",
    "198.51.99.1",
    "203.0.112.1",
    "2606:4700:4700::1111",
  ])
    assert.equal(publicAddress(ip), true, ip);
  for (const url of [
    "file:///C:/Windows/a",
    "https://user:secret@example.org",
    "http://example.org:8123",
  ])
    assert.throws(() => webURL(url), /NETWORK/);
  assert.equal(
    webURL("https://example.org/a#heading").href,
    "https://example.org/a",
  );
  const network = new ResearchNetwork(directory, () => "");
  for (const url of ["http://127.0.0.1", "http://2130706433", "http://[::1]"])
    await assert.rejects(
      network.fetch(url, new AbortController().signal),
      /NETWORK/,
    );
  await assert.rejects(
    network.search("人工原作", new AbortController().signal),
    /SEARCH_NOT_CONFIGURED/,
  );
});

async function fixture(
  t,
  handler,
  resolve = async () => [{ address: "8.8.8.8", family: 4 }],
) {
  const server = http.createServer(handler);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const request = http.request;
  const observed = [];
  t.mock.method(http, "request", (url, options, callback) => {
    observed.push({
      url: String(url),
      lookup: options.lookup,
      headers: options.headers,
    });
    const local = new URL(String(url));
    local.hostname = "127.0.0.1";
    local.port = String(server.address().port);
    return request(local, { ...options, lookup: undefined }, callback);
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return {
    network: new ResearchNetwork(directory, () => "", resolve),
    observed,
  };
}

test("固定ページの本文を既存Readerで抽出し、ページ内スクリプトは実行しない", async (t) => {
  const f = await fixture(t, (_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      `<html><head><title>人工原作の港</title></head><body><article><h1>人工の港</h1><p>${"甲は港で乙と出会った。𠮷😀".repeat(30)}</p><script>throw Error('実行禁止')</script></article></body></html>`,
    );
  });
  const result = await f.network.fetch(
    "http://example.org/artificial",
    new AbortController().signal,
  );
  assert.equal(result.url, "http://example.org/artificial");
  assert.match(result.title, /人工/);
  assert.match(result.content, /甲は港で乙と出会った。𠮷😀/);
  assert.doesNotMatch(result.content, /実行禁止|<script>/);
  assert.equal(f.observed.length, 1);
  assert.equal(
    typeof f.observed[0].lookup,
    "function",
    "解決済みアドレスを接続に固定する",
  );
});

test("転送先を再検証し、公開ページからローカルへの転送を拒否する", async (t) => {
  let dns = 0;
  const f = await fixture(
    t,
    (_req, res) => {
      res.writeHead(302, { Location: "http://private.example/a" });
      res.end();
    },
    async () => [{ address: ++dns === 1 ? "8.8.8.8" : "127.0.0.1", family: 4 }],
  );
  await assert.rejects(
    f.network.fetch("http://public.example/a", new AbortController().signal),
    /NETWORK/,
  );
  assert.equal(f.observed.length, 1);
});

test("取得失敗と容量超過は資料として成功扱いしない", async (t) => {
  const f = await fixture(t, (req, res) => {
    if (req.url === "/missing") {
      res.writeHead(404);
      res.end("存在しない");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("a".repeat(2 * 1024 * 1024 + 1));
  });
  await assert.rejects(
    f.network.fetch("http://example.org/missing", new AbortController().signal),
    /404/,
  );
  await assert.rejects(
    f.network.fetch("http://example.org/large", new AbortController().signal),
    /LIMIT/,
  );
});

test("日本語の文字コードを保持し、解釈できない文字を置換して原資料にしない", async (t) => {
  const f = await fixture(t, (req, res) => {
    res.writeHead(200, {
      "Content-Type":
        req.url === "/sjis"
          ? "text/plain; charset=Shift_JIS"
          : "text/plain; charset=utf-8",
    });
    res.end(
      req.url === "/sjis"
        ? Buffer.from([0x8d, 0x60, 0x82, 0xc5, 0x89, 0xef, 0x82, 0xa4])
        : Buffer.from([0xff, 0xfe]),
    );
  });
  assert.equal(
    (
      await f.network.fetch(
        "http://example.org/sjis",
        new AbortController().signal,
      )
    ).content,
    "港で会う",
  );
  await assert.rejects(
    f.network.fetch("http://example.org/invalid", new AbortController().signal),
    /ENCODING/,
  );
});

test("DNS待ちの取り消しでも取得へ進まず、読取処理を残さない", async () => {
  const controller = new AbortController();
  const network = new ResearchNetwork(
    directory,
    () => "",
    () => new Promise(() => {}),
  );
  const pending = network.fetch(
    "http://example.org/slow-dns",
    controller.signal,
  );
  controller.abort(Error("CANCELLED: テストの中止"));
  await assert.rejects(pending, /CANCELLED/);
});
