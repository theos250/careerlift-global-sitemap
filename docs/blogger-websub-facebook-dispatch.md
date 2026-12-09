# Blogger WebSub dispatch to the Facebook feed planner

The existing Netlify `blogger-websub` callback continues to verify Blogger's
WebSub challenge and validate the HMAC signature before dispatching workflows.

After an authenticated notification it now:
1. Dispatches the existing sitemap deployment workflow in this repository.
2. Sends a `repository_dispatch` event named `blogger_post_published` to
   `theos250/clg-content-engine`.

The target workflow only fetches the public Blogger feed and uploads a
15-slot daily Facebook candidate-plan artifact. It does not publish to Facebook.

## Required Netlify environment configuration

The existing `GITHUB_DISPATCH_TOKEN` must be a GitHub token that can access
both repositories:
- `theos250/careerlift-global-sitemap` for the existing workflow dispatch.
- `theos250/clg-content-engine` for repository dispatch.

For a fine-grained token, include both repositories and grant the required
Actions write permission for workflow dispatch in the sitemap repository and
Contents write permission for repository dispatch in the content-engine
repository. Keep the token in Netlify environment variables only; never commit
it or print it in logs.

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
