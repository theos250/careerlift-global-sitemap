# Blogger WebSub dispatch to the Facebook feed planner

The existing Netlify `blogger-websub` callback continues to verify Blogger's
WebSub challenge and validate the HMAC signature before dispatching workflows.

After an authenticated notification it now:
1. Dispatches the existing sitemap deployment workflow in this repository.
2. Sends a `repository_dispatch` event named `blogger_post_published` to
   `theos250/clg-content-engine`.

The target workflow only fetches the public Blogger feed and uploads a
15-slot daily Facebook candidate-plan artifact. It does not publish to Facebook.

## Required token configuration

Use the secret/environment variable name `CAREERLIFT_DISPATCH_TOKEN`.
Do not use the `GITHUB_` prefix; GitHub reserves that prefix for its own
Actions variables and secrets.

Configure the same fine-grained GitHub token in both places:
- GitHub Actions repository secret `CAREERLIFT_DISPATCH_TOKEN` in
  `theos250/careerlift-global-sitemap`.
- Netlify environment variable `CAREERLIFT_DISPATCH_TOKEN` for the
  `effervescent-concha-70a086` site.

The token must include both repositories:
- `theos250/careerlift-global-sitemap` with Actions: read and write, for
  the existing workflow dispatch.
- `theos250/clg-content-engine` with Contents: read and write, for
  repository dispatch.

Keep the token in secret/environment-variable storage only; never commit it
or print it in logs.

If the token cannot dispatch the second event, the function returns HTTP 502
after logging a status-only failure event so the WebSub hub can retry. No
credential or notification payload is logged.

## Activation and verification

After deploying the updated function:
- Confirm Blogger WebSub GET verification is accepted.
- Publish a harmless test post or use a controlled feed update.
- Confirm Netlify logs show `notification_signature_accepted` and
  `facebook_feed_dispatch_accepted`.
- Confirm the content-engine workflow runs from a `repository_dispatch`
  event and uploads `careerlift-facebook-daily-candidate-plan`.

The workflow refresh is a planning-only action. Human review remains mandatory;
there is no Facebook Page token or publishing endpoint in this integration.
