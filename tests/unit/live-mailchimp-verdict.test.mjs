import test from "node:test";
import assert from "node:assert/strict";
import { liveMailchimpVerdict } from "../e2e/tools/live-mailchimp-verdict.mjs";
test("only recent successful trusted live Mailchimp evidence clears the owner gate", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  const sha = "a".repeat(40);
  const run = {
    display_title: "Live Mailchimp",
    status: "completed",
    conclusion: "success",
    head_branch: "main",
    head_sha: sha,
    event: "schedule",
    created_at: new Date(now - 3600000).toISOString(),
  };
  const jobs = [{ name: "Verified live Mailchimp", conclusion: "success" }];
  const verdict = (change = {}, result = jobs, pin = null) =>
    liveMailchimpVerdict({ ...run, ...change }, result, pin, now);
  assert.equal(verdict(), true);
  for (const change of [
    { created_at: new Date(now - 36 * 3600000 - 1).toISOString() },
    { created_at: "invalid" },
    { created_at: new Date(now + 1).toISOString() },
    { status: "in_progress" },
    { conclusion: "failure" },
    { conclusion: "cancelled" },
    { event: "pull_request" },
    { display_title: "other" },
    { head_branch: "feature" },
  ])
    assert.equal(verdict(change), false);
  assert.equal(verdict({}, []), false);
  assert.equal(verdict({}, [{ ...jobs[0], conclusion: "skipped" }]), false);
  const bootstrap = {
    event: "workflow_dispatch",
    head_branch: "claude/ci1-pre-merge-checks",
  };
  assert.equal(verdict(bootstrap, jobs, sha), true);
  assert.equal(verdict(bootstrap, jobs, "b".repeat(40)), false);
  assert.equal(liveMailchimpVerdict(undefined, [], null, now), false);
});
