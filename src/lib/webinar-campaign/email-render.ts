import { JOIN_PATH, CALENDAR_PATH, icsPath, joinPath } from "./calendar";
import { campaignFor, SETTINGS, type CampaignDefinition } from "./campaign";
import {
  readCampaignConfig,
  type Env,
  type ResolvedCampaign,
  type ResolvedSession,
} from "./config";
import { fill as fillWords } from "./copy";
import { EMAIL_TEMPLATES } from "./email-templates";
import type { WebinarEvent } from "./event";
import { OWN_EMAIL_TEXT, wordList, type OwnEmails } from "./own-emails";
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
 * - the IF OFFER, IF CODE and IF SUBHEADLINE blocks are kept (without their
 *   marker lines) or removed, then every {{PLACEHOLDER}} is filled:
 *   HTML-escaped in the body, as written in the subject and preview;
 * - every rendered email is checked: clickable links only to
 *   https://www.bouncing-forward.com pages (the join and calendar links
 *   exactly as expected) or a whole Mailchimp merge tag such as *|UNSUB|*;
 *   images only from Mailchimp's content CDN or BF; the stylesheet only from
 *   Google Fonts; no <script>, <base> or <form>; no meeting (Zoom) or Preview
 *   address anywhere; a greeting uses *|FNAME|*; no "[… pending …]" words.
 *
 * An email the owner wrote for the webinar (own-emails.ts, W4) takes the
 * place of the standard one: its HTML goes out exactly as written, checked by
 * ownEmailProblems (the same rules on links, pictures and addresses, plus the
 * ones a hand-made email needs), and its subject replaces the standard one
 * when there is one.
 *
 * Differences from the tool, all deliberate: the tool knows only the standard
 * emails; an event that is not approved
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
const EMAIL_BLOCKS: readonly string[] = ["OFFER", "CODE", "SUBHEADLINE"];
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
  unseen:
    "a tag or an address with a special space or a hidden character in it: type it again",
  tagLink:
    "a link whose address is a Mailchimp tag that could lead anywhere: only *|UNSUB|*, *|UPDATE_PROFILE|*, *|ARCHIVE|*, *|FORWARD|* and *|ABOUT_LIST|* can stand there",
} as const;

