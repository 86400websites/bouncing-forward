import type { ResolvedCampaign, ResolvedSession } from "./config";

/**
 * Time rules for the W1 campaign. Calendar-day rules ("three days before at
 * 10:00") use the event's own time zone; hour offsets ("24 hours before")
 * use elapsed time from the start instant. Everything takes the current
 * time as an argument (the injectable clock), so every boundary is testable.
 */

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

export type LocalDate = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
};

export type LocalDateTime = LocalDate & {
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
};

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Wall-clock fields of an instant in a time zone. */
export function zonedParts(instant: Date, timeZone: string): LocalDateTime {
  const parts = partsFormatter(timeZone).formatToParts(instant);
  const field = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value);
  const hour = field("hour");
  return {
    year: field("year"),
    month: field("month"),
    day: field("day"),
    hour: hour === 24 ? 0 : hour,
    minute: field("minute"),
    second: field("second"),
  };
}

/** Zone offset at an instant, in milliseconds (local wall time minus UTC). */
function offsetAt(epochMs: number, timeZone: string): number {
  const whole = Math.floor(epochMs / 1000) * 1000;
  const p = zonedParts(new Date(whole), timeZone);
  return (
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - whole
  );
}

/**
 * The instant at which a zone's clocks show the given wall time. Two passes
 * settle daylight-saving changes; a skipped wall time resolves forward.
 */
export function zonedTimeToInstant(
  local: LocalDateTime,
  timeZone: string,
): Date {
  const wall = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  const first = wall - offsetAt(wall, timeZone);
  const second = wall - offsetAt(first, timeZone);
  return new Date(second);
}

export function localDateOf(instant: Date, timeZone: string): LocalDate {
  const { year, month, day } = zonedParts(instant, timeZone);
  return { year, month, day };
}

