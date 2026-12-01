import {
  SOURCE_KEYS,
  TRACKED_LINKS,
  trackedLinkUrl,
  type SourceKey,
  type TrackedLink,
} from "./attribution";
import type { CampaignConfig } from "./config";
import { fill } from "./copy";
import { REPORT_COPY } from "./report-copy";
import type { ReportCounts } from "./report-store";
import { formatLocalDate, formatLocalTime } from "./timing";

/**
 * W2 webinar report — what the private report shows, worked out from the
 * counts the store returned (never from guesses):
 *
 * - buildReportTable: the eight platform rows in display order (the
 *   SOURCE_KEYS order), each with its visits, its registrations and its
 *   conversion, plus a total whose conversion comes from the totals (never
 *   an average of the rows). The headline values (Visits, Registered,
 *   Conversion) are the total's.
 * - formatConversion: round(100 × registrations ÷ visits) + "%"; an em dash
 *   when there are no visits; it may exceed 100%, because a registration
 *   can arrive without a counted visit (a browser that blocks counting).
 * - The notices: each page shows a notice only for one of its own fixed
 *   `m` codes, with a fixed text. Anything else in the address shows
 *   nothing, so no input is ever reflected.
 * - The seven tracked links, the session lines, the "data from" line and
 *   the start-again summary, all from REPORT_COPY.
 *
 * Pure and browser-safe: no settings, no clock, no network, no Node APIs;
 * the store's types are imported as types only.
 */

/** Shown instead of a conversion when there are no visits. */
export const NO_CONVERSION = "—";

/**
 * round(100 × registrations ÷ visits) + "%", or an em dash when there are no
 * visits (and for anything that is not a usable count).
 */
export function formatConversion(
  registrations: number,
  visits: number,
): string {
  if (
    typeof visits !== "number" ||
    typeof registrations !== "number" ||
    !Number.isFinite(visits) ||
    !Number.isFinite(registrations) ||
    visits <= 0 ||
    registrations < 0
  ) {
    return NO_CONVERSION;
  }
  return `${Math.round((100 * registrations) / visits)}%`;
}

const COUNT_FORMAT = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 0,
});

/** A count as the report shows it: "1,204". */
export function formatCount(value: number): string {
  return COUNT_FORMAT.format(value);
}

// ── The table ─────────────────────────────────────────────────────────────

export type ReportRow = {
  readonly key: SourceKey;
  readonly label: string;
  readonly visits: number;
  readonly registrations: number;
  readonly conversion: string;
};

export type ReportTotal = {
  readonly visits: number;
  readonly registrations: number;
  readonly conversion: string;
};

export type ReportTable = {
  /** All eight sources, in display order, zero rows included. */
  readonly rows: readonly ReportRow[];
  /** The sums of the rows; its conversion comes from these sums. */
  readonly total: ReportTotal;
};

export function buildReportTable(counts: ReportCounts): ReportTable {
  let visits = 0;
  let registrations = 0;
  const rows = SOURCE_KEYS.map((key): ReportRow => {
    const rowVisits = counts.visits[key];
    const rowRegistrations = counts.registrations[key];
    visits += rowVisits;
    registrations += rowRegistrations;
    return {
      key,
      label: REPORT_COPY.rows[key],
      visits: rowVisits,
      registrations: rowRegistrations,
      conversion: formatConversion(rowRegistrations, rowVisits),
    };
  });
  return {
    rows,
    total: {
      visits,
      registrations,
      conversion: formatConversion(registrations, visits),
    },
  };
}

// ── Tracked links ─────────────────────────────────────────────────────────

export type TrackedLinkView = {
  readonly key: TrackedLink["key"];
  /** The platform's row label. */
  readonly label: string;
  /** `${origin}/conversation?utm_source=…&utm_medium=…` */
  readonly url: string;
};

/** The seven copy-ready links, in the table's order, for the site address. */
export function trackedLinkViews(siteUrl: string): TrackedLinkView[] {
  return TRACKED_LINKS.map((link) => ({
    key: link.key,
    label: REPORT_COPY.rows[link.key],
    url: trackedLinkUrl(siteUrl, link),
  }));
}

