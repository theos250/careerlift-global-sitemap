# CareerLift Global Facebook Page publishing

## Architecture

The Netlify Scheduled Function `facebook-publish-scheduler` checks the approved
queue in the private `theos250/clg-content-engine` repository every five
minutes. It publishes at most one due link post per invocation and enforces a
minimum 64-minute interval between confirmed posts.

The queue remains the approval boundary: only entries with
`status: "approved"` can be published. Candidate plans and items marked
`pending_review`, `editorial_review_required`, or `held_for_review` are never
published automatically.

## Netlify environment variables

Configure these in Netlify → Project configuration → Environment variables
for the `effervescent-concha-70a086` site. Keep values in Netlify's secure
environment storage; never put tokens in GitHub files or chat.

| Variable | Type | Purpose |
|---|---|---|
| `CAREERLIFT_DISPATCH_TOKEN` | Secret | Existing fine-grained GitHub token. Must have Contents read/write on `theos250/clg-content-engine`. |
| `FACEBOOK_PAGE_ID` | Variable | Numeric CareerLift Facebook Page ID. |
| `FACEBOOK_PAGE_ACCESS_TOKEN` | Secret | Page access token with the required publishing permissions. |
| `FACEBOOK_VERIFY_PAGE` | Variable | Temporarily set to `1` for read-only Page verification. |
| `FACEBOOK_PUBLISH_ENABLED` | Variable | Keep `0`/unset during setup. Set to `1` only after verification and queue approval are ready. |

The existing `CAREERLIFT_DISPATCH_TOKEN` must be scoped to the private
content-engine repository with Contents read/write. It is already used by the
Blogger WebSub bridge for repository dispatch; do not expose or paste it.

## Meta permissions

The Page access token must be issued for the CareerLift Page by a person who
can perform the Page's `CREATE_CONTENT` task. The Meta app must have
`pages_manage_posts`, `pages_read_engagement`, and `pages_show_list`.
The scheduler first checks the Page ID and name with a read-only Graph API
request before it attempts any post.

## Safe activation sequence

1. Deploy this function to the existing Netlify site. The publishing switch
   defaults to OFF, so deployment alone cannot publish.
2. Add `FACEBOOK_PAGE_ID` and `FACEBOOK_PAGE_ACCESS_TOKEN` in Netlify.
3. Temporarily set `FACEBOOK_VERIFY_PAGE=1` and leave
   `FACEBOOK_PUBLISH_ENABLED=0` or unset.
4. In Netlify → Functions, open `facebook-publish-scheduler` and inspect the
   invocation log. A successful read-only check reports
   `verified_read_only` and the Page name. It does not read the queue or post.
5. Remove `FACEBOOK_VERIFY_PAGE` or set it to `0`.
6. Keep `FACEBOOK_PUBLISH_ENABLED=0` until the owner is ready for approved
   queue entries to go live. Set it to `1` only after the Page verification
   succeeds and the queue has reviewed, explicitly approved entries.

## Queue format and approval

The queue is stored at
`data/facebook-approved-queue.json` in the private content-engine repository.
A queue entry must contain:

    {
      "id": "clg-2026-12-10-001",
      "status": "approved",
      "scheduled_for": "2026-12-10T09:00:00+02:00",
      "message": "Reviewed Facebook caption.",
      "link": "https://www.careerliftglobal.com/2026/12/article.html"
    }

Add or change queue entries through a reviewed GitHub change. Only first-party
HTTPS links on `careerliftglobal.com` are accepted. Messages are limited to
5,000 characters. Do not copy a candidate plan into the approved queue until
the full article, deadline, eligibility, claims and link have been reviewed.

## Duplicate protection and failure handling

Before the Meta write, the function changes the queue item to `publishing` and
commits that lock to GitHub. After Meta confirms success, it records
`published`, the Facebook post ID and the timestamp.

If the Meta response is ambiguous or the request times out, the item is held as
`manual_reconciliation`. Any unresolved `publishing` or
`manual_reconciliation` item blocks the entire queue. The function never
retries an uncertain post automatically. Inspect the Page first, then resolve
the queue state manually.

The scheduler sends no more than one post per invocation and enforces at least
64 minutes between confirmed posts. Delayed posts are not sent in a burst.
To stop publishing immediately, set `FACEBOOK_PUBLISH_ENABLED=0` or remove
that variable.

## Cost and runtime

Netlify Scheduled Functions are available on all Netlify pricing plans and
have a 30-second execution limit. This reuses the existing Netlify site and
GitHub repository; it does not add a paid scheduler or a third-party posting
subscription.
