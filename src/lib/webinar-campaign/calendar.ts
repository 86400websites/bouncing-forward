import type { ResolvedCampaign, ResolvedSession } from "./config";
import { COPY, fill } from "./copy";

/**
 * W1 calendar links and the .ics file (RFC 5545). Every address produced
 * here is the stable Bouncing Forward joining link (`/conversation/join`,
 * plus `?session=` when there are several sessions) — never the meeting
 * address, which only the join redirect reads from validated server config.
 *
 * Pure functions: the caller passes the site URL and the current time.
 * Server-side only: never import this module from a client component.
 */

export const JOIN_PATH = "/conversation/join";
export const CALENDAR_PATH = "/conversation/calendar.ics";

const UID_DOMAIN = "bouncing-forward.com";
const PRODID = "-//Bouncing Forward//Webinar campaign//EN";
const GOOGLE_CALENDAR_RENDER = "https://calendar.google.com/calendar/render";
/** RFC 5545 §3.1: a line holds at most 75 octets, line break excluded. */
const MAX_LINE_OCTETS = 75;
const CRLF = "\r\n";

function withSession(
  path: string,
  campaign: ResolvedCampaign,
  sessionId: string,
): string {
  return campaign.sessions.length > 1
    ? `${path}?session=${encodeURIComponent(sessionId)}`
    : path;
}

/** "/conversation/join", plus "?session=id" when there are several sessions. */
export function joinPath(
  campaign: ResolvedCampaign,
  sessionId: string,
): string {
  return withSession(JOIN_PATH, campaign, sessionId);
}

/** "/conversation/calendar.ics", plus "?session=id" with several sessions. */
export function icsPath(campaign: ResolvedCampaign, sessionId: string): string {
  return withSession(CALENDAR_PATH, campaign, sessionId);
}

/** The http(s) origin of a site address, or null when it is not usable. */
export function siteOrigin(siteUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(siteUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  return url.origin;
}

/**
 * A site-relative path (one leading "/") on the origin of `siteUrl`.
 * Throws when the site address is unusable or the path would leave the site.
 */
export function absoluteUrl(siteUrl: string, path: string): string {
  const origin = siteOrigin(siteUrl);
  if (!origin) {
    throw new Error("absoluteUrl: the site URL is not an http(s) origin");
  }
  const url = path.startsWith("/") ? new URL(path, origin) : null;
  if (!url || url.origin !== origin) {
    throw new Error("absoluteUrl: the path must stay on the site");
  }
  return url.toString();
}

/** A UTC instant as YYYYMMDDTHHMMSSZ (RFC 5545 and Google Calendar). */
export function formatIcsDateTime(instant: Date): string {
  return instant
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "");
}

/**
 * RFC 5545 §3.3.11 TEXT escaping: backslash, semicolon and comma are
 * escaped, every line break becomes `\n`, other control characters (except
 * tab) are dropped.
 */
export function escapeIcsText(value: string): string {
  let escaped = "";
  for (const char of value.replace(/\r\n?/g, "\n")) {
    if (char === "\\") escaped += "\\\\";
    else if (char === ";") escaped += "\\;";
    else if (char === ",") escaped += "\\,";
    else if (char === "\n") escaped += "\\n";
    else {
      const code = char.codePointAt(0) ?? 0;
      if ((code < 0x20 && code !== 0x09) || code === 0x7f) continue;
      escaped += char;
    }
  }
  return escaped;
}

function utf8Octets(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

/**
 * RFC 5545 §3.1 folding: physical lines of at most 75 UTF-8 octets, each
 * continuation starting with one space. Splits only between characters and
 * never inside a backslash escape, so unfolding restores the line exactly.
 */
export function foldIcsLine(line: string): string {
  const chars = Array.from(line);
  const physical: string[] = [];
  let current = "";
  let octets = 0;
  for (let i = 0; i < chars.length; i++) {
    let unit = chars[i];
    if (unit === "\\" && i + 1 < chars.length) {
      unit += chars[i + 1];
      i += 1;
    }
    let size = 0;
    for (const char of unit) size += utf8Octets(char);
    // A unit is at most 5 octets, so a fresh line always has room for it.
    if (octets + size > MAX_LINE_OCTETS) {
      physical.push(current);
      current = " ";
      octets = 1;
    }
    current += unit;
    octets += size;
  }
  physical.push(current);
  return physical.join(CRLF);
}

function stableJoinUrl(
  campaign: ResolvedCampaign,
  session: ResolvedSession,
  siteUrl: string,
): string {
  return absoluteUrl(siteUrl, joinPath(campaign, session.id));
}

function eventSummary(campaign: ResolvedCampaign): string {
  return fill(COPY.calendar.summary, { headline: campaign.definition.title });
}

/** In Zoom-registration mode the link registers first; the text says so. */
function eventDescription(campaign: ResolvedCampaign, joinUrl: string): string {
  const template =
    campaign.definition.meetingMode === "registration"
      ? COPY.calendar.descriptionRegistration
      : COPY.calendar.description;
  return fill(template, { joinUrl });
}

/**
 * The session's calendar file. The UID is stable per event and session, so
 * adding the file again updates the same calendar entry. LOCATION, URL and
 * DESCRIPTION carry the absolute stable BF joining link only.
 */
export function buildIcs(input: {
  campaign: ResolvedCampaign;
  session: ResolvedSession;
  siteUrl: string;
  now: Date;
}): string {
  const { campaign, session, siteUrl, now } = input;
  const joinUrl = stableJoinUrl(campaign, session, siteUrl);
  const uid = `${campaign.definition.id}-${session.id}@${UID_DOMAIN}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(uid)}`,
    `DTSTAMP:${formatIcsDateTime(now)}`,
    `DTSTART:${formatIcsDateTime(session.startsAt)}`,
    `DTEND:${formatIcsDateTime(session.endsAt)}`,
    `SUMMARY:${escapeIcsText(eventSummary(campaign))}`,
    `DESCRIPTION:${escapeIcsText(eventDescription(campaign, joinUrl))}`,
    `LOCATION:${escapeIcsText(joinUrl)}`,
    `URL:${joinUrl}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}

/** "bouncing-forward-{campaignId}-{sessionId}.ics", limited to [a-z0-9-]. */
export function icsFilename(
  campaign: ResolvedCampaign,
  session: ResolvedSession,
): string {
  const base =
    `${COPY.calendar.filePrefix}-${campaign.definition.id}-${session.id}`
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-+|-+$/g, "");
  return `${base || "bouncing-forward"}.ics`;
}

/** Google Calendar's "add event" link; it carries the stable BF join URL. */
export function googleCalendarUrl(input: {
  campaign: ResolvedCampaign;
  session: ResolvedSession;
  siteUrl: string;
}): string {
  const { campaign, session, siteUrl } = input;
  const joinUrl = stableJoinUrl(campaign, session, siteUrl);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: eventSummary(campaign),
    dates: `${formatIcsDateTime(session.startsAt)}/${formatIcsDateTime(session.endsAt)}`,
    details: eventDescription(campaign, joinUrl),
    location: joinUrl,
  });
  return `${GOOGLE_CALENDAR_RENDER}?${params.toString()}`;
}