/** Calendar arithmetic on a date (no time zone involved). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function atLocalTime(
  date: LocalDate,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  return zonedTimeToInstant({ ...date, hour, minute, second: 0 }, timeZone);
}

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "Wednesday 27 January 2027" in the event's zone. */
export function formatLocalDate(instant: Date, timeZone: string): string {
  const { year, month, day } = zonedParts(instant, timeZone);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]} ${year}`;
}

/** "19:00" in the event's zone. */
export function formatLocalTime(instant: Date, timeZone: string): string {
  const { hour, minute } = zonedParts(instant, timeZone);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

// ── Campaign states ──────────────────────────────────────────────────────

/** A seat for this session can be taken until the exact start. */
export function isSessionOpen(session: ResolvedSession, now: Date): boolean {
  return now.getTime() < session.startsAt.getTime();
}

/**
 * The webinar a seat form showed, as the form sends it back (`webinar`):
 * the campaign id and the session's exact start, both public already (the
 * calendar file carries them). The sign-up refuses a form whose value is no
 * longer the current session's, so a page left open while the webinar
 * changed (a new date, a moved start) never saves a seat for a webinar it
 * did not show. Never a tag: only the server chooses tags.
 */
export function sessionBinding(
  campaign: ResolvedCampaign,
  session: ResolvedSession,
): string {
  return `${campaign.definition.id}@${session.startsAt.toISOString()}`;
}

/** The landing page closes at the last session’s start. */
export function isRegistrationOpen(
  campaign: ResolvedCampaign,
  now: Date,
): boolean {
  return now.getTime() < campaign.closesAt.getTime();
}

export type ReplayState = "pending" | "ready";

export function replayState(campaign: ResolvedCampaign): ReplayState {
  return campaign.replayUrl ? "ready" : "pending";
}

export type OfferState = "none" | "open" | "ended";

/** Open until the exact deadline; "ended" from that instant on. */
export function offerState(campaign: ResolvedCampaign, now: Date): OfferState {
  if (!campaign.offer) return "none";
  return now.getTime() < campaign.offer.endsAt.getTime() ? "open" : "ended";
}

// ── The seven-message plan ───────────────────────────────────────────────

export type EmailId = "01" | "02" | "03" | "04" | "05" | "06" | "07";

/**
 * - "session-seat": has this session's seat tag
 * - "registered": has any seat tag
 * - "registered-non-buyers": any seat tag, no buyer tag, no no-offer tag
 */
export type EmailAudience =
  "session-seat" | "registered" | "registered-non-buyers";

export type PlannedEmail = {
  readonly id: EmailId;
  /** "flow": a tag-triggered journey; "campaign": an operator-scheduled send. */
  readonly kind: "flow" | "campaign";
  readonly audience: EmailAudience;
  /** Set for per-session messages (01, and 02–04 when there are several). */
  readonly sessionId: string | null;
  /** Journey trigger tag (flows only). */
  readonly triggerTag: string | null;
  /** Scheduled instant (campaigns only). */
  readonly sendAt: Date | null;
  /** The rule in words, for the worksheet and the checks. */
  readonly rule: string;
  /** Email 05 waits until the replay is ready. */
  readonly holdUntilReplay: boolean;
};

/** Each message's short name (worksheet, draft titles, reports). */
export const EMAIL_NAMES: Readonly<Record<EmailId, string>> = {
  "01": "You’re in",
  "02": "See you tomorrow",
  "03": "Starting in one hour",
  "04": "We’re live",
  "05": "Replay and offer",
  "06": "Your questions answered",
  "07": "Last day",
};

const HOUR = 3_600_000;

/**
 * The seven messages: 01 is a journey (immediately, per session); 02–07 are
 * scheduled campaigns. 02–04 count back from each session's start in
 * elapsed hours; 05–07 use calendar days in the event's zone. 06 and 07
 * exist only while an offer is set. 07 goes at the last 09:00 before the
 * deadline: on the offer's last day, or on the day before when the offer
 * ends at 09:00 or earlier (so a deadline in the early hours of the 26th
 * plans it for the 25th).
 */
export function emailPlan(campaign: ResolvedCampaign): PlannedEmail[] {
  const { definition, sessions } = campaign;
  const zone = definition.timeZone;
  const label = definition.timeZoneLabel;
  const lastDate = localDateOf(sessions[sessions.length - 1].startsAt, zone);
  const several = sessions.length > 1;
  const plan: PlannedEmail[] = [];

  for (const s of sessions) {
    plan.push({
      id: "01",
      kind: "flow",
      audience: "session-seat",
      sessionId: s.id,
      triggerTag: s.seatTag,
      sendAt: null,
      rule: `Immediately when ${s.seatTag} is first added`,
      holdUntilReplay: false,
    });
  }
  for (const s of sessions) {
    const audience: EmailAudience = several ? "session-seat" : "registered";
    const sessionId = several ? s.id : null;
    const before = (id: EmailId, ms: number, rule: string): PlannedEmail => ({
      id,
      kind: "campaign",
      audience,
      sessionId,
      triggerTag: null,
      sendAt: new Date(s.startsAt.getTime() - ms),
      rule,
      holdUntilReplay: false,
    });
    plan.push(before("02", 24 * HOUR, "24 hours before the session starts"));
    plan.push(before("03", HOUR, "One hour before the session starts"));
    plan.push(before("04", 0, "At the session start"));
  }
  plan.push({
    id: "05",
    kind: "campaign",
    audience: "registered",
    sessionId: null,
    triggerTag: null,
    sendAt: atLocalTime(addDays(lastDate, 1), 9, 0, zone),
    rule: `Start date plus one calendar day, 09:00 ${label}; held until the replay is ready`,
    holdUntilReplay: true,
  });
  if (campaign.offer) {
    const deadline = campaign.offer.endsAt;
    const lastDay = localDateOf(deadline, zone);
    const nine = atLocalTime(lastDay, 9, 0, zone);
    plan.push({
      id: "06",
      kind: "campaign",
      audience: "registered-non-buyers",
      sessionId: null,
      triggerTag: null,
      sendAt: atLocalTime(addDays(lastDate, 4), 9, 0, zone),
      rule: `Start date plus four calendar days, 09:00 ${label}`,
      holdUntilReplay: false,
    });
    plan.push({
      id: "07",
      kind: "campaign",
      audience: "registered-non-buyers",
      sessionId: null,
      triggerTag: null,
      sendAt:
        nine.getTime() < deadline.getTime()
          ? nine
          : atLocalTime(addDays(lastDay, -1), 9, 0, zone),
      rule: `Last 09:00 ${label} before the offer expires`,
      holdUntilReplay: false,
    });
  }
  return plan;
}

/**
 * Problems with a plan at `now`: sends in the past, off the quarter hour,
 * out of order, or after the offer has expired. Empty when consistent.
 */
export function planProblems(
  campaign: ResolvedCampaign,
  plan: readonly PlannedEmail[],
  now: Date,
): string[] {
  const problems: string[] = [];
  const lastEnd = campaign.sessions[campaign.sessions.length - 1].endsAt;
  const at = (id: EmailId) =>
    plan.find((e) => e.id === id)?.sendAt?.getTime() ?? null;

  for (const email of plan) {
    if (!email.sendAt) continue;
    const t = email.sendAt.getTime();
    const where = email.sessionId
      ? `${email.id} (${email.sessionId})`
      : email.id;
    if (t <= now.getTime()) problems.push(`${where}: send time has passed`);
    if (t % (15 * 60_000) !== 0) {
      problems.push(`${where}: send time is not on a quarter hour`);
    }
  }
  const t05 = at("05");
  if (t05 !== null && t05 <= lastEnd.getTime()) {
    problems.push("05: replay email would go out before the last session ends");
  }
  if (campaign.offer) {
    const deadline = campaign.offer.endsAt.getTime();
    const t06 = at("06");
    const t07 = at("07");
    if (t06 !== null && t06 >= deadline) {
      problems.push("06: offer questions would go out after the offer ends");
    }
    if (t07 !== null && t07 >= deadline) {
      problems.push("07: last-day email would go out after the offer ends");
    }
    if (t06 !== null && t07 !== null && t07 <= t06) {
      problems.push("07: last-day email would not follow email 06");
    }
    if (t05 !== null && t06 !== null && t06 <= t05) {
      problems.push("06: offer questions would not follow email 05");
    }
  }
  return problems;
}
