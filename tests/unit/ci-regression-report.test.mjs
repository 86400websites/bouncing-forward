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
      "FM-002",
      "PG-005",
      "PG-006",
      "PY-011",
    ].map((id) => passingSpec("desktop", id)),
    passingSpec("ci-fulfilment", "CI-FULFILMENT"),
  ];
  const delivery = passingSpec("ci-fulfilment", "CI-DELIVERY");
  const env = {
    ...process.env,
    ...Object.fromEntries(settings.map((name) => [name, "fixture"])),
  };
  function verify(extra) {
    writeFileSync(
      join(cwd, "qa-evidence", "last-run.json"),
      JSON.stringify({ suites: [{ specs: [...base, ...extra] }] }),
    );
    return spawnSync(process.execPath, [verifier], {
      cwd,
      env,
      encoding: "utf8",
    }).status;
  }
  assert.equal(
    verify([delivery]),
    0,
    "both native unprefixed payment tags pass",
  );
  assert.equal(verify([]), 1, "missing delivery");
  assert.equal(verify([delivery, delivery]), 1, "duplicate delivery");
  assert.equal(
    verify([passingSpec("desktop", "CI-DELIVERY")]),
    1,
    "wrong project",
  );
  for (const status of ["skipped", "failed"]) {
    const invalid = passingSpec("ci-fulfilment", "CI-DELIVERY");
    invalid.tests[0].results[0].status = status;
    assert.equal(verify([invalid]), 1, status + " delivery");
  }
});
