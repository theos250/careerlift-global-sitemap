import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";

import handler from "./blogger-websub.mjs";

const SECRET = "careerLift-websub-test-secret-which-is-long-enough";
const TOPIC = "https://www.blogger.com/feeds/2544318268497168313/posts/default?alt=atom";

function signature(body, secret = SECRET) {
  return "sha1=" + createHmac("sha1", secret).update(body).digest("hex");
}

test("GET WebSub subscription verification returns the challenge", async () => {
  const url = new URL("https://example.test/.netlify/functions/blogger-websub");
  url.searchParams.set("hub.mode", "subscribe");
  url.searchParams.set("hub.topic", TOPIC);
  url.searchParams.set("hub.challenge", "careerLift-test-challenge");

  const response = await handler(new Request(url));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "careerLift-test-challenge");
});

test("valid signed notification dispatches only the dry-run planner", async (t) => {
  const previousSecret = process.env.WEBSUB_SECRET;
  const previousToken = process.env.CAREERLIFT_DISPATCH_TOKEN;
  const previousFetch = globalThis.fetch;
  const calls = [];

  process.env.WEBSUB_SECRET = SECRET;
  process.env.CAREERLIFT_DISPATCH_TOKEN = "test-github-token";
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(null, { status: 204 });
  };

  t.after(() => {
    if (previousSecret === undefined) delete process.env.WEBSUB_SECRET;
    else process.env.WEBSUB_SECRET = previousSecret;
    if (previousToken === undefined) delete process.env.CAREERLIFT_DISPATCH_TOKEN;
    else process.env.CAREERLIFT_DISPATCH_TOKEN = previousToken;
    globalThis.fetch = previousFetch;
  });

  const body = Buffer.from("<feed><entry><title>New CareerLift post</title></entry></feed>");
  const request = new Request("https://example.test/.netlify/functions/blogger-websub", {
    method: "POST",
    headers: { "x-hub-signature": signature(body) },
    body,
  });

  const response = await handler(request);
  assert.equal(response.status, 202);
  assert.equal(await response.text(), "Facebook candidate-plan refresh requested");
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    "https://api.github.com/repos/theos250/clg-content-engine/dispatches",
  );
  assert.equal(calls[0].options.method, "POST");
  assert.equal(
    JSON.parse(calls[0].options.body).event_type,
    "blogger_post_published",
  );
});

test("invalid notification signature is rejected without dispatch", async (t) => {
  const previousSecret = process.env.WEBSUB_SECRET;
  const previousToken = process.env.CAREERLIFT_DISPATCH_TOKEN;
  const previousFetch = globalThis.fetch;
  let called = false;

  process.env.WEBSUB_SECRET = SECRET;
  process.env.CAREERLIFT_DISPATCH_TOKEN = "test-github-token";
  globalThis.fetch = async () => {
    called = true;
    return new Response(null, { status: 204 });
  };

  t.after(() => {
    if (previousSecret === undefined) delete process.env.WEBSUB_SECRET;
    else process.env.WEBSUB_SECRET = previousSecret;
    if (previousToken === undefined) delete process.env.CAREERLIFT_DISPATCH_TOKEN;
    else process.env.CAREERLIFT_DISPATCH_TOKEN = previousToken;
    globalThis.fetch = previousFetch;
  });

  const body = Buffer.from("<feed/>");
  const request = new Request("https://example.test/.netlify/functions/blogger-websub", {
    method: "POST",
    headers: { "x-hub-signature": "sha1=deadbeef" },
    body,
  });

  const response = await handler(request);
  assert.equal(response.status, 401);
  assert.equal(called, false);
});