const PENDING = /\[\s*pending\b/i;
const FNAME_TAG = /\*\|FNAME\|\*/i;
const GREETING = /(?:^|[\s>("'“])(?:hi|hello|hey|dear)\b/i;
const MERGE_TAG_ONLY = /^\*\|[^|*\s]{1,60}\|\*$/;
/**
 * Mailchimp's own links: unsubscribe, update your details, the email in a
 * browser, forward it, about the audience. Any other tag can hold what stands
 * in the reader's own record, so a link to it could lead anywhere.
 */
const MAILCHIMP_LINK =
  /^\*\|(?:UNSUB|UPDATE_PROFILE|ARCHIVE|FORWARD|ABOUT_LIST)\|\*$/i;
const TEXT_URLS = /\bhttps?:\/\/[^\s"'<>]+/gi;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const TEMPLATE_PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
const HTML_COMMENT = /<!--([\s\S]*?)-->/g;
/**
 * The parts of an opening tag, for readMarkup. White space is HTML's own here:
 * a no-break space is part of a name.
 */
const TAG_START = /<[a-z][^\t\n\f\r />]*/gi;
/** The same, or an end tag's start, or a whole comment (also one left open). */
const MARKUP_START =
  /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<\/?[a-z][^\t\n\f\r />]*/gi;
const BETWEEN_ATTRIBUTES = /[\t\n\f\r /]*/y;
const ATTRIBUTE_NAME = /[^\t\n\f\r />][^\t\n\f\r />=]*/y;
const ATTRIBUTE_EQUALS = /[\t\n\f\r ]*=[\t\n\f\r ]*/y;
const UNQUOTED_VALUE = /[^\t\n\f\r >]*/y;
/** Where a <title> or a <style> ends: a browser reads no tag inside one. */
const END_OF: Readonly<Record<string, RegExp>> = {
  title: /<\/title(?=[\t\n\f\r />])/gi,
  style: /<\/style(?=[\t\n\f\r />])/gi,
};
/**
 * A space other than HTML's own (a no-break space, say) or a character that
 * shows nothing. Both come along when an address is copied from Word or from
 * a page, and a browser keeps them: the link then opens a page that doesn't
 * exist. Once none is there, trim() removes what a browser removes.
 */
const UNSEEN_CHARACTER = /[^\S\t\n\f\r ]|\p{Cf}|[^\P{Cc}\t\n\f\r]/u;
/** A comment Outlook reads as part of the email. */
const OUTLOOK_PART = /^<!--\s*\[if\b/i;
/** Names in an Outlook part that look like web addresses and open nothing. */
const NAME_SPACE_HOSTS: readonly string[] = [
  "schemas.microsoft.com",
  "www.w3.org",
];
const CSS_URL = /url\((?:\s*"([^"]*)"\s*|\s*'([^']*)'\s*|([^"'()]*))\)/gi;
/** A style's comment, or a quoted text: what looks like a comment there isn't. */
const CSS_COMMENT = /("[^"\n]*"|'[^'\n]*')|\/\*[\s\S]*?(?:\*\/|$)/g;
/** A character written as an escape in a style: "\68" is "h", "\:" is ":". */
const CSS_ESCAPE = /\\(?:([0-9a-f]{1,6})[\t\n\f\r ]?|\n|([\s\S]))/gi;
/** A web address in a style, however it is written there. */
const CSS_ADDRESS = /(?:https?:[\\/]*|[\\/]{2}(?=[\w-]+\.))[^\s"'()<>;,]+/gi;
const PICTURE_SETS = new Set(["srcset", "imagesrcset"]);
const STYLE_ELEMENT = /(<style\b[^>]*>)([\s\S]*?)(?:<\/style\s*>|$)/gi;
/** Elements that hold nothing and have no end tag. */
const EMPTY_ELEMENTS = new Set(
  "area base br col embed hr img input link meta source track wbr".split(" "),
);
/** HTML's names for spaces and for characters that show nothing. */
const BLANK_ENTITY =
  /&(?:[a-z]{1,4}sp|shy|zwnj|zwj|lrm|rlm|ZeroWidthSpace|NoBreak|ApplyFunction|af|InvisibleTimes|it|InvisibleComma|ic);/g;
/** A character a reader sees. */
const SEEN_CHARACTER = /[^\s\p{Cc}\p{Cf}\u034f]/u;
/** Where a part for some of Outlook's versions starts (1: which) or ends. */
const OUTLOOK_EDGE = /(<!(?:--)?\[if\b[^\]\n]{0,200}\]>|<!\[endif\](?:--)?>)/i;
const RESOURCE_ATTRIBUTES = new Set([
  "src",
  ...PICTURE_SETS,
  "background",
  "poster",
  "lowsrc",
  "dynsrc",
  "data",
]);
const LINK_ATTRIBUTES = new Set([
  "href",
  "action",
  "formaction",
  "ping",
  "xlink:href",
]);
/** "[Offer heading — pending approval]" and the like. */
const PENDING_WORDS = /\[[^\][]*\bpending\b[^\]]*\]/i;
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

/** An opening tag, its names in small letters and its attributes in order. */
type MarkupTag = {
  readonly index: number;
  /** The place just after its ">". */
  readonly end: number;
  readonly element: string;
  readonly attributes: readonly {
    readonly name: string;
    /** As it is written, entities included; "" when it has no value. */
    readonly value: string;
  }[];
};

type Markup = {
  readonly tags: readonly MarkupTag[];
  /** Every end tag ([] unless read as browsers do). */
  readonly ends: readonly MarkupTag[];
  /** Every comment, whole, with its place ([] unless read as browsers do). */
  readonly comments: readonly {
    readonly index: number;
    readonly text: string;
  }[];
};

/**
 * Every opening tag in the markup, read the way a browser reads one (the HTML
 * standard's tag states): a name ends only at white space, "/" or ">", a value
 * without quotes at white space or ">", and a quote opened there runs on to
 * the next one. The text can end inside a tag: that is no tag then.
 * `asBrowsers` leaves out what stands inside a comment, a <title> or a
 * <style>; without it, what looks like a tag there counts too.
 */
function readMarkup(markup: string, asBrowsers: boolean): Markup {
  const tags: MarkupTag[] = [];
  const ends: MarkupTag[] = [];
  const comments: { index: number; text: string }[] = [];
  const all = { tags, ends, comments };
  let at = 0;
  const take = (pattern: RegExp): string => {
    pattern.lastIndex = at;
    const found = pattern.exec(markup);
    if (found === null) return "";
    at = pattern.lastIndex;
    return found[0];
  };
  for (;;) {
    const start = take(asBrowsers ? MARKUP_START : TAG_START);
    if (start === "") return all;
    const index = at - start.length;
    if (start[1] === "!") {
      comments.push({ index, text: start });
      continue;
    }
    const attributes: { name: string; value: string }[] = [];
    for (;;) {
      take(BETWEEN_ATTRIBUTES);
      if (at >= markup.length) return all;
      if (markup[at] === ">") break;
      const name = take(ATTRIBUTE_NAME).toLowerCase();
      let value = "";
      if (take(ATTRIBUTE_EQUALS) !== "") {
        const quote = markup[at];
        if (quote === '"' || quote === "'") {
          const end = markup.indexOf(quote, at + 1);
          if (end === -1) return all;
          value = markup.slice(at + 1, end);
          at = end + 1;
        } else {
          value = take(UNQUOTED_VALUE);
        }
      }
      attributes.push({ name, value });
    }
    const end = at + 1;
    if (start[1] === "/") {
      ends.push({
        index,
        end,
        element: start.slice(2).toLowerCase(),
        attributes,
      });
      continue;
    }
    const element = start.slice(1).toLowerCase();
    tags.push({ index, end, element, attributes });
    if (asBrowsers && hasOwn(END_OF, element)) {
      const close = take(END_OF[element]);
      if (close === "") return all;
      at -= close.length;
    }
  }
}

/** A part of a text as spaces: every line and every place stays where it is. */
function blank(part: string): string {
  return part.replace(/[^\n]/g, " ");
}

/** A style without its comments: every line and every place stays. */
function withoutComments(css: string): string {
  return css.replace(CSS_COMMENT, (part, quoted) => quoted ?? blank(part));
}

/** A style with every escape replaced by the character it stands for. */
function withoutEscapes(css: string): string {
  return css.replace(CSS_ESCAPE, (_, code?: string, character = "") => {
    if (code === undefined) return character;
    const point = Number.parseInt(code, 16);
    return point > 0 && point <= 0x10ffff
      ? String.fromCodePoint(point)
      : "\ufffd";
  });
}

/** An address in a style, and how many line ends stand before it there. */
type StyleAddress = { readonly address: string; readonly lines: number };

/**
 * The web addresses in a style that a search for url(…) in the HTML doesn't
 * find: those that stand outside it, such as @import "…" and image-set("…"),
 * and any address or url(…) written with escapes. A mail program reads
 * "\68ttps:" as "https:", so such a style is read once more without them.
 */
function styleAddresses(css: string): StyleAddress[] {
  const written = withoutComments(css);
  const addressesIn = (
    text: string,
    pattern: RegExp,
    asWritten = text,
  ): StyleAddress[] => {
    const lineOf = lineCounter(asWritten);
    return [...text.matchAll(pattern)].map((found) => ({
      address: found[1] ?? found[2] ?? found[3] ?? found[0],
      lines: lineOf(found.index) - 1,
    }));
  };
  const outside = (text: string) =>
    addressesIn(text.replace(CSS_URL, blank), CSS_ADDRESS, text);
  const plain = outside(written);
  if (!written.includes("\\")) return plain;
  const read = withoutEscapes(written);
  const known = new Set(
    [...plain, ...addressesIn(written, CSS_URL)].map(({ address }) => address),
  );
  const hidden = [...addressesIn(read, CSS_URL), ...outside(read)];
  return [...plain, ...hidden.filter(({ address }) => !known.has(address))];
}

function textUrls(value: string): string[] {
  return [...value.matchAll(TEXT_URLS)].map((match) =>
    match[0].replace(/[.,;:!?)\]}'"]+$/, ""),
  );
}

/** A web address's host in small letters, or null when it isn't one. */
function hostOf(address: string): string | null {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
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
        /^if\s+(?:offer|code|subheadline)\b/i.test(content)
      ) {
        problems.push(
          "a block marker is not written as <!-- IF NAME --> or <!-- END IF NAME --> (the blocks are OFFER, CODE and SUBHEADLINE)",
        );
      }
      continue;
    }
    const name = named[1];
    if (!EMAIL_BLOCKS.includes(name)) {
      problems.push(
        `unknown block ${open ? "IF" : "END IF"} ${name} (the blocks are OFFER, CODE and SUBHEADLINE)`,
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

/**
 * The longest promo code the site took before W4. Emails prepared back then
 * hold it as it is, and must still read as current.
 */
const OLD_CODE_MAX = 30;

/** The promo code in an email: a longer one may break, to fit a phone. */
function codeHtml(code: string): string {
  const shown = escapeHtml(code);
  return code.length > OLD_CODE_MAX
    ? `<span style="display:inline-block;word-break:break-all;">${shown}</span>`
    : shown;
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
 * Renders one parsed template: the IF blocks first, then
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
        if (!escape) return values[name];
        return (name === "OFFER_CODE" ? codeHtml : escapeHtml)(values[name]);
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
  /**
   * An email the owner wrote (W4). Two rules about the standard templates do
   * not apply to it (how it greets the reader, and that nothing links to
   * /webinar, which is the recorded webinars' page now). More do: no on…
   * attribute, no <meta> refresh, and nothing that slips past the checks
   * because of how it is written (a tag cut off in a comment, an address in a
   * style without url(…)).
   */
  readonly own?: boolean;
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
  if (!context.own && /^\/webinar(?:\/|$)/.test(path)) {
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
 * pages (join and calendar links exactly as expected) and Mailchimp's own
 * links (MAILCHIMP_LINK). Messages name hosts at most.
 */
function linkProblem(raw: string, context: LinkContext): string | null {
  const href = raw.trim();
  if (MAILCHIMP_LINK.test(href)) return null;
  if (MERGE_TAG_ONLY.test(href)) return MESSAGES.tagLink;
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
  if (!value) return null;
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
 * expected for its session) or one of Mailchimp's own links such as
 * *|UNSUB|*; images come only from Mailchimp's CDN or BF; the head's
 * stylesheet only from Google Fonts; no <script>, <base> or <form>; no
 * meeting or Preview address anywhere; a greeting uses *|FNAME|*. Outlook's
 * VML buttons count as links. Messages name hosts at most.
 */
export function emailContentProblems(
  html: string,
  context: LinkContext,
): string[] {
  return [
    ...new Set(contentFindings(html, context).map(({ message }) => message)),
  ];
}

/** A problem, with the line it is on where that is known. */
type ContentFinding = {
  readonly message: string;
  readonly line: number | null;
};

/** The line of each position asked for, when they are asked in order. */
function lineCounter(text: string): (index: number) => number {
  let from = 0;
  let line = 1;
  return (index) => {
    for (
      let end = text.indexOf("\n", from);
      end !== -1 && end < index;
      end = text.indexOf("\n", from)
    ) {
      from = end + 1;
      line += 1;
    }
    return line;
  };
}

/** emailContentProblems' findings, one for each place, in the checks' order. */
function contentFindings(html: string, context: LinkContext): ContentFinding[] {
  const findings: ContentFinding[] = [];
  let line: number | null = null;
  const add = (message: string | null) => {
    if (message) findings.push({ message, line });
  };
  const addAddress = (
    raw: string,
    problemOf: (address: string) => string | null,
  ) =>
    add(UNSEEN_CHARACTER.test(raw) ? MESSAGES.unseen : problemOf(raw.trim()));
  const imageProblem = (address: string) =>
    resourceProblem(address, EMAIL_IMAGE_HOSTS, "an image");
  // "#default#VML" and the like name something in the email program itself.
  const styleProblem = (address: string) =>
    address.startsWith("#")
      ? null
      : resourceProblem(
          address,
          [...EMAIL_IMAGE_HOSTS, ...EMAIL_FONT_HOSTS],
          "a style image or font",
        );
  const script = /<script\b/i.exec(html);
  if (script) {
    line = lineCounter(html)(script.index);
    add("a <script> element: emails never carry scripts");
  }
  /**
   * `lineOf`: the line a place in `markup` has in the whole email. `styles`:
   * read the style attributes too, where no tag can have been cut off.
   */
  const checkTags = (
    markup: string,
    lineOf: (index: number) => number,
    asBrowsers = false,
    styles = asBrowsers,
  ): Markup["comments"] => {
    const { tags, comments } = readMarkup(markup, asBrowsers);
    for (const { index, element, attributes } of tags) {
      line = lineOf(index);
      if (
        asBrowsers &&
        [element, ...attributes.map(({ name }) => name)].some((name) =>
          UNSEEN_CHARACTER.test(name),
        )
      ) {
        add(MESSAGES.unseen);
      }
      if (element === "base") {
        add("a <base> element: emails must not change where links point");
      }
      if (element === "form") {
        add("a <form> element: emails do not collect data");
      }
      for (const { name, value: written } of attributes) {
        const value = decodeEntities(written);
        if (context.own && /^on[a-z]/.test(name)) {
          add(`an "${name}" attribute: emails never carry scripts`);
        }
        if (
          context.own &&
          element === "meta" &&
          name === "http-equiv" &&
          /^refresh$/i.test(value.trim())
        ) {
          add("a <meta> refresh: emails must not move the reader to a page");
        }
        if (styles && name === "style") {
          for (const { address } of styleAddresses(value)) {
            addAddress(address, styleProblem);
          }
        }
        if (LINK_ATTRIBUTES.has(name)) {
          addAddress(value, (address) =>
            element === "link"
              ? resourceProblem(address, EMAIL_FONT_HOSTS, "a stylesheet")
              : linkProblem(address, context),
          );
        } else if (PICTURE_SETS.has(name) && !UNSEEN_CHARACTER.test(value)) {
          for (const part of value.split(",")) {
            add(imageProblem(part.trim().split(/\s+/)[0]));
          }
        } else if (RESOURCE_ATTRIBUTES.has(name)) {
          addAddress(value, imageProblem);
        }
      }
    }
    return comments;
  };
  // The comments too: Outlook reads the parts meant for it there.
  checkTags(html, lineCounter(html));
  // As browsers read it, then each comment by itself: a tag cut off in one
  // would otherwise run on to the next quote and hide the links in between.
  const comments = context.own ? checkTags(html, lineCounter(html), true) : [];
  const partLine = lineCounter(html);
  for (const { index, text } of comments) {
    checkTags(
      text,
      (place) => partLine(index + place),
      false,
      OUTLOOK_PART.test(text),
    );
  }
  // Decoded first: a style attribute may write its quotes as &quot;.
  const decoded = decodeEntities(html);
  const styleLine = lineCounter(decoded);
  for (const match of decoded.matchAll(CSS_URL)) {
    line = styleLine(match.index);
    addAddress(match[1] ?? match[2] ?? match[3], styleProblem);
  }
  if (context.own) {
    const ruleLine = lineCounter(html);
    for (const sheet of html.matchAll(STYLE_ELEMENT)) {
      const start = ruleLine(sheet.index + sheet[1].length);
      for (const { address, lines } of styleAddresses(sheet[2])) {
        line = start + lines;
        addAddress(address, styleProblem);
      }
    }
  }
  // What Outlook makes of a quote left open is anyone's guess, so any other
  // address in a part meant for it counts as a link, wherever it stands.
  const addressLine = lineCounter(html);
  for (const { index, text } of comments) {
    if (!OUTLOOK_PART.test(text)) continue;
    for (const found of text.matchAll(TEXT_URLS)) {
      const [address] = textUrls(found[0]);
      const host = hostOf(address);
      if (
        host !== null &&
        !isUnder(host, [
          ...EMAIL_IMAGE_HOSTS,
          ...EMAIL_FONT_HOSTS,
          ...NAME_SPACE_HOSTS,
        ]) &&
        !findings.some(({ message }) => message.includes(`(${host})`))
      ) {
        line = addressLine(index + found.index);
        add(linkProblem(address, context));
      }
    }
  }
  line = null;
  for (const root of context.meetingHosts) {
    if (mentionsHost(decoded, root)) add(MESSAGES.meeting);
  }
  for (const root of PREVIEW_HOSTS) {
    if (mentionsHost(decoded, root)) add(MESSAGES.preview);
  }
  const visible = visibleText(html);
  for (const url of textUrls(visible)) add(linkProblem(url, context));
  if (!context.own && GREETING.test(visible) && !FNAME_TAG.test(html)) {
    add(MESSAGES.greeting);
  }
  return findings;
}

// ── Emails the owner wrote (W4) ──────────────────────────────────────────

/** The pages the webinar's emails lead to. They never change. */
export type EmailLinks = {
  readonly join: string;
  readonly calendar: string;
  readonly replay: string;
  readonly offer: string;
};

export function emailLinks(event: WebinarEvent): EmailLinks {
  return {
    join: `${EMAIL_LINK_ORIGIN}${JOIN_PATH}`,
    calendar: `${EMAIL_LINK_ORIGIN}${CALENDAR_PATH}`,
    replay: `${EMAIL_LINK_ORIGIN}${REPLAY_PATH}`,
    offer: `${EMAIL_LINK_ORIGIN}${event.offer.href}`,
  };
}

/**
 * The link each email exists for: without it the email cannot do its job, and
 * the owner most likely chose another email's file.
 */
const MAIN_LINK: Readonly<Record<EmailId, keyof EmailLinks>> = {
  "01": "join",
  "02": "join",
  "03": "join",
  "04": "join",
  "05": "replay",
  "06": "offer",
  "07": "offer",
};

/** True when a reader sees words in this text: more than blanks and tags. */
function showsWords(text: string): boolean {
  return SEEN_CHARACTER.test(
    decodeEntities(text.replace(MERGE_TAG, "").replace(BLANK_ENTITY, "")),
  );
}

/**
 * True when an element's own tag hides it: in a browser, or (`outlook`) in
 * Outlook for Windows, which has mso-hide and doesn't know the word "hidden"
 * (builders put it on a link of their own around Outlook's button).
 */
function hidesItself(
  attributes: MarkupTag["attributes"],
  outlook: boolean,
): boolean {
  if (!outlook && attributes.some(({ name }) => name === "hidden")) return true;
  const style = attributes.find(({ name }) => name === "style")?.value ?? "";
  // The last rule for a property counts, unless an !important one stands.
  const rules = new Map<string, string>();
  const read = withoutEscapes(withoutComments(decodeEntities(style)));
  for (const rule of read.toLowerCase().split(";")) {
    const [name, ...rest] = rule.split(":");
    const value = rest.join(":").replace(/\s+/g, "");
    const before = rules.get(name.trim()) ?? "";
    if (!before.endsWith("!important") || value.endsWith("!important")) {
      rules.set(name.trim(), value);
    }
  }
  const is = (property: string, ...values: readonly string[]) =>
    values.includes((rules.get(property) ?? "").replace("!important", ""));
  return (
    is("display", "none") ||
    is("visibility", "hidden", "collapse") ||
    (outlook && is("mso-hide", "all"))
  );
}

/**
 * The address of every link a reader can click, as it is written: an <a> with
 * words or a picture in it, where no tag hides it or what it stands in.
 * Comments (Outlook's parts) don't count. Mailchimp reads its merge tags in
 * the address before any entity is decoded, and a browser follows a link's
 * first href. With `outlook`, as Outlook for Windows shows the email
 * (asOutlook): the buttons drawn for it (VML) are links too.
 */
function clickableLinks(html: string, outlook = false): string[] {
  const { tags, ends, comments } = readMarkup(html, true);
  const endTags = new Set(ends);
  const links: string[] = [];
  /** The open link, and whether there is anything in it to click. */
  let link: { readonly href: string; shows: boolean } | null = null;
  /** The element that hides what follows, and how many of its kind are open. */
  let hidden: { readonly element: string; open: number } | null = null;
  let from = 0;
  const pieces = [
    ...tags,
    ...ends,
    ...comments.map(({ index, text }) => ({
      index,
      end: index + text.length,
      element: "!--",
      attributes: [],
    })),
  ].sort((a, b) => a.index - b.index);
  for (const piece of pieces) {
    const { element, attributes } = piece;
    if (link && !hidden && showsWords(html.slice(from, piece.index))) {
      link.shows = true;
    }
    from = piece.end;
    // Links never stand in one another: any <a> or </a> ends the one before.
    if (element === "a") {
      if (link?.shows) links.push(link.href);
      link = null;
    }
    if (endTags.has(piece)) {
      if (hidden?.element === element) hidden.open -= 1;
      if (hidden?.open === 0) hidden = null;
      continue;
    }
    if (hidden) {
      if (hidden.element === element) hidden.open += 1;
      continue;
    }
    if (hidesItself(attributes, outlook)) {
      if (!EMPTY_ELEMENTS.has(element)) hidden = { element, open: 1 };
      continue;
    }
    const href = attributes.find(({ name }) => name === "href")?.value.trim();
    if (element === "a" && href !== undefined) link = { href, shows: false };
    if (element === "img" && link) link.shows = true;
    if (outlook && element.startsWith("v:") && href) links.push(href);
  }
  return links;
}

/**
 * The email as Outlook for Windows reads it: the parts meant for it stand
 * open, and those it leaves out (<!--[if !mso]><!--> … <!--<![endif]-->) are
 * gone.
 */
function asOutlook(html: string): string {
  let inPart = false;
  let shown = true;
  return html
    .split(OUTLOOK_EDGE)
    .map((piece, index) => {
      if (index % 2 === 0) {
        // At a part's end, "<!--" only starts the mark that ends it.
        const part = inPart ? piece.replace(/<!--\s*$/, "") : piece;
        return shown ? part : "";
      }
      const condition = /\[if\b([^\]]*)\]/i.exec(piece)?.[1];
      inPart = condition !== undefined;
      shown =
        condition === undefined ||
        (/\b(?:mso|vml)\b/i.test(condition) && !/!|\blte?\b/i.test(condition));
      return "";
    })
    .join("");
}

/** True when a link opens the page `target` (a query such as utm_… aside). */
function leadsTo(link: string, target: string): boolean {
  try {
    const url = new URL(link);
    const wanted = new URL(target);
    const path = (value: string) => value.replace(/\/+$/, "");
    return (
      url.origin === wanted.origin &&
      path(url.pathname) === path(wanted.pathname)
    );
  } catch {
    return false;
  }
}

/** A whole Mailchimp merge tag, such as *|FNAME|* or *|IF:FNAME|*. */
const MERGE_TAG = /\*\|([^|\r\n]{1,200})\|\*/g;

/**
 * True when every Mailchimp tag in the text is whole: "*|", its name on one
 * line and without HTML, then "|*". Mailchimp shows any other as it stands.
 */
function mergeTagsWhole(text: string): boolean {
  const rest = text.replace(MERGE_TAG, (tag: string, name: string) =>
    /<[/!a-z]/i.test(name) ? tag : " ",
  );
  return !/\*\||\|\*/.test(rest);
}

/** A tag that starts a condition (1, and what it asks: 2), splits or ends it. */
const CONDITION_TAG =
  /^(?:(IF|IFNOT|ELSEIF|INTERESTED):(.*)|(ELSE)(?::.*)?|END:(IF|INTERESTED))$/i;

/** The two kinds of condition: *|IF:…|* (or IFNOT) and *|INTERESTED:…|*. */
type ConditionKind = "IF" | "INTERESTED";

/**
 * Holds only on the email's page at Mailchimp: never for a reader who gets it
 * by email.
 */
const ARCHIVE_PAGE = "IF:ARCHIVE_PAGE";

/** What a condition tag asks about the reader, or null for ELSE and an end. */
function conditionIn(part: RegExpExecArray): string | null {
  if (part[2] === undefined) return null;
  const kind = part[1].toUpperCase() === "INTERESTED" ? "INTERESTED" : "IF";
  return `${kind}:${part[2].trim().toUpperCase()}`;
}

/**
 * The text one reader gets, with Mailchimp's conditions applied: `holds` says
 * whether one holds for this reader (null: leave out every part of it). Or the
 * kind of condition that isn't complete: each needs its own end after it, and
 * no ELSE or end stands outside one. Mailchimp could leave out everything
 * after a condition that never ends.
 */
function readerCopy(
  text: string,
  holds: (condition: string) => boolean | null,
): { readonly copy: string } | { readonly incomplete: ConditionKind } {
  const open: {
    readonly kind: ConditionKind;
    /** Whether the reader gets the words around this condition. */
    readonly shown: boolean;
    /** Whether one of its parts was this reader's already. */
    met: boolean;
  }[] = [];
  let shown = true;
  let from = 0;
  let copy = "";
  for (const tag of text.matchAll(MERGE_TAG)) {
    const part = CONDITION_TAG.exec(tag[1]);
    if (part === null) continue;
    if (shown) copy += text.slice(from, tag.index);
    from = tag.index + tag[0].length;
    const inner = open[open.length - 1];
    const word = (part[1] ?? part[3] ?? "").toUpperCase();
    const asked = conditionIn(part);
    const answer =
      asked === null ? true : asked === ARCHIVE_PAGE ? false : holds(asked);
    if (word === "ELSE" || word === "ELSEIF") {
      if (!inner) return { incomplete: "IF" };
      shown = inner.shown && !inner.met && answer === true;
      inner.met ||= answer !== false;
    } else if (word !== "") {
      const met = answer === null ? null : answer !== (word === "IFNOT");
      open.push({
        kind: word === "INTERESTED" ? "INTERESTED" : "IF",
        shown,
        met: met !== false,
      });
      shown = shown && met === true;
    } else {
      const ends = part[4].toUpperCase() === "IF" ? "IF" : "INTERESTED";
      if (inner?.kind !== ends) return { incomplete: ends };
      shown = inner.shown;
      open.pop();
    }
  }
  const left = open.pop();
  return left ? { incomplete: left.kind } : { copy: copy + text.slice(from) };
}

/** With more conditions than this, the links must stand outside them all. */
const MAX_CONDITIONS = 6;

/**
 * The text as each kind of reader gets it, one for every mix of conditions
 * that hold and don't (empty when a condition isn't complete).
 */
function readerCopies(text: string): string[] {
  const asked = new Set<string>();
  for (const [, tag] of text.matchAll(MERGE_TAG)) {
    const part = CONDITION_TAG.exec(tag);
    const condition = part && conditionIn(part);
    if (condition && condition !== ARCHIVE_PAGE) asked.add(condition);
  }
  const conditions = [...asked];
  const many = conditions.length > MAX_CONDITIONS;
  const readers = many ? 1 : 2 ** conditions.length;
  return Array.from({ length: readers }, (_, reader) =>
    readerCopy(text, (condition) =>
      many ? null : ((reader >> conditions.indexOf(condition)) & 1) === 1,
    ),
  ).flatMap((read) => ("copy" in read ? [read.copy] : []));
}

/** The words about a condition that isn't complete, or null. */
function conditionProblem(text: string): string | null {
  const read = readerCopy(text, () => true);
  return "incomplete" in read
    ? fillWords(OWN_EMAIL_TEXT.condition, { kind: read.incomplete })
    : null;
}

/**
 * What is wrong with a subject line the owner wrote, in the owner's words:
 * Mailchimp reads its tags and conditions there as it does in the HTML.
 */
export function ownSubjectProblems(subject: string): string[] {
  const condition = conditionProblem(subject);
  return [
    ...(mergeTagsWhole(subject) ? [] : [OWN_EMAIL_TEXT.mergeTag]),
    ...(condition === null ? [] : [condition]),
  ];
}

/** How many places one message names; the rest are "and more". */
const MAX_LINES = 5;

/** " (line 12)", " (lines 3, 8 and 12)", or "" when no line is known. */
function whereWords(lines: readonly number[]): string {
  if (lines.length === 0) return "";
  if (lines.length === 1) return ` (line ${lines[0]})`;
  const named = lines.slice(0, MAX_LINES).map(String);
  if (lines.length > MAX_LINES) named.push("more");
  return ` (lines ${wordList(named)})`;
}

/**
 * What is wrong with an email the owner wrote, in the owner's words (empty
 * when nothing is): it must be a whole email with the unsubscribe link and the
 * one link the email exists for, both there to click for every reader whatever
 * its Mailchimp conditions say, and the second in Outlook's own button too;
 * hold no placeholder, broken letter or Mailchimp tag or condition left open;
 * and keep every rule emailContentProblems has for links, pictures and
 * addresses.
 * So an own email can only lead where the standard one does: to this site's
 * pages and Mailchimp's own links. Messages name hosts at most, never an
 * address taken from the email.
 */
export function ownEmailProblems(
  id: EmailId,
  html: string,
  event: WebinarEvent,
): string[] {
  const words = OWN_EMAIL_TEXT;
  const problems: string[] = [];
  const add = (message: string) => {
    if (!problems.includes(message)) problems.push(message);
  };
  if (
    !/<body[\s>]/i.test(html) ||
    !/<\/body\s*>/i.test(html) ||
    !/<\/html\s*>/i.test(html)
  ) {
    // Part of an email would only repeat this in other words.
    return [words.notWhole];
  }
  if (html.includes("\ufffd")) add(words.broken);
  if (html.includes("{{")) add(words.placeholder);
  const visible = visibleText(html);
  if (PENDING_WORDS.test(visible) || PENDING.test(visible)) add(words.pending);
  const site = emailLinks(event);
  const exactly = (link: string) => `${link}, with nothing after it`;
  const places = new Map<string, Set<number>>();
  for (const { message, line } of contentFindings(html, {
    ...linkContext(campaignFor(event), null),
    joinHint: exactly(site.join),
    calendarHint: exactly(site.calendar),
    own: true,
  })) {
    const lines = places.get(message) ?? new Set();
    if (line !== null) lines.add(line);
    places.set(message, lines);
  }
  for (const [problem, lines] of places) {
    const text = /^(?:an image|a style image)\b/.test(problem)
      ? words.picture
      : words.rule;
    const where = whereWords([...lines].sort((a, b) => a - b));
    add(fillWords(text, { where, problem }));
  }
  // Mailchimp reads its tags in the HTML as written, wherever they stand.
  if (![visible, html].every(mergeTagsWhole)) add(words.mergeTag);
  const condition = conditionProblem(html);
  if (condition !== null) add(condition);
  const main = site[MAIN_LINK[id]];
  const toMain = (link: string) => leadsTo(decodeEntities(link).trim(), main);
  const linksFor = (copy: string) => {
    const links = clickableLinks(copy);
    const inOutlook = clickableLinks(asOutlook(copy), true);
    const found = links.filter(toMain).length;
    const there = inOutlook.filter(toMain).length;
    // The links only Outlook has that open another page.
    const others = links.filter((link) => !toMain(link));
    const astray = inOutlook.filter((link) => {
      const same = others.indexOf(link);
      if (same >= 0) others.splice(same, 1);
      return same < 0 && !toMain(link);
    });
    return {
      unsubscribe: links.some((link) => /^\*\|UNSUB\|\*$/i.test(link)),
      main: found,
      // Outlook needs the button too, and each one drawn for it must open the
      // same page. It may have fewer: a second one that only phones show.
      outlook: there >= found || (there > 0 && astray.length === 0),
    };
  };
  const all = linksFor(html);
  const readers = readerCopies(html).map(linksFor);
  if (!all.unsubscribe) add(words.noUnsubscribe);
  if (all.main === 0) add(fillWords(words.mainLink, { url: main }));
  if (
    readers.some(
      (links) =>
        (all.unsubscribe && !links.unsubscribe) ||
        (all.main > 0 && links.main === 0),
    )
  ) {
    add(words.hiddenLink);
  } else if (readers.some((links) => !links.outlook)) {
    add(fillWords(words.outlookLink, { url: main }));
  }
  return problems;
}

/** A link's whole tag, quoted values included. */
const LINK_TAG = /<(?:a|area)\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi;
/** The name of a target attribute other than target="_blank". */
const OTHER_TARGET =
  /(?<=[\s/"'])target(?=[\s=/>])(?!\s*=\s*["']?_blank["'\s/>])/gi;

/**
 * The copy of an email the manager's preview shows in its frame. The frame
 * lets nothing open a new tab, so with this every link does nothing, instead
 * of opening inside the frame: one with another target of its own (such as
 * "_self") loses it here.
 */
export function framedEmail(html: string): string {
  return html
    .replace(LINK_TAG, (tag) => tag.replace(OTHER_TARGET, "data-target"))
    .replace(
      /<head\b[^>]*>|(?=<body[\s>])/i,
      (tag) => `${tag}<base target="_blank">`,
    );
}

/**
 * Two or more of the invisible characters an email puts after its preview
 * line, so that no words of the email itself follow it in the inbox.
 */
const PREVIEW_FILLER =
  /(?:\s*(?:&zwnj;|&shy;|\u00ad|\u034f|\u2007|\u200b|\u200c|\u2060|\ufeff)){2}/;
const PREVIEW_LENGTH = 150;

/**
 * The line an inbox shows after the subject of an email the owner wrote: the
 * first words of the email, which are its hidden preview line when it has one.
 * For the manager's preview only.
 */
function ownPreviewLine(html: string): string {
  const text = visibleText(html);
  const filler = PREVIEW_FILLER.exec(text);
  const line = (filler ? text.slice(0, filler.index) : text).trim();
  return line.length > PREVIEW_LENGTH
    ? `${line.slice(0, PREVIEW_LENGTH).trimEnd()}…`
    : line;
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
 * checks each one. An email in `own` (W4: the owner's, from the same draft)
 * replaces the standard one: its HTML, its subject, or both. Either every
 * email renders cleanly, or the answer lists the problems and holds no email.
 * The rendered words do not depend on `now`; it is taken so every caller
 * passes the same clock.
 */
export function renderEmails(
  event: WebinarEvent,
  settings: Env,
  now: Date,
  own: OwnEmails = {},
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
    SUBHEADLINE: event.page.subheadline.trim() !== "",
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
    const mine = own[email.id];
    const ownHtml = mine?.html ?? "";
    const html = ownHtml || result.html;
    const subject = mine?.subject || result.subject;
    const preview = ownHtml ? ownPreviewLine(ownHtml) : result.preview;
    for (const problem of ownSubjectProblems(mine?.subject ?? "")) {
      addProblem(`${label}: ${problem}`);
    }
    if (ownHtml) {
      for (const problem of ownEmailProblems(email.id, ownHtml, event)) {
        addProblem(`${label}: ${problem}`);
      }
    } else {
      for (const problem of emailContentProblems(
        html,
        linkContext(definition, null),
      )) {
        addProblem(`${label}: ${problem}`);
      }
      const words = [visibleText(html), subject, preview].join("\n");
      if (PENDING_WORDS.test(words) || PENDING.test(words)) {
        addProblem(
          `${label}: the words still hold a "[... pending ...]" placeholder (the webinar's words or the template)`,
        );
      }
    }
    emails.push({
      id: email.id,
      name: EMAIL_NAMES[email.id],
      subject,
      preview,
      html,
      kind: email.kind === "flow" ? "journey" : "campaign",
      segment: segmentOf(email),
      sendAt: email.sendAt,
      heldForReplay: email.holdUntilReplay && campaign.replayUrl === null,
    });
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, emails };
}
