import type { ResolvedTarget } from "../../harness/target";

/**
 * Three decisions of the webinar-report specs, kept free of Playwright and
 * of any I/O so tests/unit/webinar-report.test.mjs (§12) can prove them. The
 * first two come from the independent review round of 2 December 2026
 * (PR #58, Codex findings 1 and 2), the third from round 3 (3 December 2026,
 * finding 1).
 *
 * 1. reportPasswordRefusal: the report password (E2E_REPORT_PASSWORD) goes
 *    only to an address that cannot move — the deployment's own address, as
 *    Vercel's record names it, read by the preflight before any secret was
 *    sent. A branch alias resolves to whichever deployment it points at now
 *    and can be moved at any time, so it is refused. Every request of a run
 *    is relative to PLAYWRIGHT_BASE_URL, so the run is pinned to that one
 *    deployment.
 * 2. resetOwnershipRefusal: WB-023 sends a real "start again" only for a
 *    period whose counts match what this run stored, row by row, with no
 *    sign-up record. The reset deletes the whole period while its marker
 *    still matches, so counts that differ — another rehearsal's visits on
 *    top of this run's, or rows left by an earlier run — mean the real
 *    resets are not sent. Matching counts cannot show whose rows they are
 *    (decision 3).
 * 3. resetReservationRefusal: counts alone cannot prove whose rows they are
 *    across resets. If someone else clears the period and another rehearsal
 *    then stores the same visits, this worker's remembered counts match rows
 *    it never stored, and decision 2 would let the reset delete them. So
 *    WB-023's clearing proof sends a real reset only on a report store the
 *    operator reserved for the run, by setting E2E_REPORT_RESET_RESERVED to
 *    this webinar's id and the run's commit. The commit makes it a
 *    reservation for one run's code, not a standing switch: a value left in
 *    a shell or a file stops counting at the next push. Without it only the
 *    refusals run, and the clearing proof is reported skipped (unproven),
 *    never passed. With it, decision 2 still applies before each real reset.
 */

/** The marker of an empty period (003): it can never delete a row. */
export const EMPTY_PERIOD_MARKER = "0.0.0.0";

/**
 * The harness setting that reserves the Preview's report store for one run
 * (decision 3). Every Preview reads and writes the same TEST project, so it
 * is set only when nobody else uses this webinar's numbers there meanwhile;
 * the harness cannot check that, so it rests on the operator's word.
 */
export const RESET_RESERVED_VARIABLE = "E2E_REPORT_RESET_RESERVED";

/**
 * What the password guard reads from qa-evidence/preflight.json
 * (run-record.ts types the file). harness/preflight.setup.ts also writes
 * `vercelApi.checkedBeforeBypass: true` since 2 December 2026: Vercel's
 * record was read before anything secret was sent.
 */
export type PreflightFacts = {
  readonly mode: string;
  readonly origin: string;
  readonly expectedSha: string | null;
  readonly vercelApi?: {
    readonly url: string | null;
    readonly aliasInUse: boolean;
    readonly checkedBeforeBypass?: boolean;
  };
};

export type TargetFacts = Pick<
  ResolvedTarget,
  "mode" | "origin" | "host" | "expectedSha"
>;

/**
 * Why the report password must not be sent to this target, or null when it
 * may be. A local build is the caller's own case (no deployment to verify).
 */
export function reportPasswordRefusal(
  record: PreflightFacts,
  target: TargetFacts,
): string | null {
  if (target.mode === "local") return null;
  if (target.mode !== "preview") {
    return "the report password is never sent to Production.";
  }
  const sameCommit =
    (record.expectedSha ?? "").toLowerCase() ===
    (target.expectedSha ?? "").toLowerCase();
  if (
    record.mode !== "preview" ||
    record.origin !== target.origin ||
    !sameCommit
  ) {
    return "qa-evidence/preflight.json was written for another target (its mode, address or expected commit differ): run the preflight project with this run.";
  }
  const vercel = record.vercelApi;
  if (!vercel) {
    return "the report password is sent only after the preflight confirmed the deployment's project, environment and commit through Vercel's own API (W2 sprint, step 9). Set VERCEL_TOKEN and VERCEL_PROJECT_ID (and VERCEL_TEAM_ID for a team project) for the run.";
  }
  if (vercel.checkedBeforeBypass !== true) {
    return "the preflight record does not show that Vercel's record was read before any secret was sent (an older preflight wrote it): run the preflight project again.";
  }
  const own = (vercel.url ?? "").trim().toLowerCase();
  if (!own) {
    return "Vercel's record names no deployment address, so the run cannot be pinned to one.";
  }
  if (vercel.aliasInUse || own !== target.host.toLowerCase()) {
    return `${target.host} is an alias, which can be moved to another deployment at any time. Set PLAYWRIGHT_BASE_URL to the deployment's own address, https://${own}, and run again.`;
  }
  return null;
}

