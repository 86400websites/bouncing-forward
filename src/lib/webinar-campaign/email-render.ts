import { JOIN_PATH, CALENDAR_PATH, icsPath, joinPath } from "./calendar";
import { campaignFor, SETTINGS, type CampaignDefinition } from "./campaign";
import {
  readCampaignConfig,
  type Env,
  type ResolvedCampaign,
  type ResolvedSession,
} from "./config";
import { EMAIL_TEMPLATES } from "./email-templates";
import type { WebinarEvent } from "./event";
import { REPLAY_PATH } from "./public-routes";
import {
  EMAIL_NAMES,
  emailPlan,
  formatLocalDate,
  formatLocalTime,
  type EmailId,
  type PlannedEmail,
} from "./timing";

/**
 * W3 Webinar Manager — the seven webinar emails, rendered on the server from
 * the templates the build carries (email-templates.ts, generated from
 * docs/content/webinar-emails/). A faithful TypeScript port of the
 * operations tool's renderer (scripts/webinar-campaign.mjs: the `emails`
 * mode, parseEmailTemplate, renderEmailTemplate, emailValues and
 * emailContentProblems), so the Manager and the tool produce the same HTML,
 * subjects and previews for the same event and settings:
 *
 * - the header comment (EMAIL, SUBJECT, PREVIEW, SEND) is parsed, and the
 *   STATUS line right under it is dropped; every other comment stays;
 * - the IF OFFER / IF CODE blocks are kept (without their marker lines) or
 *   removed, then every {{PLACEHOLDER}} is filled: HTML-escaped in the body,
 *   as written in the subject and preview;
 * - every rendered email is checked: clickable links only to
 *   https://www.bouncing-forward.com pages (the join and calendar links
 *   exactly as expected) or a whole Mailchimp merge tag such as *|UNSUB|*;
 *   images only from Mailchimp's content CDN or BF; the stylesheet only from
 *   Google Fonts; no <script>, <base> or <form>; no meeting (Zoom) or Preview
 *   address anywhere; a greeting uses *|FNAME|*; no "[… pending …]" words.
 *
 * Differences from the tool, all deliberate: an event that is not approved
 * is refused (the tool renders a labelled preview instead; the Manager's
 * events are approved when they are published); an event with more than one
 * session is refused (RenderedEmail holds one copy of each email); the
 * tool's informational notes are not returned. Problems name settings,
 * emails and hosts, never a setting's value.
 *
 * Server-side only: never import this module from a client component.
 */

export type RenderedEmail = {
  readonly id: EmailId;
  /** The email's short name (timing.ts EMAIL_NAMES), e.g. "See you tomorrow". */
  readonly name: string;
  readonly subject: string;
  /** The preview line (each email already carries it, hidden in its body). */
  readonly preview: string;
  readonly html: string;
  /** 01 is a Mailchimp journey; 02–07 are scheduled campaigns. */
  readonly kind: "journey" | "campaign";
  /** Who a campaign goes to; null for the journey (its seat tag starts it). */
  readonly segment: "registered" | "non-buyers" | null;
  /** The planned send time; null for the journey (it sends at once). */
  readonly sendAt: Date | null;
  /** True for 05 while the replay link is not set: it waits for the replay. */
  readonly heldForReplay: boolean;
};

export type RenderEmailsResult =
  | { readonly ok: true; readonly emails: readonly RenderedEmail[] }
  | { readonly ok: false; readonly problems: readonly string[] };

// ── Constants (as in scripts/webinar-campaign.mjs) ───────────────────────

/** Every link in a campaign email points here: never a Preview, never Zoom. */
export const EMAIL_LINK_ORIGIN = "https://www.bouncing-forward.com";
const EMAIL_LINK_HOST = new URL(EMAIL_LINK_ORIGIN).hostname;
const BF_MAIL_DOMAIN = "bouncing-forward.com";
/** The landing page (the other paths come from the campaign modules). */
const LANDING_PATH = "/conversation";

/**
 * BF's logo as already hosted in Mailchimp and used by BF's live launch
 * email: an image source in the emails, never a link.
 */
export const EMAIL_LOGO_URL =
  "https://mcusercontent.com/44c6260e44554e7b992e09185/images/4c84196e-9e0d-480b-4061-8659c2397b6a.png";
