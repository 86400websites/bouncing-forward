import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const required = [
  "AC-002",
  "AC-011",
  "AC-012",
  "AC-013",
  "FM-002",
  "PG-005",
  "PG-006",
  "PY-001",
  "PY-011",
  "CI-FULFILMENT",
];
const grep = "@(" + required.join("|") + ")(?:\\s|$)";
const flags = ["--project=desktop", "--project=ci-fulfilment", "--grep", grep];
if (process.argv.includes("--list")) flags.push("--list");
if (!process.argv.includes("--list")) {
  const requiredSettings = [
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
  const missing = requiredSettings.filter((name) => !process.env[name]);
  if (missing.length) {
    console.error("Missing TEST settings:", missing.join(", "));
    process.exit(1);
  }
}
process.env.CI_PREVIEW_REGRESSION = "1";
const child = spawnSync(
  process.execPath,
  ["node_modules/@playwright/test/cli.js", "test", ...flags],
  {
    // The JSON report may contain fixture data. Only safe feature IDs reach hosted logs.
    stdio: process.argv.includes("--list") ? "inherit" : "ignore",
  },
);
if (process.argv.includes("--list")) process.exit(child.status ?? 1);
const report = JSON.parse(readFileSync("qa-evidence/last-run.json", "utf8"));
const setupProjects = new Set([
  "preflight",
  "auth-free",
  "auth-premium",
  "cleanup",
]);
const phases = new Map();
const results = new Map(required.map((id) => [id, []]));
function visit(suite) {
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      if (!setupProjects.has(t.projectName)) continue;
      const passed =
        t.expectedStatus === "passed" &&
        t.status === "expected" &&
        t.results.length === 1 &&
        t.results[0].status === "passed";
      phases.set(t.projectName, passed && phases.get(t.projectName) !== false);
      if (!passed) {
        const message = t.results.map((r) => r.error?.message ?? "").join(" ");
        for (const code of [
          "CI_STRIPE_DESTINATION",
          "CI_GATE_BRANCH",
          "CI_STRIPE_TEST_WIRING",
          "CI_MAILCHIMP_WIRING",
          "E2E_STRIPE_SECRET_KEY",
          "VERCEL_AUTOMATION_BYPASS_SECRET",
          "NEXT_PUBLIC_SUPABASE_URL",
          "SUPABASE_SECRET_KEY",
        ]) {
          if (message.includes(code)) console.log("Check:", code);
        }
      }
    }
    for (const id of spec.tags ?? []) {
      if (!results.has(id.replace(/^@/, ""))) continue;
      for (const t of spec.tests.filter(
        (t) =>
          t.projectName ===
          (id.replace(/^@/, "") === "CI-FULFILMENT"
            ? "ci-fulfilment"
            : "desktop"),
      )) {
        results
          .get(id.replace(/^@/, ""))
          .push(
            t.expectedStatus === "passed" &&
              t.status === "expected" &&
              t.results.length === 1 &&
              t.results[0].status === "passed",
          );
      }
    }
  }
  for (const child of suite.suites ?? []) visit(child);
}
visit(report);
let ok = child.status === 0;
for (const phase of setupProjects) {
  const passed = phases.get(phase) === true;
  console.log(phase, passed ? "PASS" : "FAIL / missing / skipped");
  ok &&= passed;
}
for (const [id, matches] of results) {
  const passed = matches.length === 1 && matches[0];
  console.log(id, passed ? "PASS" : "FAIL / missing / skipped");
  ok &&= passed;
}
if (!ok) process.exitCode = 1;
