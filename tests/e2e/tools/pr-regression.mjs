import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const liveMailchimp = process.env.LIVE_MAILCHIMP === "true";
const required = liveMailchimp
  ? ["FM-002", "CI-DELIVERY"]
  : [
      "AC-002",
      "AC-011",
      "AC-012",
      "AC-013",
      "FM-001",
      "CI-JOURNAL",
      "PG-005",
      "PG-006",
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
    ...(liveMailchimp
      ? ["E2E_MAILCHIMP_API_KEY", "E2E_MAILCHIMP_AUDIENCE_ID"]
      : []),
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
      // Log only predefined labels and source locations from the trusted runner.
      // Error messages, values, screenshots and the JSON report stay on the runner.
      for (const attempt of t.results ?? []) {
        if (!attempt.error) continue;
        const message = attempt.error.message ?? "";
        const deliveryCode =
          /\bCI_STRIPE_(?:TRIGGER_(?:FAILED|CHECKOUT_SESSION|PAYMENT_METHOD|PAYMENT_PAGE(?:_CONFIRM)?)(?:_[1-5]\d\d)?|DELIVERY_TIMEOUT)\b/.exec(
            message,
          );
        if (deliveryCode) console.log("Check:", deliveryCode[0]);
        const checkoutCode =
          /\bCI_CHECKOUT_(?:HTTP_[1-5]\d\d|REQUEST_MISSING|NOT_JSON|ALREADY_OWNED|INTERNAL_URL|OTHER_HOST|UNEXPECTED_STRIPE_PATH|NAVIGATION)\b/.exec(
            message,
          );
        if (checkoutCode) console.log("Check:", checkoutCode[0]);
        const newsletterCode = /\bCI_NEWSLETTER_HTTP_[1-5]\d\d\b/.exec(message);
        if (newsletterCode) console.log("Check:", newsletterCode[0]);
        for (const [pattern, label] of [
          [/did not receive the Mailchimp tag/, "CI_MAILCHIMP_TAG_PENDING"],
          [/Mailchimp refused the key/, "CI_MAILCHIMP_AUTH"],
          [/WebSocket.*not supported|native WebSocket/i, "CI_NODE_WEBSOCKET"],
          [/Invalid API key|invalid API key/i, "CI_SUPABASE_API_KEY"],
          [/Could not list TEST users/, "CI_SUPABASE_LIST_USERS"],
          [
            /Could not create the throwaway TEST user/,
            "CI_SUPABASE_CREATE_USER",
          ],
          [/Could not read entitlements/, "CI_SUPABASE_ENTITLEMENTS"],
          [
            /security code|stripe-signature/i,
            "CI_STRIPE_CHECKOUT_OR_SIGNATURE",
          ],
        ]) {
          if (pattern.test(message)) console.log("Check:", label);
        }
        for (const file of [
          "test-supabase.ts",
          "stripe.ts",
          "auth.ts",
          "candidate-fulfilment.setup.ts",
          "cleanup.teardown.ts",
          "purchase.spec.ts",
          "checkout.spec.ts",
          "newsletter.spec.ts",
          "mailchimp.ts",
          "shared.ts",
        ]) {
          const anchor = "/" + file + ":";
          const stack = (attempt.error.stack ?? "").replaceAll("\\", "/");
          const index = stack.indexOf(anchor);
          if (index < 0) continue;
          const line = /^\d{1,5}:/.exec(stack.slice(index + anchor.length));
          if (line)
            console.log("CI source:", file + ":" + parseInt(line[0], 10));
        }
      }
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
    for (const tag of spec.tags ?? []) {
      const id = tag.replace(/^@/, "");
      const matches = results.get(id);
      if (!matches) continue;
      const project = ["CI-FULFILMENT", "CI-DELIVERY"].includes(id)
        ? "ci-fulfilment"
        : "desktop";
      for (const t of spec.tests) {
        if (t.projectName !== project) continue;
        matches.push(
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