/** Hosts an email may load images from (Mailchimp's content CDN, BF). */
const EMAIL_IMAGE_HOSTS: readonly string[] = [
  "mcusercontent.com",
  EMAIL_LINK_HOST,
];
/** The Google Fonts stylesheet in the email head (as in BF's launch email). */
const EMAIL_FONT_HOSTS: readonly string[] = [
  "fonts.googleapis.com",
  "fonts.gstatic.com",
];

/** Every placeholder a template may use (docs/content/webinar-emails/README.md). */
export const EMAIL_PLACEHOLDERS: readonly string[] = [
  "HEADLINE",
  "SUBHEADLINE",
  "HOST",
  "DATE",
  "TIME",
  "ZONE",
  "DURATION",
  "JOIN_URL",
  "CALENDAR_URL",
  "LANDING_URL",
  "REPLAY_PAGE_URL",
  "OFFER_HEADING",
  "OFFER_BODY",
  "OFFER_CTA",
  "OFFER_URL",
  "OFFER_CODE",
  "OFFER_DEADLINE",
  "LOGO_URL",
  "SITE_URL",
];
const OFFER_PLACEHOLDERS = EMAIL_PLACEHOLDERS.filter((name) =>
  name.startsWith("OFFER_"),
);
/** Optional blocks: <!-- IF NAME --> ... <!-- END IF NAME -->. */
const EMAIL_BLOCKS: readonly string[] = ["OFFER", "CODE"];
const TEMPLATE_HEADER_KEYS: readonly string[] = [
  "EMAIL",
  "SUBJECT",
  "PREVIEW",
  "SEND",
];

const PREVIEW_HOSTS: readonly string[] = ["vercel.app"];
/** Zoom also links from zoom.com; the definition lists zoom.us. */
const EXTRA_MEETING_HOSTS: readonly string[] = ["zoom.com"];
/** The event ID's shape (the tool's EVENT_ID). */
const EVENT_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;

const MESSAGES = {
  meeting: "the body carries a meeting (Zoom) address: use the BF join link",
  preview:
    "the body carries a Preview (vercel.app) address: use www.bouncing-forward.com",
  greeting: "it greets the reader without the *|FNAME|* merge tag",
  mailto:
    "a mailto: link: emails link only to www.bouncing-forward.com pages and Mailchimp's merge-tag links",
} as const;

