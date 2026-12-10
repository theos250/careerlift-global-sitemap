import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { processApprovedQueue } from "../netlify/functions/facebook-publish-scheduler.mjs";

const NOW = new Date("2026-12-10T07:00:00.000Z");
const ENV = {
  FACEBOOK_PUBLISH_ENABLED: "1",
  FACEBOOK_PAGE_ID: "123456789",
  FACEBOOK_PAGE_ACCESS_TOKEN: "test-page-token",
  CAREERLIFT_DISPATCH_TOKEN: "test-github-token",
};

function approved(status = "approved", overrides = {}) {
  return {
    id: "clg-2026-12-10-001",
    status,
    scheduled_for: "2026-12-10T08:00:00+02:00",
    message: "Read this CareerLift Global guide.",
    link: "https://www.careerliftglobal.com/2026/12/career-guide.html",
    ...overrides,
  };
}

function mockFetch(initialQueue, { metaPostFails = false } = {}) {
  let queue = structuredClone(initialQueue);
  let sha = "queue-sha-1";
  const calls = [];
  const fetchImpl = async (input, options = {}) => {
    const url = String(input);
    calls.push({ url, method: options.method || "GET" });
    if (url.includes("api.github.com") && (!options.method || options.method === "GET")) {
      return {
        ok: true, status: 200,
        text: async () => JSON.stringify({
          sha, content: Buffer.from(JSON.stringify(queue), "utf8").toString("base64"),
        }),
      };
    }
    if (url.includes("api.github.com") && options.method === "PUT") {
      const body = JSON.parse(options.body);
      queue = JSON.parse(Buffer.from(body.content, "base64").toString("utf8"));
      sha = `queue-sha-${calls.length}`;
      return { ok: true, status: 200, text: async () => JSON.stringify({ content: { sha } }) };
    }
    if (url.includes("graph.facebook.com") && (!options.method || options.method === "GET")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: "123456789", name: "CareerLift Global" }) };
    }
    if (url.includes("graph.facebook.com") && options.method === "POST") {
      if (metaPostFails) {
        return { ok: false, status: 500, text: async () => JSON.stringify({ error: { message: "Temporary Meta failure" } }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: "123456789_987654321" }) };
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  return { fetchImpl, calls, getQueue: () => queue };
}

test("publishing is disabled by default and makes no network requests", async () => {
  const mock = mockFetch({ version: 1, items: [approved()] });
  const result = await processApprovedQueue({ env: {}, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "disabled");
  assert.equal(mock.calls.length, 0);
});

test("only an approved due item is locked and published", async () => {
  const mock = mockFetch({ version: 1, items: [
    approved("pending_review", { id: "clg-pending-01" }),
    approved("approved", { scheduled_for: "2026-12-10T06:00:00+02:00" }),
  ] });
  const result = await processApprovedQueue({ env: ENV, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "published");
  assert.equal(result.page_name, "CareerLift Global");
  assert.equal(result.facebook_post_id, "123456789_987654321");
  assert.equal(mock.getQueue().items[0].status, "pending_review");
  assert.equal(mock.getQueue().items[1].status, "published");
  assert.equal(mock.calls.filter(call => call.method === "POST").length, 1);
  assert.equal(mock.calls.filter(call => call.method === "PUT").length, 2);
});

test("no due posts causes no Meta API call", async () => {
  const mock = mockFetch({ version: 1, items: [approved("approved", {
    scheduled_for: "2026-12-10T10:00:00+02:00",
  })] });
  const result = await processApprovedQueue({ env: ENV, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "idle");
  assert.equal(mock.calls.some(call => call.url.includes("graph.facebook.com")), false);
});

test("enforces 64 minutes between confirmed posts", async () => {
  const mock = mockFetch({ version: 1, items: [
    approved("published", { id: "clg-previous-01", published_at: "2026-12-10T06:30:00.000Z" }),
    approved("approved"),
  ] });
  const result = await processApprovedQueue({ env: ENV, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "waiting");
  assert.equal(mock.calls.some(call => call.url.includes("graph.facebook.com")), false);
});

test("unresolved attempts block the entire queue", async () => {
  const mock = mockFetch({ version: 1, items: [
    approved("manual_reconciliation"),
    approved("approved", { id: "clg-next-001" }),
  ] });
  const result = await processApprovedQueue({ env: ENV, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "manual_reconciliation_required");
  assert.equal(mock.calls.some(call => call.url.includes("graph.facebook.com")), false);
});

test("rejects non-CareerLift links without publishing", async () => {
  const mock = mockFetch({ version: 1, items: [
    approved("approved", { link: "https://example.com/fake" }),
  ] });
  const result = await processApprovedQueue({ env: ENV, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "invalid_approved_items");
  assert.equal(mock.calls.some(call => call.url.includes("graph.facebook.com")), false);
});

test("ambiguous Meta failures are held and never retried automatically", async () => {
  const mock = mockFetch({ version: 1, items: [approved()] }, { metaPostFails: true });
  const result = await processApprovedQueue({ env: ENV, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "manual_reconciliation_required");
  assert.equal(mock.getQueue().items[0].status, "manual_reconciliation");
  assert.equal(mock.calls.filter(call => call.method === "POST").length, 1);
});

test("missing credentials fail closed without network requests", async () => {
  const mock = mockFetch({ version: 1, items: [approved()] });
  const result = await processApprovedQueue({
    env: { FACEBOOK_PUBLISH_ENABLED: "1" }, fetchImpl: mock.fetchImpl, now: NOW,
  });
  assert.equal(result.status, "configuration_missing");
  assert.equal(mock.calls.length, 0);
});

test("read-only Page verification works while publishing is disabled", async () => {
  const mock = mockFetch({ version: 1, items: [] });
  const result = await processApprovedQueue({
    env: { FACEBOOK_VERIFY_PAGE: "1", FACEBOOK_PAGE_ID: "123456789",
      FACEBOOK_PAGE_ACCESS_TOKEN: "test-page-token" },
    fetchImpl: mock.fetchImpl, now: NOW,
  });
  assert.equal(result.status, "verified_read_only");
  assert.equal(result.publishing_enabled, false);
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].method, "GET");
  assert.equal(mock.calls[0].url.includes("graph.facebook.com"), true);
});

test("rejects scheduled posts without an explicit timezone", async () => {
  const mock = mockFetch({ version: 1, items: [
    approved("approved", { scheduled_for: "2026-12-10T06:00:00" }),
  ] });
  const result = await processApprovedQueue({ env: ENV, fetchImpl: mock.fetchImpl, now: NOW });
  assert.equal(result.status, "invalid_approved_items");
  assert.equal(mock.calls.some(call => call.url.includes("graph.facebook.com")), false);
});