/** The counts in a period marker "<latest stamp>.<visits>.<people>.<registered>". */
export function markerCounts(
  marker: string,
): { visits: number; people: number; registered: number } | null {
  const match = /^(\d{1,19})\.(\d{1,19})\.(\d{1,19})\.(\d{1,19})$/.exec(marker);
  if (!match) return null;
  return {
    visits: Number(match[2]),
    people: Number(match[3]),
    registered: Number(match[4]),
  };
}

export type PeriodShown = {
  /** The confirmation page's hidden marker: exactly what its reset sends. */
  readonly marker: string;
  /** Visits per report row, as the signed-in report showed them. */
  readonly visits: Readonly<Record<string, number>>;
};

/**
 * Why a real reset must not be sent for the period shown, or null when its
 * counts are this run's: no sign-up record (the run's test addresses are
 * never counted) and, row by row, exactly the visits this worker saw stored
 * (`stored`, by the key each page sent). Counts cannot tell another
 * rehearsal's rows from this run's when they match; the reservation
 * (decision 3) vouches for that.
 */
export function resetOwnershipRefusal(
  shown: PeriodShown,
  stored: Readonly<Record<string, number>>,
): string | null {
  const counts = markerCounts(shown.marker);
  if (!counts) {
    return "the confirmation page's period marker is not four whole numbers";
  }
  if (counts.people > 0 || counts.registered > 0) {
    return `the period holds ${counts.people} sign-up record(s), and this run never adds one (its test addresses are never counted), so they are someone else's`;
  }
  const ours = Object.values(stored).reduce((sum, n) => sum + n, 0);
  if (counts.visits !== ours) {
    return `the period holds ${counts.visits} visit(s), and this worker saw ${ours} stored`;
  }
  const keys = new Set([...Object.keys(shown.visits), ...Object.keys(stored)]);
  for (const key of [...keys].sort()) {
    const there = shown.visits[key] ?? 0;
    const mine = stored[key] ?? 0;
    if (there !== mine) {
      return `the "${key}" row shows ${there} visit(s), and this worker stored ${mine}`;
    }
  }
  return null;
}

/**
 * Why WB-023's clearing proof must not send a real reset on this run, or
 * null when the operator reserved the report store for it: the setting,
 * trimmed like every harness setting, is exactly this webinar's id, "@" and
 * the first 7 characters of the run's expected commit
 * (PLAYWRIGHT_EXPECTED_SHA), for example "webinar-2026-12-04@0123abc"; the
 * commit's letters may be in either case. A bare switch ("1", "true",
 * "yes") never counts, and nor does another webinar's id or another commit:
 * the reservation names the numbers it gives up and the code that may clear
 * them, so one left over from an earlier webinar or an earlier push clears
 * nothing. The value is never quoted back; the refusal names the value that
 * would count.
 */
export function resetReservationRefusal(
  value: string | undefined,
  eventId: string,
  expectedSha: string | null,
): string | null {
  const reserved = (value ?? "").trim();
  if (!reserved) {
    return `${RESET_RESERVED_VARIABLE} is not set, so the report store is not reserved for this run`;
  }
  const commit = (expectedSha ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    return "this run has no expected commit (PLAYWRIGHT_EXPECTED_SHA), so the report store cannot be reserved for it";
  }
  const wanted = `${eventId}@${commit.slice(0, 7)}`;
  // The commit is always the last part, so the split is at the last "@".
  const at = reserved.lastIndexOf("@");
  if (
    at < 0 ||
    reserved.slice(0, at) !== eventId ||
    reserved.slice(at + 1).toLowerCase() !== commit.slice(0, 7)
  ) {
    return `${RESET_RESERVED_VARIABLE} does not name this webinar and this run's commit (${wanted}), so the report store is not reserved for this run`;
  }
  return null;
}
