# CI1 independent review — PR #57

Merge base `de9d7d031bcb4437844755a043f11a57c89e769d`

Reviewed head `c5f559e1653466b30af9095a464395a4183e59c3`

**No findings.** The reviewed commit is eligible for the hosted TEST run. Leave the existing Stripe sandbox endpoint and its branch in place.

- Verified the merge base, head and 26 changed files. `git diff --check` passed. Independently ran all 15 unit tests. All passed with zero skips.
- Verified that protected browser tests stop unless Vercel supplies a secure cookie scoped to the Preview host. Fixture login verifies the origin and form before entering credentials. Both credential-free regression tests passed.
- Reviewed trusted workflow selection, Preview commit verification, checkout and return handling, the separate candidate webhook proof, fixture cleanup, full-suite coexistence, secret scanning and `/close` enforcement.

**Merge remains pending.** The hosted regression must pass for this exact commit, including the real Stripe sandbox checkout and candidate webhook proof. Run `node tests/e2e/tools/close-ci.mjs 57` immediately before merging. On this repository’s GitHub Free setup, the owner enforces that final step.

**APPROVE**

## Independent review of the Node 22 runner

Merge base `de9d7d031bcb4437844755a043f11a57c89e769d`

Reviewed head `3094ad80fd831ce6ba5259a59fd8182c90d20509`

**No findings.** The hosted TEST regression can start on the reviewed commit. Keep the existing Stripe sandbox webhook and its branch in place.

- Verified the merge base, head, and 28 changed files. Rechecked all five files changed since the prior approved commit.
- Confirmed Code Check, Preview tests, and the morning check select Node 22 for the test commands. Both locked Supabase packages require Node 22 or newer.
- Confirmed failure diagnostics print predefined labels, known filenames, and numeric source lines. Raw error messages and test reports stay on the runner. The existing credential guards, cleanup checks, and merge-verification rules still apply.
- `git diff --check` and the regression runner’s syntax check passed. All 15 unit tests passed locally on Node 24.15.0, with zero skips.

**Merge remains pending.** The hosted Node 22 run must pass checkout, candidate webhook fulfilment, cleanup, and the other required journeys on this head. Run `node tests/e2e/tools/close-ci.mjs 57` immediately before merging.

**APPROVE**

## Independent review of the automated Stripe delivery gate

Merge base `de9d7d031bcb4437844755a043f11a57c89e769d`

Reviewed head `cb864a32f9d42290b1b2ec2bdf58ddbafc059f66`

**No findings.** The reviewed commit is eligible for the hosted TEST run. Keep the existing Stripe sandbox webhook and its branch in place.

- Verified the merge base, head, and 29 changed files. Reviewed all seven files changed since the prior approval.
- Matched the CLI checksum to Stripe’s published Linux archive. The workflow verifies it before extraction. The CLI receives the Stripe TEST key through its environment and emits only predefined failure codes to hosted logs.
- Verified that the app checkout belongs to the test buyer. The delivery test requires a separate paid Stripe sandbox session for that buyer, an active entitlement, and the premium email tag. The candidate webhook test uses a different buyer and checks both PDFs before and after fulfilment, plus denial for another free account. Both buyers are registered for cleanup.
- `git diff --check` and the regression runner syntax check passed. All 15 local unit tests passed with zero skips.

**Merge remains pending.** The hosted run must prove Stripe delivery, candidate fulfilment, and cleanup on this exact commit. Run `node tests/e2e/tools/close-ci.mjs 57` immediately before merging.

**APPROVE**

## Independent review of payment report verification

Merge base `de9d7d031bcb4437844755a043f11a57c89e769d`

Reviewed head `17e2af0b40552e7c060f5c93172e27ad170ac448`

**No findings.** This commit is eligible for the hosted TEST run with the existing Stripe sandbox webhook.

- Confirmed the pinned range contains 30 changed files. Reviewed all three files changed since the previous approval.
- Independently verified that the runner accepts passing payment tests with either tag format. It rejects missing, duplicate, skipped, failed, retried, and wrong-project results.
- `git diff --check` and the runner syntax check passed. All 15 previously reviewed unit tests passed independently. The builder reported all 16 tests passed, including the new regression test. I exercised its cases in memory to keep this review read-only.

**Merge remains pending.** Require a successful hosted regression on this exact head and a passing `node tests/e2e/tools/close-ci.mjs 57` immediately before merging.

**APPROVE**

## Independent review of hosted Mailchimp diagnostics

**CI1 independent review · PR #57**

**No findings.** The focused hosted diagnostic run can proceed on this commit. The newsletter and premium-tag checks still require successful hosted results before merge.

- Confirmed the pinned range contains 31 changed files and reviewed all three files changed since the previous approval.
- Verified that the new diagnostics print only an HTTP status code, predefined Mailchimp failure labels, and allowlisted filenames with numeric line numbers. The newsletter test still requires HTTP 200, the expected response body, and visible signup confirmation.
- `git diff --check` and the runner syntax check passed. I independently ran 15 unit tests with zero failures or skips. The builder reported all 16 passed.

**Merge remains pending.** Require a successful full hosted regression for this exact head, followed by `node tests/e2e/tools/close-ci.mjs 57` immediately before merging.

Merge base `de9d7d031bcb4437844755a043f11a57c89e769d` · Reviewed head `39052079d9489e585b409b7a07d67c41decc2c3a`

**APPROVE**

## Independent review of the PR and live Mailchimp suites

**CI1 independent review · PR #57**

**No findings.** The reviewed commit is eligible for both the hosted PR regression and the real Mailchimp check. Keep the existing Stripe sandbox webhook and its branch in place.

- Verified the 34-file pinned range and all 13 files changed since the prior approval. The PR suite checks newsletter behavior, candidate checkout, signed fulfilment, and PDF access. The daily suite verifies real newsletter signup, Stripe sandbox delivery, and premium tagging against the pinned receiver Preview.
- Confirmed that the receiver commit is already in the merge base. The workflow verifies the branch, Vercel project, deployment, and commit before using fixture credentials. Only the live suite receives Mailchimp credentials.
- Confirmed that the merge verifier requires the latest trusted live run to have succeeded within 36 hours, including its named job. A newer pending or failed run blocks merge. The focused verdict test, JavaScript syntax checks, and `git diff --check` passed independently.

**Merge remains pending.** The previous newsletter and premium-tag failures still require fresh hosted evidence. Require green Code Check and Preview regression results for this head, a green live Mailchimp run, and a passing `node tests/e2e/tools/close-ci.mjs 57` immediately before merging.

Merge base `de9d7d031bcb4437844755a043f11a57c89e769d` · Reviewed head `ec003c4dbc3d0200bfc34883745a4c0e3f864a38`

**APPROVE**
