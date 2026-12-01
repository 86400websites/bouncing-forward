import { isSourceKey, isTestAddress, type SourceKey } from "./attribution";
import type { Env } from "./config";
import { personCode } from "./report-crypto";
import { readCollectionState } from "./report-settings";
import { addSignup } from "./report-store";

/**
 * W2 webinar report — the sign-up hook. POST /api/conversation (handler.ts)
 * awaits it at its two accepted outcomes only (emailable and not
 * emailable), just before answering 200 with the very same response; no
 * refusal and no failed sign-up ever calls it.
 *
 * It records one accepted seat sign-up: the person's pseudonymous code
 * (report-crypto.ts: a keyed hash of the campaign and the normalised
 * address; the address itself is never sent or stored) and the source key
 * the form sent ("other" when it sent none). The store keeps the source of
 * the person's FIRST accepted sign-up: a repeat, or a concurrent one, never
 * changes it.
 *
 * - Skipped, with no request at all, when collection is not "on"
 *   (BF_REPORT_COLLECT off; a missing or weak setting is logged by name) or
 *   the address follows BF's test convention (+bf-e2e-).
 * - Bounded: the store call gets REPORT_WRITE_BUDGET_MS, and the hook
 *   resolves by then (plus a small margin) even if fetch never answers.
 * - Never throws, and nothing it does can reach the sign-up's answer. Logs
 *   name a step and a reason only — never the address, the person code,
 *   the secret or a store body.
 *
 * Server-side only (the HMAC secret and the store key): never import this
 * module from a client component.
 */

export const REPORT_WRITE_BUDGET_MS = 1500;

/** The hook's own backstop, beyond the store call's deadline. */
const BUDGET_MARGIN_MS = 250;

export type AcceptedSignup = {
  env: Env;
  fetch: typeof fetch;
  campaignId: string;
  email: string;
  source: SourceKey;
};

/** The write's outcome, or "late" once the budget and its margin pass. */
async function withinBudget(
  write: Promise<"stored" | "failed">,
): Promise<"stored" | "failed" | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(
      () => resolve("late"),
      REPORT_WRITE_BUDGET_MS + BUDGET_MARGIN_MS,
    );
  });
  try {
    return await Promise.race([write.catch((): "failed" => "failed"), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Records one accepted seat sign-up for the report. Never throws; resolves
 * within REPORT_WRITE_BUDGET_MS (plus a small margin) even if fetch hangs.
 */
export async function recordAcceptedSignup(
  input: AcceptedSignup,
): Promise<void> {
  try {
    const state = readCollectionState(input.env);
    if (state.kind === "misconfigured") {
      console.error(
        "[report] sign-up not recorded, not configured:",
        state.problems.join("; "),
      );
      return;
    }
    if (state.kind !== "on" || isTestAddress(input.email)) return;
    const source: SourceKey = isSourceKey(input.source)
      ? input.source
      : "other";
    const code = personCode(state.secret, input.campaignId, input.email);
    const outcome = await withinBudget(
      addSignup(
        {
          store: state.store,
          fetch: input.fetch,
          timeoutMs: REPORT_WRITE_BUDGET_MS,
        },
        input.campaignId,
        code,
        source,
      ),
    );
    // "failed" is logged by the store itself.
    if (outcome === "late") {
      console.error("[report] add sign-up failed: budget exceeded");
    }
  } catch {
    console.error("[report] sign-up hook failed: unexpected error");
  }
}
