# CareerLift Global automatic sitemap

This repository builds and publishes an external XML sitemap for
[CareerLift Global](https://www.careerliftglobal.com/).

## What it publishes

- `sitemap.xml` — canonical URLs for currently published Blogger posts.
- The generator rediscovers the complete public Blogger post feed on every run,
  rather than only checking the newest page. Newly published posts are eligible
  for inclusion on the next successful refresh.
- Draft and scheduled-but-unpublished Blogger posts are not public feed entries
  and therefore are not included until Blogger actually publishes them.

The generator uses overlapping `start-index` scans, deduplicates Blogger entry
IDs and canonical URLs, requires 20 consecutive empty offsets before treating
the scan as complete, and fails closed if its scan limits are reached. It also
retains the minimum 800-post safety check.

## Refresh and hosting

The Netlify workflow checks Blogger's latest feed every five minutes and
deploys only when it detects a newly published URL. GitHub scheduled workflows
are best-effort, so this is not a guaranteed exact five-minute publication SLA.
The full generator still scans the complete feed and fails closed if discovery
is incomplete. The Netlify workflow also retains manual deployment and deploys
the WebSub callback function.

The expected project Pages URL is:

`https://theos250.github.io/careerlift-global-sitemap/sitemap.xml`

This URL is not live until the repository's Pages publishing source is set to
**GitHub Actions** and a deployment succeeds. In repository Settings → Pages →
Build and deployment → Source, select **GitHub Actions**. No custom domain or
DNS change is required.

### Netlify recovery mirror and Blogger WebSub notifications

Blogger's native sitemap remains the primary discovery source:
`https://www.careerliftglobal.com/sitemap.xml`. Netlify is a separate,
manual recovery mirror hosted on the existing provider-owned
`netlify.app` subdomain; no custom domain or DNS change is required.

The Netlify function `/.netlify/functions/blogger-websub` verifies Blogger's
WebSub challenge and HMAC-signed notifications. On a valid notification it
sends one `repository_dispatch` event to
`theos250/clg-content-engine`, which refreshes the Facebook candidate-plan
artifact. The callback does not deploy the sitemap, publish to Facebook, or
create a remote Facebook schedule.

The WebSub subscription workflow renews the seven-day subscription daily at
06:17 UTC (08:17 Kigali time) and can also be run manually. Notifications are
best-effort; Blogger must advertise a compatible hub and complete callback
verification. This does not guarantee Google crawling, indexing, ranking or
traffic.

The Netlify deployment remains manual. In GitHub repository Settings →
Secrets and variables → Actions, configure:
- `NETLIFY_AUTH_TOKEN` — a Netlify personal access token with access to the
  existing `effervescent-concha-70a086` site.
- `NETLIFY_SITE_ID` — the actual Netlify Site ID shown in Site configuration
  → General → Site details, not the site's display name or URL slug.

If a deployment reports `Project not found`, verify that the Site ID is exact
and that the access token belongs to a team/user with access to that site.
Do not paste access tokens into chat or commit them.

After the first successful deployment publishes the function, configure the
Netlify environment variables described under **WebSub activation and
secrets** below. The deployment can also copy Google's downloaded verification
HTML file from `careerlift-sitemap/netlify-verification.html` to the deployed
site root. Do not change Blogger's robots.txt or replace its native sitemap
submissions.

## Blogger sitemap preservation

This external sitemap is posts-only. It does not modify Blogger or replace
Blogger's native endpoints:

- `https://www.careerliftglobal.com/sitemap.xml`
- `https://www.careerliftglobal.com/sitemap-pages.xml`

The native pages sitemap remains responsible for Blogger static pages. The
external sitemap's `careerlift-sitemap/static-urls.txt` is intentionally empty
until individual static pages are verified as public, canonical and indexable.

## Validation and limitations

Every production build runs the offline regression suite, performs a live
Blogger feed scan, enforces the 800-post minimum, generates XML, and parses the
result before uploading the Pages artifact. The last successful live dry run
found 1,121 unique published post URLs across 97 requests and validated the
XML without writing files or deploying.

A sitemap helps search engines discover URLs; it does not guarantee crawling,
indexing, ranking, impressions or clicks. Keep both native Blogger sitemap
submissions in Search Console. Submit the external sitemap only after its
public URL has been verified.


### WebSub activation and secrets

After a successful Netlify deployment has published
`/.netlify/functions/blogger-websub`, configure these Netlify environment
variables under **Project configuration → Environment variables**:

- `WEBSUB_SECRET` — a random secret of at least 32 characters, shared with
  the GitHub Actions subscription workflow. It authenticates signed Blogger
  notifications.
- `CAREERLIFT_DISPATCH_TOKEN` — a fine-grained GitHub personal access token
  restricted to the private `theos250/clg-content-engine` repository, with
  **Contents: Read and write** permission. It allows the callback to send the
  `blogger_post_published` repository-dispatch event. It does not need
  Administration, organization, or Actions permissions.

Add `WEBSUB_SECRET` as a GitHub Actions repository secret in this repository
under **Settings → Secrets and variables → Actions**. Never commit either
secret or paste them into chat.

Once the Netlify environment variables are saved, redeploy the Netlify site
so the function receives them. Then run **Actions → Subscribe or renew
CareerLift Global Blogger WebSub notifications → Run workflow** once. Confirm
that the hub completes the callback verification challenge. The workflow
renews the subscription daily thereafter.

The Facebook workflow remains dry-run only. It produces a review artifact;
it does not publish or schedule Facebook posts. Human editorial approval is
still required.
