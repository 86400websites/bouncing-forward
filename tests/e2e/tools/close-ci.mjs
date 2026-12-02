import { execFileSync } from "node:child_process";
import { liveMailchimpVerdict } from "./live-mailchimp-verdict.mjs";
function gh(...args) {
  return JSON.parse(
    execFileSync("gh", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );
}
function requireFact(condition, message) {
  if (!condition) throw new Error(message);
}
function main() {
  const pr = process.argv[2];
  requireFact(/^\d+$/.test(pr ?? ""), "Supply a pull request number.");
  const repo = "86400websites/bouncing-forward";
  const api = "repos/" + repo;
  const pull = gh("api", api + "/pulls/" + pr);
  const sha = pull.head.sha;
  requireFact(
    pull.state === "open" &&
      pull.base.ref === "main" &&
      pull.head.repo?.full_name === repo,
    "Expected an open same-repository PR targeting main.",
  );
  requireFact(
    execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() ===
      sha,
    "Local checkout differs from the PR head.",
  );
  const base = gh("api", api + "/branches/main").commit.sha;
  const comparison = gh("api", api + "/compare/" + base + "..." + sha);
  requireFact(
    ["ahead", "identical"].includes(comparison.status),
    "Update the PR with current main and rerun checks.",
  );
  const source = gh(
    "api",
    api +
      "/actions/workflows/code-check.yml/runs?event=pull_request&head_sha=" +
      sha,
  ).workflow_runs[0];
  requireFact(
    source?.status === "completed" && source.conclusion === "success",
    "Latest Code Check missing, pending or unsuccessful.",
  );
  const jobs = (run) =>
    gh(
      "api",
      api +
        "/actions/runs/" +
        run.id +
        "/attempts/" +
        run.run_attempt +
        "/jobs?per_page=100",
    ).jobs;
  requireFact(
    jobs(source).some(
      (j) => j.name === "code-check" && j.conclusion === "success",
    ),
    "Expected successful code-check job.",
  );
  const title = "Preview regression " + sha;
  // Paginate because other PRs and daily releases can run after this PR.
  let preview;
  for (let page = 1; !preview; page++) {
    const { workflow_runs: runs } = gh(
      "api",
      api +
        "/actions/workflows/preview-tests.yml/runs?per_page=50&page=" +
        page,
    );
    preview = runs.find(
      (r) =>
        r.display_title === title &&
        ["workflow_run", "workflow_dispatch"].includes(r.event),
    );
    if (runs.length < 50) break;
  }
  requireFact(
    preview?.status === "completed" && preview.conclusion === "success",
    "Latest Preview regression missing, pending or unsuccessful.",
  );
  requireFact(
    (preview.head_branch === "main" && preview.head_sha === base) ||
      (preview.event === "workflow_dispatch" &&
        preview.head_branch === "claude/ci1-pre-merge-checks" &&
        preview.head_sha ===
          gh("api", api + "/actions/variables/CI1_REVIEWED_SHA").value),
    "Preview evidence came from a stale or unexpected workflow ref.",
  );
  requireFact(
    Date.parse(preview.run_started_at) >= Date.parse(source.run_started_at),
    "Code Check was rerun after the Preview evidence.",
  );
  requireFact(
    jobs(preview).some(
      (j) =>
        j.name === "Verified Preview regression" && j.conclusion === "success",
    ),
    "Preview regression job did not pass.",
  );
  const status = gh("api", api + "/commits/" + sha + "/status").statuses.find(
    (s) => s.context === "Preview regression",
  );
  requireFact(
    status?.state === "success" && status.target_url === preview.html_url,
    "The PR commit has no matching successful Preview status.",
  );
  // A newer pending, failed or skipped live check takes precedence over an older pass.
  let live;
  const bootstrap = "claude/ci1-pre-merge-checks";
  const since = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();
  for (let page = 1; !live; page++) {
    const { workflow_runs: runs } = gh(
      "api",
      api +
        "/actions/workflows/preview-tests.yml/runs?created=" +
        encodeURIComponent(">=" + since) +
        "&per_page=100&page=" +
        page,
    );
    live = runs.find(
      (run) =>
        run.display_title === "Live Mailchimp" &&
        ((run.head_branch === "main" &&
          ["schedule", "workflow_dispatch"].includes(run.event)) ||
          (run.head_branch === bootstrap && run.event === "workflow_dispatch")),
    );
    if (runs.length < 100) break;
  }
  const pin =
    live?.head_branch === bootstrap
      ? gh("api", api + "/actions/variables/CI1_REVIEWED_SHA").value
      : null;
  requireFact(
    liveMailchimpVerdict(
      live,
      live?.conclusion === "success" ? jobs(live) : [],
      pin,
      Date.now(),
    ),
    "Latest daily live Mailchimp check is missing, stale, untrusted or unsuccessful.",
  );
  requireFact(
    gh("api", api + "/pulls/" + pr).head.sha === sha &&
      gh("api", api + "/branches/main").commit.sha === base,
    "The PR or main moved during verification.",
  );
  console.log("CI PASS", sha, source.html_url, preview.html_url, live.html_url);
}
try {
  main();
} catch (error) {
  console.error(
    "NO-GO:",
    error.status != null
      ? "GitHub or Git lookup failed. Verify authenticated access and checkout."
      : error.message,
  );
  process.exitCode = 1;
}
