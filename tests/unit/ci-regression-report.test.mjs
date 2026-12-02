import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const verifier = fileURLToPath(
  new URL("../e2e/tools/pr-regression.mjs", import.meta.url),
);
const settings = [
  "E2E_FREE_USER_EMAIL",
  "E2E_FREE_USER_PASSWORD",
  "E2E_PREMIUM_USER_EMAIL",
  "E2E_PREMIUM_USER_PASSWORD",
  "E2E_SUPABASE_URL",
  "E2E_SUPABASE_SECRET_KEY",
  "E2E_STRIPE_SECRET_KEY",
  "E2E_STRIPE_WEBHOOK_SECRET",
  "E2E_OWNER_MAILBOX",
  "E2E_MAILCHIMP_API_KEY",
  "E2E_MAILCHIMP_AUDIENCE_ID",
];

function passingSpec(projectName, tag) {
  return {
    tags: tag ? [tag] : [],
    tests: [
      {
        projectName,
        expectedStatus: "passed",
        status: "expected",
        results: [{ status: "passed" }],
      },
    ],
  };
}

test("the merge gate reads Playwright JSON tags and requires one successful payment proof in its own project", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ci1-report-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = join(cwd, "node_modules", "@playwright", "test");
  mkdirSync(cli, { recursive: true });
  // A child that exits successfully isolates the verifier from browsers and credentials.
  writeFileSync(join(cli, "cli.js"), "");
  mkdirSync(join(cwd, "qa-evidence"));
  const base = [
    ...["preflight", "auth-free", "auth-premium", "cleanup"].map((p) =>
      passingSpec(p),
    ),
    ...[
      "AC-002",
      "AC-011",
      "AC-012",
      "AC-013",
      "FM-001",
      "CI-JOURNAL",
      "PG-005",
      "PG-006",
      "PY-011",
    ].map((id) => passingSpec("desktop", id)),
  ];
  const delivery = passingSpec("ci-fulfilment", "CI-DELIVERY");
  const env = {
    ...process.env,
    ...Object.fromEntries(settings.map((name) => [name, "fixture"])),
  };
  function verify(specs, live = false) {
    writeFileSync(
      join(cwd, "qa-evidence", "last-run.json"),
      JSON.stringify({ suites: [{ specs }] }),
    );
    return spawnSync(process.execPath, [verifier], {
      cwd,
      env: { ...env, LIVE_MAILCHIMP: String(live) },
      encoding: "utf8",
    }).status;
  }
  const fulfilment = passingSpec("ci-fulfilment", "CI-FULFILMENT");
  assert.equal(
    verify([...base, fulfilment]),
    0,
    "PR suite has no shared audience writes",
  );
  assert.equal(verify(base), 1, "missing candidate fulfilment");
  const live = [...base.slice(0, 4), passingSpec("desktop", "FM-002")];
  assert.equal(verify([...live, delivery], true), 0);
  assert.equal(
    verify([...live, delivery, delivery], true),
    1,
    "duplicate delivery",
  );
  assert.equal(
    verify([...live, passingSpec("desktop", "CI-DELIVERY")], true),
    1,
    "wrong project",
  );
  assert.equal(verify(live, true), 1, "missing delivery");
  assert.equal(
    verify([...base.slice(0, 4), delivery], true),
    1,
    "missing signup",
  );
  for (const status of ["skipped", "failed"]) {
    const invalid = passingSpec("ci-fulfilment", "CI-DELIVERY");
    invalid.tests[0].results[0].status = status;
    assert.equal(verify([...live, invalid], true), 1);
  }
});
