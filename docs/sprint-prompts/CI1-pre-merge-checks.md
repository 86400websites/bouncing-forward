# CI1 — Pre-merge regression checks

CI1 runs before the webinar merge. The owner makes the merge decision on GitHub Free. Code Check runs the unit suite and the existing static checks on each PR. After it passes, Preview Tests runs nine critical journeys against the PR head. The harness and provider tooling in automatic runs come from main. Only open same-repository PRs by trusted contributors are eligible. The workflow does not fetch or execute their scripts with the provider tokens.

## What the owner verifies

Run `node tests/e2e/tools/close-ci.mjs <PR-number>` on the current PR checkout with authenticated GitHub CLI access. Record the SHA and both Actions URLs. A missing result, failed journey, superseded head, or branch behind main produces NO-GO. The owner still performs the independent review and the rest of /close.

The selected desktop checks cover login/logout (AC-002), denied downloads for a visitor and a free account and allowed downloads for a buyer (AC-011–013), journal signup and Mailchimp read-back (FM-002), the sitemap and published blog series (PG-005–006), and test-mode checkout and purchase with entitlement and PDF delivery (PY-011 and PY-001). The full Launch Gate and daily read-only Morning Check remain available. For editorial changes, update the approved blog inventory JSON alongside the content. The trusted runner validates and reads that single data file at the PR head so new posts can pass before merge. On test changes that revise an existing contract, independently review the new expectations and run the regression suite from that reviewed commit using the manual workflow as well. The webinar PR supplies its new unit tests when it updates from main.

## Enable hosted regression

1. Configure the TEST credentials named by the regression workflow. Vercel access is read-only during the run. E2E_STRIPE_WEBHOOK_SECRET is the signing secret for this sandbox destination, matching the candidate Preview's STRIPE_WEBHOOK_SECRET. Enter values only through the provider dashboards.
2. Keep the existing Stripe TEST endpoint at the claude/t1-gate-suite branch, including its existing bypass configuration. Keep that branch. CI never edits the endpoint or assigns a Vercel alias. The browser and checkout return links use the immutable PR Preview. CI verifies the fixed receiver is configured for TEST before a real sandbox purchase. The purchase checks the legacy delivery path; a separate signed fixture proves the candidate handler grants the correct entitlement to a different throwaway TEST buyer.
3. Continue the manual full gate on the existing gate branch. Coordinate local runs with hosted tests because they share TEST identities. Morning Check remains read-only on Production.
4. After independent review, pin the runner commit in the repository variable CI1_REVIEWED_SHA. Bootstrap by dispatching Preview Tests on that exact CI1 ref with suite regression and the candidate PR head SHA. After CI1 merges, dispatch from main and remove the temporary pin.
5. For acceptance, record a disposable same-repository PR that builds but breaks one selected user journey. Capture the failed journey, NO-GO, new fixed head, both successful checks and the CI verifier’s pass. Close that proof PR without merging. Recheck Morning Check after production deploy. A missing sandbox credential or red check keeps these items pending.

At preparation the hosted repository secret list was empty. The production sitemap advertised a scheduled article returning 404. This branch filters it using the blog’s publication clock. No provider settings are changed by creating or opening this PR; the regression job reads deployment metadata and uses the existing sandbox destination.