const PENDING = /\[\s*pending\b/i;
const FNAME_TAG = /\*\|FNAME\|\*/i;
const GREETING = /(?:^|[\s>("'“])(?:hi|hello|hey|dear)\b/i;
const MERGE_TAG_ONLY = /^\*\|[^|*\s]{1,60}\|\*$/;
const TEXT_URLS = /\bhttps?:\/\/[^\s"'<>]+/gi;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const TEMPLATE_PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
const HTML_COMMENT = /<!--([\s\S]*?)-->/g;
const HTML_TAG = /<([a-zA-Z][\w:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const HTML_ATTRIBUTE =
  /([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
const CSS_URL = /url\(\s*(["']?)([^"')]*)\1\s*\)/gi;
const RESOURCE_ATTRIBUTES = new Set([
  "src",
  "srcset",
  "background",
  "poster",
  "lowsrc",
  "dynsrc",
  "data",
]);
const LINK_ATTRIBUTES = new Set(["href", "action", "formaction", "xlink:href"]);
/** "[Offer heading — pending approval]" and the like. */
const PENDING_WORDS = /\[[^\]]*\bpending\b[^\]]*\]/i;
const SITE_PATH = /^\/(?!\/)[^\s\\]*$/;

/**
 * The template's status comment, <!-- STATUS: ... --> on the line right
 * under the header: it is for the people editing the template and never
 * reaches a rendered email.
 */
const TEMPLATE_STATUS = /^<!--[ \t]*STATUS:[^\n]*?-->[ \t]*\n?/;

// ── Small helpers ────────────────────────────────────────────────────────

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function decodeEntities(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi,
    (whole: string, name: string) => {
      if (name[0] === "#") {
        const code =
          name[1] === "x" || name[1] === "X"
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      const named = NAMED_ENTITIES[name.toLowerCase()];
      return named ?? whole;
    },
  );
}

function visibleText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function textUrls(value: string): string[] {
  return [...value.matchAll(TEXT_URLS)].map((match) =>
    match[0].replace(/[.,;:!?)\]}'"]+$/, ""),
  );
}

function isUnder(host: string, roots: readonly string[]): boolean {
  return roots.some((root) => host === root || host.endsWith(`.${root}`));
}

/** True when `root` (or a subdomain) appears as a host name in the text. */
function mentionsHost(value: string, root: string): boolean {
  const haystack = value.toLowerCase();
  const hostCharacter = /[a-z0-9-]/;
  let index = haystack.indexOf(root);
  while (index !== -1) {
    const before = index === 0 ? "" : haystack[index - 1];
    const after = haystack[index + root.length] ?? "";
    if (
      !hostCharacter.test(after) &&
      (before === "" || before === "." || !hostCharacter.test(before))
    ) {
      return true;
    }
    index = haystack.indexOf(root, index + 1);
  }
  return false;
}

function shownPlaceholder(name: string): string {
  return /^[A-Za-z0-9_ ]{1,40}$/.test(name) ? `{{${name}}}` : "{{...}}";
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ── Templates ────────────────────────────────────────────────────────────

export type ParsedTemplate = {
  readonly problems: readonly string[];
  readonly subject: string;
  readonly preview: string;
  readonly send: string;
  readonly body: string;
};

/**
 * Splits a template into its header comment (EMAIL, SUBJECT, PREVIEW,
 * SEND) and its HTML. A header line may wrap onto the next line. The status
 * line directly under the header is dropped; every other comment stays.
 */
export function parseEmailTemplate(
  source: string,
  emailId: string,
): ParsedTemplate {
  const problems: string[] = [];
  const raw = String(source);
  // A byte-order mark (U+FEFF) some editors write first is not content.
  const normalised = (
    raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
  ).replace(/\r\n?/g, "\n");
  const match = /^\s*<!--([\s\S]*?)-->[ \t]*\n?/.exec(normalised);
  if (!match) {
    return {
      problems: [
        "it does not start with the header comment (EMAIL, SUBJECT, PREVIEW, SEND)",
      ],
      subject: "",
      preview: "",
      send: "",
      body: "",
    };
  }
  const header = new Map<string, string>();
  let last: string | null = null;
  for (const rawLine of match[1].split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const field = /^([A-Z][A-Z_]*):\s*(.*)$/.exec(line);
    if (field) {
      const key = field[1];
      const value = field[2];
      if (!TEMPLATE_HEADER_KEYS.includes(key)) {
        problems.push(
          `its header has an unknown line "${key}:" (the header holds EMAIL, SUBJECT, PREVIEW and SEND)`,
        );
        last = null;
      } else if (header.has(key)) {
        problems.push(`its header has ${key}: twice`);
        last = null;
      } else {
        header.set(key, value.trim());
        last = key;
      }
    } else if (last) {
      header.set(last, `${header.get(last) ?? ""} ${line}`.trim());
    } else {
      problems.push("its header comment has a line that is not KEY: value");
    }
  }
  if (header.get("EMAIL") !== emailId) {
    problems.push(`its header does not say EMAIL: ${emailId}`);
  }
  if (!header.get("SUBJECT")) problems.push("its header has no SUBJECT");
  if (!header.get("PREVIEW")) problems.push("its header has no PREVIEW");
  const rest = normalised.slice(match[0].length).replace(/^\s+/, "");
  const body = rest.replace(TEMPLATE_STATUS, "").replace(/^\s+/, "");
  if (!body.trim()) problems.push("it has no HTML after the header");
  return {
    problems,
    subject: header.get("SUBJECT") ?? "",
    preview: header.get("PREVIEW") ?? "",
    send: header.get("SEND") ?? "",
    body,
  };
}

type Marker = {
  readonly kind: "open" | "close";
  readonly name: string;
  readonly start: number;
  readonly end: number;
};

type Block = {
  readonly name: string;
  readonly open: Marker;
  readonly close: Marker;
};

/** The IF/END IF blocks of a body, checked: known names, balanced, flat. */
function templateBlocks(body: string): {
  blocks: Block[];
  problems: string[];
} {
  const problems: string[] = [];
  const markers: Marker[] = [];
  for (const match of body.matchAll(HTML_COMMENT)) {
    const content = match[1].trim();
    const open = /^IF\s+([A-Z][A-Z_]*)$/.exec(content);
    const close = /^END\s+IF\s+([A-Z][A-Z_]*)$/.exec(content);
    const named = open ?? close;
    if (!named) {
      if (
        /^(?:END\s*)?IF\b/.test(content) ||
        /^end\s*if\b/i.test(content) ||
        /^if\s+(?:offer|code)\b/i.test(content)
      ) {
        problems.push(
          "a block marker is not written as <!-- IF OFFER -->, <!-- END IF OFFER -->, <!-- IF CODE --> or <!-- END IF CODE -->",
        );
      }
      continue;
    }
    const name = named[1];
    if (!EMAIL_BLOCKS.includes(name)) {
      problems.push(
        `unknown block ${open ? "IF" : "END IF"} ${name} (the blocks are OFFER and CODE)`,
      );
      continue;
    }
    const start = match.index ?? 0;
    markers.push({
      kind: open ? "open" : "close",
      name,
      start,
      end: start + match[0].length,
    });
  }
  const blocks: Block[] = [];
  let current: Marker | null = null;
  for (const marker of markers) {
    if (marker.kind === "open") {
      if (current) {
        problems.push(
          `blocks do not nest: IF ${marker.name} is inside IF ${current.name}`,
        );
        return { blocks: [], problems };
      }
      current = marker;
    } else if (!current) {
      problems.push(`END IF ${marker.name} has no IF ${marker.name} before it`);
      return { blocks: [], problems };
    } else if (current.name !== marker.name) {
      problems.push(`END IF ${marker.name} closes IF ${current.name}`);
      return { blocks: [], problems };
    } else {
      blocks.push({ name: marker.name, open: current, close: marker });
      current = null;
    }
  }
  if (current) problems.push(`IF ${current.name} is never closed`);
  return { blocks, problems };
}

/** A marker's span, widened to its whole line when it stands on its own. */
function markerSpan(body: string, marker: Marker): [number, number] {
  const lineStart = body.lastIndexOf("\n", marker.start - 1) + 1;
  const newline = body.indexOf("\n", marker.end);
  const lineEnd = newline === -1 ? body.length : newline + 1;
  const before = body.slice(lineStart, marker.start);
  const after = body.slice(marker.end, newline === -1 ? body.length : newline);
  return /^[ \t]*$/.test(before) && /^[ \t]*$/.test(after)
    ? [lineStart, lineEnd]
    : [marker.start, marker.end];
}

/**
 * Keeps a block's inside, without its marker lines, when its condition
 * holds, and removes the whole block otherwise.
 */
function applyBlocks(
  body: string,
  blocks: readonly Block[],
  conditions: Readonly<Record<string, boolean>>,
): string {
  const cuts: [number, number][] = [];
  for (const block of blocks) {
    const open = markerSpan(body, block.open);
    const close = markerSpan(body, block.close);
    if (conditions[block.name]) cuts.push(open, close);
    else cuts.push([open[0], close[1]]);
  }
  cuts.sort((a, b) => a[0] - b[0]);
  let result = "";
  let at = 0;
  for (const [from, to] of cuts) {
    if (from > at) result += body.slice(at, from);
    at = Math.max(at, to);
  }
  return result + body.slice(at);
}

export type TemplateRender = {
  /** Empty whenever there is a problem. */
  readonly html: string;
  readonly subject: string;
  readonly preview: string;
  readonly problems: readonly string[];
  readonly notes: readonly string[];
};

/**
 * Renders one parsed template: the IF OFFER / IF CODE blocks first, then
 * every placeholder (HTML-escaped in the body, as written in the subject
 * and preview). `values` holds the placeholders that have a value for this
 * email; `unavailable` says why the others have none. The html is empty
 * whenever there is a problem.
 */
export function renderEmailTemplate(
  template: ParsedTemplate,
  input: {
    readonly values: Readonly<Record<string, string>>;
    readonly unavailable?: Readonly<Record<string, string>>;
    readonly conditions: Readonly<Record<string, boolean>>;
  },
): TemplateRender {
  const { values, conditions } = input;
  const unavailable = input.unavailable ?? {};
  const problems: string[] = [...template.problems];
  const notes: string[] = [];
  const add = (message: string) => {
    if (!problems.includes(message)) problems.push(message);
  };
  const failed = (): TemplateRender => ({
    html: "",
    subject: "",
    preview: "",
    problems,
    notes,
  });
  if (problems.length > 0) return failed();
  const parts: [string, string][] = [
    ["the subject", template.subject],
    ["the preview", template.preview],
    ["the body", template.body],
  ];
  for (const [part, value] of parts) {
    for (const match of value.matchAll(TEMPLATE_PLACEHOLDER)) {
      if (!EMAIL_PLACEHOLDERS.includes(match[1])) {
        add(`${part} has an unknown placeholder ${shownPlaceholder(match[1])}`);
      }
    }
    if (value.replace(TEMPLATE_PLACEHOLDER, "").includes("{{")) {
      add(`${part} has a {{ that does not form a placeholder`);
    }
  }
  const { blocks, problems: blockProblems } = templateBlocks(template.body);
  for (const problem of blockProblems) add(problem);
  if (problems.length > 0) return failed();

  const body = applyBlocks(template.body, blocks, conditions);
  if (conditions.OFFER && !conditions.CODE) {
    const filled: [string, string][] = [
      ["the subject", template.subject],
      ["the preview", template.preview],
      ["the body", body],
    ];
    for (const [part, value] of filled) {
      if (value.includes("{{OFFER_CODE}}")) {
        notes.push(
          `${part} uses {{OFFER_CODE}} outside <!-- IF CODE -->, and no code is set: it is left empty there`,
        );
      }
    }
  }
  const fill = (value: string, part: string, escape: boolean): string =>
    value.replace(TEMPLATE_PLACEHOLDER, (whole: string, name: string) => {
      if (hasOwn(values, name) && typeof values[name] === "string") {
        return escape ? escapeHtml(values[name]) : values[name];
      }
      add(
        `${part}: {{${name}}} has no value here (${unavailable[name] ?? "no value is defined for it"})`,
      );
      return whole;
    });
  const subject = fill(template.subject, "the subject", false);
  const preview = fill(template.preview, "the preview", false);
  const html = fill(body, "the body", true);
  const results: [string, string][] = [
    ["the subject", subject],
    ["the preview", preview],
    ["the body", html],
  ];
  for (const [part, value] of results) {
    if (value.includes("{{")) add(`${part} still holds {{ after filling`);
  }
  if (!subject.trim()) add("the subject is empty after filling");
  if (problems.length > 0) return failed();
  return { html, subject, preview, problems, notes };
}

/**
 * The placeholder values for one planned email (unescaped). Session values
 * (DATE, TIME, JOIN_URL, CALENDAR_URL) come from the email's own session; an
 * email that goes to every session may use one only while all sessions share
 * it. The OFFER_* values exist only while an offer is set.
 */
export function emailValues(input: {
  readonly event: WebinarEvent;
  readonly campaign: ResolvedCampaign;
  readonly email: PlannedEmail;
}): {
  values: Record<string, string>;
  unavailable: Record<string, string>;
} {
  const { event, campaign, email } = input;
  const { definition } = campaign;
  const zone = definition.timeZone;
  const label = definition.timeZoneLabel;
  const values: Record<string, string> = {
    HEADLINE: event.page.headline,
    SUBHEADLINE: event.page.subheadline,
    HOST: event.page.host,
    ZONE: label,
    DURATION: String(definition.durationMinutes),
    LANDING_URL: `${EMAIL_LINK_ORIGIN}${LANDING_PATH}`,
    REPLAY_PAGE_URL: `${EMAIL_LINK_ORIGIN}${REPLAY_PATH}`,
    LOGO_URL: EMAIL_LOGO_URL,
    SITE_URL: EMAIL_LINK_ORIGIN,
  };
  const unavailable: Record<string, string> = {};
  const sessions = email.sessionId
    ? campaign.sessions.filter((session) => session.id === email.sessionId)
    : campaign.sessions;
  const perSession: [string, (session: ResolvedSession) => string][] = [
    ["DATE", (session) => formatLocalDate(session.startsAt, zone)],
    ["TIME", (session) => formatLocalTime(session.startsAt, zone)],
    [
      "JOIN_URL",
      (session) => `${EMAIL_LINK_ORIGIN}${joinPath(campaign, session.id)}`,
    ],
    [
      "CALENDAR_URL",
      (session) => `${EMAIL_LINK_ORIGIN}${icsPath(campaign, session.id)}`,
    ],
  ];
  for (const [name, compute] of perSession) {
    const distinct = [...new Set(sessions.map(compute))];
    if (distinct.length === 1) values[name] = distinct[0];
    else {
      unavailable[name] =
        "it differs between the sessions, and this email goes to every session";
    }
  }
  if (campaign.offer) {
    const endsAt = campaign.offer.endsAt;
    values.OFFER_HEADING = event.offer.heading;
    values.OFFER_BODY = event.offer.body;
    values.OFFER_CTA = event.offer.cta;
    values.OFFER_URL = `${EMAIL_LINK_ORIGIN}${event.offer.href}`;
    values.OFFER_CODE = campaign.offer.code ?? "";
    values.OFFER_DEADLINE = `${formatLocalDate(endsAt, zone)} at ${formatLocalTime(endsAt, zone)} ${label}`;
  } else {
    for (const name of OFFER_PLACEHOLDERS) {
      unavailable[name] =
        `there is no offer (${SETTINGS.offerEndsAt} is not set): keep it inside <!-- IF OFFER -->`;
    }
  }
  return { values, unavailable };
}

// ── Checks on a rendered email ───────────────────────────────────────────

/** What an email's links must be: the stable BF join and calendar links. */
export type LinkContext = {
  readonly meetingHosts: readonly string[];
  readonly replayHosts: readonly string[];
  readonly joinPath: string;
  readonly calendarPath: string;
  readonly joinUrls: ReadonlySet<string>;
  readonly calendarUrls: ReadonlySet<string>;
  readonly joinHint: string;
  readonly calendarHint: string;
};

function expectedLinks(
  definition: CampaignDefinition,
  sessionId: string | null,
  path: string,
): Set<string> {
  if (definition.sessions.length === 1) {
    return new Set([`${EMAIL_LINK_ORIGIN}${path}`]);
  }
  const ids = sessionId
    ? [sessionId]
    : definition.sessions.map((session) => session.id);
  return new Set(
    ids.map(
      (id) => `${EMAIL_LINK_ORIGIN}${path}?session=${encodeURIComponent(id)}`,
    ),
  );
}

function linkHint(
  definition: CampaignDefinition,
  sessionId: string | null,
  path: string,
): string {
  if (definition.sessions.length === 1) return path;
  return `${path}?session=${sessionId ?? "<session>"}`;
}

/**
 * The expectations for one email's links (the tool's contentContext).
 * Emails link only to www.bouncing-forward.com pages and Mailchimp's
 * merge-tag links: never the meeting, never the replay host (the BF replay
 * page links out to it), never a Preview.
 */
export function linkContext(
  definition: CampaignDefinition,
  sessionId: string | null,
): LinkContext {
  return {
    meetingHosts: [...definition.meetingHosts, ...EXTRA_MEETING_HOSTS],
    replayHosts: [...definition.replayHosts],
    joinPath: JOIN_PATH,
    calendarPath: CALENDAR_PATH,
    joinUrls: expectedLinks(definition, sessionId, JOIN_PATH),
    calendarUrls: expectedLinks(definition, sessionId, CALENDAR_PATH),
    joinHint: linkHint(definition, sessionId, JOIN_PATH),
    calendarHint: linkHint(definition, sessionId, CALENDAR_PATH),
  };
}

/** A www.bouncing-forward.com link's problem, or null. */
function siteLinkProblem(url: URL, context: LinkContext): string | null {
  const path = url.pathname.toLowerCase();
  const exact = `${url.origin}${url.pathname}${url.search}`;
  if (/^\/webinar(?:\/|$)/.test(path)) {
    return "a link to the ended October page (/webinar)";
  }
  if (path.startsWith(context.joinPath) || /(?:^|\/)join(?:\/|$)/.test(path)) {
    if (url.hash || !context.joinUrls.has(exact)) {
      return `a joining link that is not the stable BF join link (${context.joinHint})`;
    }
  } else if (path.startsWith(context.calendarPath)) {
    if (url.hash || !context.calendarUrls.has(exact)) {
      return `a calendar link that is not the BF calendar file (${context.calendarHint})`;
    }
  }
  return null;
}

/**
 * One clickable link's problem, or null. Allowed: https://www.bouncing-forward.com
 * pages (join and calendar links exactly as expected) and a whole Mailchimp
 * merge tag such as *|UNSUB|*. Messages name hosts at most.
 */
function linkProblem(raw: string, context: LinkContext): string | null {
  const href = raw.trim();
  if (MERGE_TAG_ONLY.test(href)) return null;
  if (!href) return "an empty link";
  if (/^mailto:/i.test(href)) return MESSAGES.mailto;
  let url: URL;
  try {
    url = new URL(href.startsWith("//") ? `https:${href}` : href);
  } catch {
    return "a link that is not a full https:// address";
  }
  const host = url.hostname.toLowerCase();
  if (isUnder(host, context.meetingHosts)) return MESSAGES.meeting;
  if (isUnder(host, PREVIEW_HOSTS)) return MESSAGES.preview;
  if (isUnder(host, context.replayHosts)) {
    return `a link to the replay host (${host}): link to the BF replay page (/conversation/replay) instead`;
  }
  if (url.protocol !== "https:") {
    return url.protocol === "http:"
      ? "an http:// link: use https://"
      : "a link that is not a web address";
  }
  if (host !== EMAIL_LINK_HOST) {
    return isUnder(host, [BF_MAIL_DOMAIN])
      ? `a link to ${host}: use ${EMAIL_LINK_ORIGIN}`
      : `a link to another site (${host})`;
  }
  if (url.port || url.username || url.password) {
    return `a ${EMAIL_LINK_HOST} link with a port or a user name: use the plain address`;
  }
  return siteLinkProblem(url, context);
}

function resourceProblem(
  value: string,
  hosts: readonly string[],
  what: string,
): string | null {
  if (!value || MERGE_TAG_ONLY.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value.startsWith("//") ? `https:${value}` : value);
  } catch {
    return `${what} that is not a full https:// address`;
  }
  if (url.protocol !== "https:") {
    return `${what} that is not loaded over https://`;
  }
  const host = url.hostname.toLowerCase();
  return isUnder(host, hosts) ? null : `${what} from another host (${host})`;
}

/**
 * Problems with a rendered email: every clickable link must be an
 * https://www.bouncing-forward.com page (join and calendar links exactly as
 * expected for its session) or a whole Mailchimp merge tag such as
 * *|UNSUB|*; images come only from Mailchimp's CDN or BF; the head's
 * stylesheet only from Google Fonts; no <script>, <base> or <form>; no
 * meeting or Preview address anywhere; a greeting uses *|FNAME|*. Outlook's
 * VML buttons count as links. Messages name hosts at most.
 */
export function emailContentProblems(
  html: string,
  context: LinkContext,
): string[] {
  const problems: string[] = [];
  const add = (message: string | null) => {
    if (message && !problems.includes(message)) problems.push(message);
  };
  if (/<script\b/i.test(html)) {
    add("a <script> element: emails never carry scripts");
  }
  for (const tag of html.matchAll(HTML_TAG)) {
    const element = tag[1].toLowerCase();
    if (element === "base") {
      add("a <base> element: emails must not change where links point");
    }
    if (element === "form") add("a <form> element: emails do not collect data");
    for (const attribute of tag[2].matchAll(HTML_ATTRIBUTE)) {
      const name = attribute[1].toLowerCase();
      const value = decodeEntities(
        attribute[2] ?? attribute[3] ?? attribute[4] ?? "",
      ).trim();
      if (LINK_ATTRIBUTES.has(name)) {
        add(
          element === "link"
            ? resourceProblem(value, EMAIL_FONT_HOSTS, "a stylesheet")
            : linkProblem(value, context),
        );
      } else if (RESOURCE_ATTRIBUTES.has(name)) {
        const urls =
          name === "srcset"
            ? value
                .split(",")
                .map((part) => part.trim().split(/\s+/)[0])
                .filter(Boolean)
            : [value];
        for (const url of urls) {
          add(resourceProblem(url, EMAIL_IMAGE_HOSTS, "an image"));
        }
      }
    }
  }
  for (const match of html.matchAll(CSS_URL)) {
    add(
      resourceProblem(
        decodeEntities(match[2]).trim(),
        [...EMAIL_IMAGE_HOSTS, ...EMAIL_FONT_HOSTS],
        "a style image or font",
      ),
    );
  }
  const decoded = decodeEntities(html);
  for (const root of context.meetingHosts) {
    if (mentionsHost(decoded, root)) add(MESSAGES.meeting);
  }
  for (const root of PREVIEW_HOSTS) {
    if (mentionsHost(decoded, root)) add(MESSAGES.preview);
  }
  const visible = visibleText(html);
  for (const url of textUrls(visible)) add(linkProblem(url, context));
  if (GREETING.test(visible) && !FNAME_TAG.test(html)) add(MESSAGES.greeting);
  return problems;
}

// ── The seven emails ─────────────────────────────────────────────────────

/**
 * Problems with the definition itself (tags, session ids, duration...),
 * from config.ts's own rules: they are checked with stand-in settings, and
 * only the "campaign definition:" problems are kept. Approval is separate.
 */
function definitionIssues(definition: CampaignDefinition): string[] {
  const issues: string[] = [];
  if (!EVENT_ID.test(definition.id)) {
    issues.push(
      "campaign definition: the event ID must be lower-case letters, digits and dashes",
    );
  }
  if (definition.sessions.length === 0) {
    return [...issues, "campaign definition: no sessions"];
  }
  const env: Record<string, string> = {};
  const host = definition.meetingHosts[0] ?? "zoom.us";
  definition.sessions.forEach((session, index) => {
    env[session.startsAtSetting] = new Date(
      Date.UTC(2100, 0, 1 + index, 8, 0),
    ).toISOString();
    env[session.meetingUrlSetting] = `https://${host}/j/0`;
  });
  const result = readCampaignConfig(env, { ...definition, approved: true });
  if (result.kind === "invalid") {
    issues.push(
      ...result.problems.filter((problem) =>
        problem.startsWith("campaign definition:"),
      ),
    );
  }
  return issues;
}

function segmentOf(email: PlannedEmail): RenderedEmail["segment"] {
  if (email.kind !== "campaign") return null;
  return email.audience === "registered-non-buyers"
    ? "non-buyers"
    : "registered";
}

/**
 * Renders every email the plan sends (timing.ts emailPlan: 01–05, and 06
 * and 07 only while an offer is set) for `event` with `settings` (the
 * BF_WEBINAR_* values: in manager mode, the published webinar's), and
 * checks each one. Either every email renders cleanly, or the answer lists
 * the problems and holds no email. The rendered words do not depend on
 * `now`; it is taken so every caller passes the same clock.
 */
export function renderEmails(
  event: WebinarEvent,
  settings: Env,
  now: Date,
): RenderEmailsResult {
  void now;
  const definition = campaignFor(event);
  const issues = definitionIssues(definition);
  if (issues.length > 0) return { ok: false, problems: issues };
  const config = readCampaignConfig(settings, definition);
  if (config.kind === "dormant") {
    const first = definition.sessions[0]?.startsAtSetting ?? SETTINGS.startsAt;
    return {
      ok: false,
      problems: [
        `nothing to render: ${first} is not set (the emails need the date and time)`,
      ],
    };
  }
  if (config.kind === "invalid") {
    return { ok: false, problems: [...config.problems] };
  }
  const campaign = config.campaign;
  if (campaign.sessions.length !== 1) {
    return {
      ok: false,
      problems: [
        `the Webinar Manager renders one session per webinar, and this event has ${campaign.sessions.length}: use the operations tool's emails mode`,
      ],
    };
  }
  const problems: string[] = [];
  const addProblem = (message: string) => {
    if (!problems.includes(message)) problems.push(message);
  };
  if (!SITE_PATH.test(String(event.offer?.href ?? ""))) {
    addProblem("the offer link must be a path on this site, such as /premium");
  }
  const conditions = {
    OFFER: campaign.offer !== null,
    CODE: Boolean(campaign.offer?.code),
  };
  const emails: RenderedEmail[] = [];
  for (const email of emailPlan(campaign)) {
    const label = email.id;
    const template = parseEmailTemplate(EMAIL_TEMPLATES[email.id], email.id);
    const { values, unavailable } = emailValues({ event, campaign, email });
    const result = renderEmailTemplate(template, {
      values,
      unavailable,
      conditions,
    });
    for (const problem of result.problems) addProblem(`${label}: ${problem}`);
    if (result.problems.length > 0) continue;
    for (const problem of emailContentProblems(
      result.html,
      linkContext(definition, null),
    )) {
      addProblem(`${label}: ${problem}`);
    }
    const words = [
      visibleText(result.html),
      result.subject,
      result.preview,
    ].join("\n");
    if (PENDING_WORDS.test(words) || PENDING.test(words)) {
      addProblem(
        `${label}: the words still hold a "[... pending ...]" placeholder (the webinar's words or the template)`,
      );
    }
    emails.push({
      id: email.id,
      name: EMAIL_NAMES[email.id],
      subject: result.subject,
      preview: result.preview,
      html: result.html,
      kind: email.kind === "flow" ? "journey" : "campaign",
      segment: segmentOf(email),
      sendAt: email.sendAt,
      heldForReplay: email.holdUntilReplay && campaign.replayUrl === null,
    });
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, emails };
}
