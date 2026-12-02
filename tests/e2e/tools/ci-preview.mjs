import { appendFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const {
  GH_TOKEN,
  GITHUB_REPOSITORY,
  EXPECTED_SHA,
  VERCEL_TOKEN,
  VERCEL_PROJECT_ID,
  VERCEL_TEAM_ID,
} = process.env;
const github = "https://api.github.com/repos/" + GITHUB_REPOSITORY;

async function json(url, headers, options = {}) {
  const res = await fetch(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    ...options,
  });
  if (!res.ok)
    throw new Error(
      "Provider returned HTTP " + res.status + " while checking the candidate.",
    );
  return res.json();
}

async function main() {
  for (const key of ["GH_TOKEN", "VERCEL_TOKEN", "VERCEL_PROJECT_ID"]) {
    if (!process.env[key])
      throw new Error("Missing " + key + " for Preview verification.");
  }
  const gh = { Authorization: "Bearer " + GH_TOKEN };
  const vercel = {
    Authorization: "Bearer " + VERCEL_TOKEN,
    "Content-Type": "application/json",
  };
  const scope = VERCEL_TEAM_ID
    ? "?teamId=" + encodeURIComponent(VERCEL_TEAM_ID)
    : "";
  const api = "https://api.vercel.com";
  if (process.env.LIVE_MAILCHIMP === "true") {
    const branch = "claude/t1-gate-suite";
    const ref = await json(
      github + "/branches/" + encodeURIComponent(branch),
      gh,
    );
    const alias =
      "bouncing-forward-git-claude-t1-gate-suite-86400-s-projects.vercel.app";
    const deployment = await json(
      api + "/v13/deployments/" + alias + scope,
      vercel,
    );
    const sha = ref.commit?.sha;
    if (
      // This receiver is already in main. Review an intentional replacement before granting it fixture credentials.
      sha !== "48b959aaf1271eec2587732dabb03a820cacd404" ||
      deployment.projectId !== VERCEL_PROJECT_ID ||
      deployment.target != null ||
      deployment.readyState !== "READY" ||
      (deployment.gitSource?.sha ?? deployment.meta?.githubCommitSha) !== sha ||
      (deployment.gitSource?.ref ?? deployment.meta?.githubCommitRef) !==
        branch ||
      !/^bouncing-forward-[a-z0-9]+-86400-s-projects\.vercel\.app$/.test(
        deployment.url ?? "",
      )
    )
      throw new Error(
        "Live Mailchimp requires the verified gate branch Preview.",
      );
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      "url=https://" + deployment.url + "\nsha=" + sha + "\n",
    );
    return;
  }
  if (!/^[a-f0-9]{40}$/.test(EXPECTED_SHA ?? ""))
    throw new Error("Expected a full PR head SHA.");
  const pulls = await json(github + "/commits/" + EXPECTED_SHA + "/pulls", gh);
  if (
    !pulls.some(
      (pr) =>
        pr.state === "open" &&
        pr.base.ref === "main" &&
        pr.base.repo.full_name === GITHUB_REPOSITORY &&
        pr.head.repo?.full_name === GITHUB_REPOSITORY &&
        pr.head.sha === EXPECTED_SHA &&
        ["OWNER", "MEMBER", "COLLABORATOR"].includes(pr.author_association) &&
        pr.user.type === "User",
    )
  )
    throw new Error(
      "An open, trusted same-repository PR into main must have this exact head.",
    );
  // Use only editorial data from the candidate. Test code and dependencies stay on the trusted ref.
  const catalogPath = "tests/e2e/features/pages/blog-inventory.json";
  const blob = await json(
    github + "/contents/" + catalogPath + "?ref=" + EXPECTED_SHA,
    gh,
  );
  if (blob.type !== "file" || blob.encoding !== "base64" || blob.size > 250000)
    throw new Error("Candidate editorial inventory must be a small JSON file.");
  const posts = JSON.parse(
    Buffer.from(blob.content, "base64").toString("utf8"),
  );
  if (
    !Array.isArray(posts) ||
    !posts.length ||
    posts.length > 1000 ||
    !posts.every(
      (p) =>
        p &&
        typeof p.slug === "string" &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug) &&
        typeof p.title === "string" &&
        p.title.length > 0 &&
        p.title.length <= 500 &&
        (p.publishOn === undefined || /^\d{4}-\d{2}-\d{2}$/.test(p.publishOn)),
    ) ||
    new Set(posts.map((p) => p.slug)).size !== posts.length
  )
    throw new Error("Invalid or duplicate blog inventory entry.");
  writeFileSync(
    catalogPath,
    JSON.stringify(
      posts.map(({ slug, title, publishOn }) => ({ slug, title, publishOn })),
    ),
  );
  for (let attempt = 0; attempt < 40; attempt++) {
    const deployments = await json(
      github + "/deployments?environment=Preview&sha=" + EXPECTED_SHA,
      gh,
    );
    const latest = deployments.find(
      (d) => d.creator?.login === "vercel[bot]" && d.sha === EXPECTED_SHA,
    );
    if (latest) {
      const statuses = await json(
        github + "/deployments/" + latest.id + "/statuses",
        gh,
      );
      const status = statuses.find((s) => s.creator?.login === "vercel[bot]");
      if (["error", "failure"].includes(status?.state))
        throw new Error("Vercel Preview deployment failed.");
      if (status?.state === "success") {
        const origin = new URL(status.environment_url);
        if (
          origin.origin !== status.environment_url.replace(/\/$/, "") ||
          origin.protocol !== "https:" ||
          !/^bouncing-forward-[a-z0-9]+-86400-s-projects\.vercel\.app$/.test(
            origin.hostname,
          )
        )
          throw new Error(
            "Expected this project's immutable Vercel deployment URL.",
          );
        const deployment = await json(
          api + "/v13/deployments/" + origin.hostname + scope,
          vercel,
        );
        if (
          deployment.projectId !== VERCEL_PROJECT_ID ||
          deployment.target != null ||
          deployment.readyState !== "READY" ||
          deployment.url !== origin.hostname ||
          (deployment.gitSource?.sha ?? deployment.meta?.githubCommitSha) !==
            EXPECTED_SHA
        )
          throw new Error(
            "Vercel project, Preview environment, readiness or commit mismatch.",
          );
        appendFileSync(
          process.env.GITHUB_OUTPUT,
          `url=${origin.origin}\nsha=${EXPECTED_SHA}\n`,
        );
        return;
      }
    }
    await delay(10000);
  }
  throw new Error("Timed out waiting for the exact PR Preview.");
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