// ── Lines ─────────────────────────────────────────────────────────────────

/**
 * One "{date} · {time} {zone}" line per session while the campaign's
 * settings are ready; none otherwise (the report still opens).
 */
export function sessionLines(config: CampaignConfig): string[] {
  if (config.kind !== "ready") return [];
  const { definition, sessions } = config.campaign;
  return sessions.map((session) =>
    fill(REPORT_COPY.page.sessionLine, {
      date: formatLocalDate(session.startsAt, definition.timeZone),
      time: formatLocalTime(session.startsAt, definition.timeZone),
      zone: definition.timeZoneLabel,
    }),
  );
}

/** "Data from <host>": the database the numbers came from. */
export function dataFromLine(host: string): string {
  return fill(REPORT_COPY.actions.dataFrom, { host });
}

function visitsPhrase(count: number): string {
  return count === 1
    ? REPORT_COPY.counts.visitOne
    : fill(REPORT_COPY.counts.visitMany, { count: formatCount(count) });
}

function registrationsPhrase(count: number): string {
  return count === 1
    ? REPORT_COPY.counts.registrationOne
    : fill(REPORT_COPY.counts.registrationMany, { count: formatCount(count) });
}

/** What starting again deletes: the totals the operator is looking at. */
export function startAgainSummary(title: string, total: ReportTotal): string {
  return fill(REPORT_COPY.startAgain.body, {
    visits: visitsPhrase(total.visits),
    registrations: registrationsPhrase(total.registrations),
    title,
  });
}

// ── Notices ───────────────────────────────────────────────────────────────

/** The `m` codes /report shows (set by the sign-in, sign-out and reset handlers). */
export const REPORT_NOTICE_CODES = [
  "wrong",
  "limited",
  "unavailable",
  "signed-out",
  "expired",
  "reset-done",
] as const;
export type ReportNoticeCode = (typeof REPORT_NOTICE_CODES)[number];

/** The `m` codes /report/start-again shows (set by the reset handler). */
export const START_AGAIN_NOTICE_CODES = [
  "stale",
  "wrong",
  "confirm",
  "failed",
] as const;
export type StartAgainNoticeCode = (typeof START_AGAIN_NOTICE_CODES)[number];

export type NoticeTone = "error" | "success" | "info";

export type Notice = {
  readonly code: ReportNoticeCode | StartAgainNoticeCode;
  readonly tone: NoticeTone;
  readonly text: string;
};

/**
 * The notice /report shows for its `m` value, or null. Signed out: the
 * sign-in answers (wrong, limited, unavailable, signed-out, expired).
 * Signed in: the reset answers that land here (reset-done, limited,
 * unavailable). A switch on fixed strings, so no input reaches a lookup.
 */
export function reportNotice(code: unknown, signedIn: boolean): Notice | null {
  switch (code) {
    case "wrong":
      return signedIn
        ? null
        : { code, tone: "error", text: REPORT_COPY.notices.wrong };
    case "limited":
      return { code, tone: "error", text: REPORT_COPY.notices.limited };
    case "unavailable":
      return { code, tone: "error", text: REPORT_COPY.notices.unavailable };
    case "signed-out":
      return signedIn
        ? null
        : { code, tone: "info", text: REPORT_COPY.notices.signedOut };
    case "expired":
      return signedIn
        ? null
        : { code, tone: "info", text: REPORT_COPY.notices.expired };
    case "reset-done":
      return signedIn
        ? { code, tone: "success", text: REPORT_COPY.notices.resetDone }
        : null;
    default:
      return null;
  }
}

/** The notice /report/start-again shows for its `m` value, or null. */
export function startAgainNotice(code: unknown): Notice | null {
  switch (code) {
    case "stale":
      return { code, tone: "error", text: REPORT_COPY.startAgainNotices.stale };
    case "wrong":
      return { code, tone: "error", text: REPORT_COPY.startAgainNotices.wrong };
    case "confirm":
      return {
        code,
        tone: "error",
        text: REPORT_COPY.startAgainNotices.confirm,
      };
    case "failed":
      return {
        code,
        tone: "error",
        text: REPORT_COPY.startAgainNotices.failed,
      };
    default:
      return null;
  }
}
