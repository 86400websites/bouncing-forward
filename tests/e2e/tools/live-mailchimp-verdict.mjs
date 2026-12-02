export function liveMailchimpVerdict(run, jobs, reviewedSha, now) {
  if (
    !run ||
    run.display_title !== "Live Mailchimp" ||
    run.status !== "completed" ||
    run.conclusion !== "success"
  )
    return false;
  const age = now - Date.parse(run.created_at);
  if (!(age >= 0 && age <= 36 * 60 * 60 * 1000)) return false;
  const main =
    run.head_branch === "main" &&
    ["schedule", "workflow_dispatch"].includes(run.event);
  const bootstrap =
    run.head_branch === "claude/ci1-pre-merge-checks" &&
    run.event === "workflow_dispatch" &&
    /^[0-9a-f]{40}$/.test(reviewedSha ?? "") &&
    run.head_sha === reviewedSha;
  return (
    (main || bootstrap) &&
    jobs.some(
      (job) =>
        job.name === "Verified live Mailchimp" && job.conclusion === "success",
    )
  );
}
