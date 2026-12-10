import { Buffer } from "node:buffer";

const GRAPH_VERSION = "v27.0";
const REPOSITORY = "theos250/clg-content-engine";
const QUEUE_PATH = "data/facebook-approved-queue.json";
const MIN_POST_INTERVAL_MS = 64 * 60 * 1000;
const SITE_HOST = "careerliftglobal.com";

function result(status, extra = {}) {
  return { status, ...extra };
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return {}; }
}

async function githubRequest(path, { method = "GET", token, body, fetchImpl }) {
  const response = await fetchImpl(`https://api.github.com/repos/${REPOSITORY}/contents/${path}${method === "GET" ? "?ref=main" : ""}`, {
    method,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "CareerLift-Facebook-Scheduler",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const payload = safeJson(await response.text());
  if (!response.ok) {
    const error = new Error(`GitHub content request failed with HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function readQueue(token, fetchImpl) {
  const file = await githubRequest(QUEUE_PATH, { token, fetchImpl });
  const raw = Buffer.from(file.content || "", "base64").toString("utf8");
  const queue = JSON.parse(raw);
  if (!queue || !Array.isArray(queue.items)) throw new Error("Facebook approval queue has an invalid structure.");
  return { queue, sha: file.sha };
}

async function writeQueue(queue, sha, token, fetchImpl, message) {
  const content = Buffer.from(JSON.stringify(queue, null, 2) + "\n", "utf8").toString("base64");
  const updated = await githubRequest(QUEUE_PATH, {
    method: "PUT",
    token,
    fetchImpl,
    body: { message, content, sha, branch: "main" },
  });
  return updated.content?.sha || null;
}

function validateApprovedItem(item) {
  if (!/^[A-Za-z0-9._:-]{3,100}$/.test(String(item.id || ""))) {
    throw new Error("Missing or invalid queue item ID.");
  }
  const message = String(item.message || "").trim();
  if (!message || message.length > 5000) throw new Error("Post message must contain 1–5000 characters.");
  const link = String(item.link || "").trim();
  const url = new URL(link);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (url.protocol !== "https:" || !(host === SITE_HOST || host.endsWith("." + SITE_HOST))) {
    throw new Error("Post link must be an HTTPS CareerLift Global URL.");
  }
  const scheduledValue = String(item.scheduled_for || "");
  if (!/(Z|[+-]\\d{2}:\\d{2})$/i.test(scheduledValue)) {
    throw new Error("scheduled_for must include an explicit timezone offset.");
  }
  const scheduled = Date.parse(scheduledValue);
  if (!Number.isFinite(scheduled)) throw new Error("Post needs a valid ISO-8601 scheduled_for timestamp.");
  return { message, link, scheduled };
}

async function verifyPage(pageId, pageToken, fetchImpl) {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${pageId}`);
  url.searchParams.set("fields", "id,name");
  url.searchParams.set("access_token", pageToken);
  const response = await fetchImpl(url, { method: "GET" });
  const payload = safeJson(await response.text());
  if (!response.ok || payload.error || String(payload.id || "") !== pageId) {
    throw new Error("Meta Page verification failed. Check the Page ID, token, and Page permissions.");
  }
  return { page_id: pageId, page_name: payload.name || "Facebook Page" };
}

async function publishLinkPost(pageId, pageToken, message, link, fetchImpl) {
  const response = await fetchImpl(
    `https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/feed`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ message, link, access_token: pageToken }),
    },
  );
  const payload = safeJson(await response.text());
  if (!response.ok || payload.error || !payload.id) {
    throw new Error("Meta did not confirm the post. The queue item will be held for manual reconciliation.");
  }
  return String(payload.id);
}

/**
 * Scheduled Netlify handler core. All external calls are injectable for tests.
 * Only queue items explicitly marked approved can reach the Meta publish call.
 */
