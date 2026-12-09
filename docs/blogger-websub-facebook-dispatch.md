# Blogger WebSub dispatch to the Facebook candidate planner

The Netlify `blogger-websub` callback verifies Blogger's WebSub challenge and
validates the HMAC signature on every notification. After a valid notification
it sends one `repository_dispatch` event named `blogger_post_published` to
`theos250/clg-content-engine`.

The target workflow fetches CareerLift's public Blogger feed and uploads a
15-slot daily Facebook candidate-plan artifact. It does not publish to
Facebook, create a remote Facebook schedule, write to Blogger, or deploy the
Netlify sitemap. Netlify sitemap deployment remains a separate manual recovery
action.

## Required Netlify environment variables

Configure these under the Netlify site's **Project configuration →
Environment variables**:

- `WEBSUB_SECRET`: a random secret of at least 32 characters. The same value
  must be stored as a GitHub Actions repository secret in
  `theos250/careerlift-global-sitemap`.
- `CAREERLIFT_DISPATCH_TOKEN`: a fine-grained GitHub personal access token
  restricted to `theos250/clg-content-engine`, with **Contents: Read and
  write** permission. The token is used only to dispatch the dry-run planner.
  It does not require access to the sitemap repository, Actions, Administration,
  or organization settings.

Never commit either value, print it in logs, or paste it into chat. If the
GitHub API returns HTTP 404, check that the token's repository access includes
the private `clg-content-engine` repository and that Contents write permission
is enabled.

## Netlify deployment credentials

The separate manual Netlify deployment workflow uses GitHub Actions secrets:

- `NETLIFY_AUTH_TOKEN`: a Netlify personal access token with access to the
  existing site.
- `NETLIFY_SITE_ID`: the actual Site ID from Netlify Site configuration →
  General → Site details. Do not use the site's display name or URL slug.

A `Project not found` deployment error means the Site ID is incorrect or the
token cannot access that site. Verify both values in Netlify; do not paste the
token into chat.

## Activation and verification

1. Successfully deploy the Netlify function with the manual Netlify recovery
   workflow.
2. Confirm the Netlify environment variables are set.
3. Run **Actions → Subscribe or renew CareerLift Global Blogger WebSub
   notifications → Run workflow** once.
4. Confirm the WebSub hub completes the callback verification challenge.
5. Publish a harmless test Blogger post and confirm the Netlify function logs
   show `notification_signature_accepted` and
   `facebook_feed_dispatch_accepted`.
6. Confirm `theos250/clg-content-engine` records a
   `repository_dispatch` run and uploads
   `careerlift-facebook-daily-candidate-plan`.

The subscription workflow renews the seven-day lease daily. Notifications are
best-effort and depend on Blogger advertising a compatible hub. Editorial
approval remains mandatory for every Facebook candidate.