export async function processApprovedQueue({
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
} = {}) {
  const pageId = String(env.FACEBOOK_PAGE_ID || "").trim();
  const pageToken = String(env.FACEBOOK_PAGE_ACCESS_TOKEN || "").trim();
  const githubToken = String(env.CAREERLIFT_DISPATCH_TOKEN || "").trim();

  // Temporary read-only verification mode. It never reads the queue or publishes.
  if (env.FACEBOOK_VERIFY_PAGE === "1") {
    if (!pageId || !pageToken) {
      return result("configuration_missing", { published: false, missing: [
        ...(!pageId ? ["FACEBOOK_PAGE_ID"] : []),
        ...(!pageToken ? ["FACEBOOK_PAGE_ACCESS_TOKEN"] : []),
      ] });
    }
    const page = await verifyPage(pageId, pageToken, fetchImpl);
    return result("verified_read_only", { published: false, page_name: page.page_name,
      page_id: page.page_id, publishing_enabled: false });
  }

  if (env.FACEBOOK_PUBLISH_ENABLED !== "1") {
    return result("disabled", { published: false, reason: "FACEBOOK_PUBLISH_ENABLED is not 1." });
  }
  if (!pageId || !pageToken || !githubToken) {
    return result("configuration_missing", { published: false, missing: [
      ...(!pageId ? ["FACEBOOK_PAGE_ID"] : []),
      ...(!pageToken ? ["FACEBOOK_PAGE_ACCESS_TOKEN"] : []),
      ...(!githubToken ? ["CAREERLIFT_DISPATCH_TOKEN"] : []),
    ] });
  }

  let loaded;
  try {
    loaded = await readQueue(githubToken, fetchImpl);
  } catch (error) {
    if (error.status === 404) return result("queue_not_installed", { published: false });
    throw error;
  }
  const { queue } = loaded;
  const inflight = queue.items.find(item => item.status === "publishing");
  if (inflight) {
    return result("manual_reconciliation_required", { published: false, item_id: inflight.id,
      reason: "A previous attempt is unresolved; automatic retries are blocked." });
  }
  const unresolved = queue.items.find(item => item.status === "manual_reconciliation");
  if (unresolved) {
    return result("manual_reconciliation_required", { published: false, item_id: unresolved.id,
      reason: "Resolve the previous ambiguous attempt before processing another post." });
  }

  const lastPublished = queue.items
    .filter(item => item.status === "published" && Number.isFinite(Date.parse(item.published_at || "")))
    .map(item => Date.parse(item.published_at))
    .sort((a, b) => b - a)[0];
  const currentTime = now.getTime();
  if (lastPublished && currentTime < lastPublished + MIN_POST_INTERVAL_MS) {
    return result("waiting", { published: false,
      next_allowed_at: new Date(lastPublished + MIN_POST_INTERVAL_MS).toISOString() });
  }

  const invalidDue = [];
  const due = [];
  for (const item of queue.items) {
    if (item.status !== "approved") continue;
    try {
      const validated = validateApprovedItem(item);
      if (validated.scheduled <= currentTime) due.push({ item, ...validated });
    } catch (error) {
      invalidDue.push({ id: item.id || null, reason: error.message });
    }
  }
  if (!due.length) {
    return result(invalidDue.length ? "invalid_approved_items" : "idle", {
      published: false, invalid_items: invalidDue,
      reason: invalidDue.length ? "Invalid approved entries were skipped; correct them before publishing." : "No approved posts are due.",
    });
  }
  due.sort((a, b) => a.scheduled - b.scheduled || String(a.item.id).localeCompare(String(b.item.id)));
  const selected = due[0];

  // Verify the exact Page identity and token before persisting a publishing lock.
  const page = await verifyPage(pageId, pageToken, fetchImpl);
  selected.item.status = "publishing";
  selected.item.prepared_at = now.toISOString();
  let queueSha = await writeQueue(queue, loaded.sha, githubToken, fetchImpl,
    `chore: lock approved Facebook post ${selected.item.id}`);

  try {
    const postId = await publishLinkPost(pageId, pageToken, selected.message, selected.link, fetchImpl);
    selected.item.status = "published";
    selected.item.published_at = now.toISOString();
    selected.item.facebook_post_id = postId;
    queueSha = await writeQueue(queue, queueSha, githubToken, fetchImpl,
      `chore: record Facebook post ${selected.item.id}`);
    return result("published", { published: true, page_name: page.page_name,
      item_id: selected.item.id, facebook_post_id: postId, published_at: selected.item.published_at,
      queue_sha: queueSha });
  } catch (error) {
    selected.item.status = "manual_reconciliation";
    selected.item.error = String(error.message || "Unknown publishing error").slice(0, 300);
    try {
      await writeQueue(queue, queueSha, githubToken, fetchImpl,
        `chore: hold ambiguous Facebook post ${selected.item.id}`);
    } catch {
      // The persisted 'publishing' lock still blocks retries if the follow-up
      // state update fails. Never attempt the Meta request again automatically.
    }
    return result("manual_reconciliation_required", { published: false,
      item_id: selected.item.id, reason: "Meta did not confirm the post; inspect the Page before any manual retry." });
  }
}

export default async function handler() {
  try {
    const outcome = await processApprovedQueue();
    console.info(JSON.stringify({ component: "facebook-publish-scheduler", ...outcome }));
    return new Response(JSON.stringify(outcome), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch (error) {
    console.error(JSON.stringify({ component: "facebook-publish-scheduler", status: "error",
      error_name: error instanceof Error ? error.name : "UnknownError" }));
    return new Response(JSON.stringify({ status: "error", published: false }), {
      status: 500,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
}

export const config = { schedule: "*/5 * * * *" };
