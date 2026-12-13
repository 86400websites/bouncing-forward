#!/usr/bin/env node
/**
 * Copies this website's webinar system (the webinar page and its form, the
 * joining link, the calendar file, the replay page, the private report and
 * the Webinar Manager with its emails) into another Next.js website, and
 * puts that website's name, addresses, sender, offer and time zone in place
 * of Bouncing Forward's.
 *
 * Every step before and after it is in docs/WEBINAR-SYSTEM-COPY-GUIDE.md.
 *
 *   node scripts/copy-webinar-system.mjs --example
 *       prints an example of the settings file
 *   node scripts/copy-webinar-system.mjs --to <website's folder> --check
 *       says what it would copy and what the website still needs; writes nothing
 *   node scripts/copy-webinar-system.mjs --to <website's folder>
 *       copies; refuses when a file in the way says something else
 *   node scripts/copy-webinar-system.mjs --to <website's folder> --update
 *       the same for a website that already has the system: its webinar files
 *       become the newest ones
 *
 * The settings file is docs/webinar-site.json in that website; --site names
 * another one. It holds no secret.
 *
 * The copy brings its own small helpers (the buttons, the fade-in, the list
 * of trusted addresses), so it changes no file the website already has and
 * needs none of them to match. It does not install packages, set anything up
 * in Supabase, Upstash, Mailchimp, Zoom, Stripe or Vercel, or write the
 * webinar's words: the guide has those steps. It reads this repository and
 * the one folder named, and sends nothing anywhere.
 *
 * Plain Node (20 or later), no packages. Exit codes: 0 done, 1 refused,
 * 2 wrong usage.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const EMAIL_FOLDER = "docs/content/webinar-emails";

/** Every file in these folders is part of the system. */
const FOLDERS = [
  "src/app/api/conversation",
  "src/app/conversation",
  "src/app/report",
  "src/lib/webinar-campaign",
  EMAIL_FOLDER,
];
/** But not this one: it is about Bouncing Forward's own work with them. */
const NOT_COPIED = new Set([`${EMAIL_FOLDER}/README.md`]);
/** Copied exactly as they are. */
const AS_THEY_ARE = [
  "supabase/sql/003_webinar_report.up.sql",
  "supabase/sql/003_webinar_report.down.sql",
  "supabase/sql/004_webinar_manager.up.sql",
  "supabase/sql/004_webinar_manager.down.sql",
  "docs/WEBINAR-SYSTEM-COPY-GUIDE.md",
];
const GENERATOR = "scripts/generate-email-templates.mjs";

/** The system's shared helpers, and where the copy keeps its own. */
const OWN_HELPERS = {
  "@/lib/site": "@/lib/webinar-campaign/site",
  "@/lib/utils": "@/lib/webinar-campaign/cn",
  "@/lib/request-origin": "@/lib/webinar-campaign/request-origin",
  "@/components/motion/primitives": "@/components/webinar/motion",
  "@/components/site/begin-your-crossing": "@/components/webinar/buttons",
};

/** Packages the copied files import, besides next and react. */
export const PACKAGES = [
  "clsx",
  "tailwind-merge",
  "lucide-react",
  "framer-motion",
];

/** Tailwind colours the copied pages use (bg-…, text-…, border-…). */
export const COLOURS = [
  "background",
  "foreground",
  "card",
  "primary",
  "primary-foreground",
  "muted",
  "muted-foreground",
  "border",
  "input",
  "ring",
  "destructive",
  "destructive-foreground",
  "brand-primary-hover",
  "brand-accent",
  "brand-accent-text",
];

/** The standard emails' colours, by the name the settings file uses. */
const EMAIL_COLOURS = {
  dark: "#0d2741",
  accent: "#0ca7df",
  link: "#067ca8",
  soft: "#edf6fa",
  softBorder: "#d2e7f0",
};

// ── The settings file ─────────────────────────────────────────────────────

export const EXAMPLE = {
  name: "Quiet Hour",
  tagline: "One hour for what matters.",
  address: "https://www.quiet-hour.example",
  otherHosts: ["quiet-hour.example", "quiet-hour.vercel.app"],
  replyTo: "hello@quiet-hour.example",
  logoUrl: "https://mcusercontent.com/0123456789abcdef/images/logo.png",
  emailColours: {
    dark: "#1f2933",
    accent: "#d97706",
    link: "#b45309",
    soft: "#fffbeb",
    softBorder: "#fde68a",
  },
  offerPage: "/course",
  offerName: "Evening Course",
  buyerTag: "customer",
  host: "Jane Example",
  timeZone: "Asia/Qatar",
  timeZoneLabel: "Doha time",
  secondTimeZone: "Asia/Kolkata",
  secondTimeZoneLabel: "India time",
  newsletter: true,
};
// Two may be left out: "emailColours" (the emails then keep Bouncing
// Forward's colours) and "newsletter" (then true).

const HOST =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const HEX = /^#[0-9a-f]{6}$/i;

function isZone(name) {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: name });
    return /^[A-Za-z_]+\/[A-Za-z_/+-]+$/.test(name) || name === "UTC";
  } catch {
    return false;
  }
}

/** The settings file's problems, in plain words (empty when there are none). */
export function siteProblems(site) {
  if (site === null || typeof site !== "object" || Array.isArray(site)) {
    return ["the settings file must hold one object, like the example"];
  }
  const problems = [];
  for (const key of Object.keys(site)) {
    if (!(key in EXAMPLE)) problems.push(`"${key}" is not a setting`);
  }
  const text = (key, test, rule) => {
    const value = site[key];
    if (typeof value !== "string" || value.trim() !== value || !test(value)) {
      const quote = typeof value === "string" && /["']/.test(value);
      problems.push(
        `"${key}" must be ${rule}${quote ? " (write an apostrophe as ’, and leave quotation marks out)" : ""}`,
      );
    }
  };
  // These become part of code and of emails, so nothing that could end a
  // string or open a tag.
  const plain = (value) =>
    value.length > 0 &&
    value.length <= 80 &&
    !/["'`\\<>{}$\n\r]/.test(value) &&
    !/&(?:#|[a-z]+;)/i.test(value);
  text("name", plain, "the website's name");
  text("tagline", plain, "the short line at the top of every email");
  text("host", plain, "the name of the person who hosts the webinars");
  text("offerName", plain, "what the offer is called, like Evening Course");
  text("timeZoneLabel", plain, "a short name for the time zone");
  text("secondTimeZoneLabel", plain, "a short name for the second time zone");
  text(
    "address",
    (value) => {
      try {
        const url = new URL(value);
        return (
          url.protocol === "https:" &&
          url.origin === value &&
          HOST.test(url.hostname) &&
          // The emails refuse it: there it is a Preview's address.
          !url.hostname.endsWith(".vercel.app")
        );
      } catch {
        return false;
      }
    },
    "the live address at a domain of the website's own, like https://www.example.com (no slash at the end, and not a vercel.app address)",
  );
  if (
    !Array.isArray(site.otherHosts) ||
    site.otherHosts.some((host) => typeof host !== "string" || !HOST.test(host))
  ) {
    problems.push(
      '"otherHosts" must be a list of the other addresses the site answers at, without https://, like ["example.com", "example.vercel.app"]',
    );
  }
  text(
    "replyTo",
    (value) =>
      /^[A-Za-z0-9._+-]+@[^@\s]+$/.test(value) &&
      HOST.test(value.split("@")[1]),
    "the address the emails come from, like hello@example.com",
  );
  text(
    "logoUrl",
    (value) =>
      !/[\s"'<>\\]/.test(value) &&
      (/^https:\/\/mcusercontent\.com\/.+$/.test(value) ||
        (typeof site.address === "string" &&
          value.startsWith(`${site.address}/`))),
    "the logo's address in Mailchimp (https://mcusercontent.com/…) or on the website itself",
  );
  text(
    "offerPage",
    // In an email, a page called "join" counts as the joining link.
    (value) =>
      /^\/[a-z0-9][a-z0-9/-]*$/.test(value) && !/\/join(?:\/|$)/.test(value),
    "a page of the website, like /course (not /join, which the emails keep for the joining link)",
  );
  text(
    "buyerTag",
    // The system's own tags all start with "webinar".
    (value) =>
      /^[a-z0-9][a-z0-9-]{1,49}$/.test(value) && !/^webinar/.test(value),
    "the Mailchimp tag that buyers get (small letters, digits and dashes, not starting with “webinar”)",
  );
  for (const key of ["timeZone", "secondTimeZone"]) {
    text(key, isZone, "a time zone's full name, like Asia/Qatar");
  }
  const colours = site.emailColours;
  if (colours !== undefined) {
    if (
      colours === null ||
      typeof colours !== "object" ||
      Object.keys(colours).some(
        (key) => !(key in EMAIL_COLOURS) || !HEX.test(String(colours[key])),
      )
    ) {
      problems.push(
        `"emailColours" may hold ${Object.keys(EMAIL_COLOURS).join(", ")}, each like #1f2933`,
      );
    }
  }
  if (site.newsletter !== undefined && typeof site.newsletter !== "boolean") {
    problems.push(
      '"newsletter" must be true or false, without quotation marks: whether people who sign up also get this website’s newsletter',
    );
  }
  return problems;
}

/** "quiet-hour": the name in file names and in the Upstash keys. */
function slugOf(site) {
  return (
    site.name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "webinar"
  );
}

// ── Putting the website's values in place ─────────────────────────────────

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Stands on both sides of a value that is the website's own already. */
const OWN = "\u0001";

/** A name after "the": "The Harbour Guide" becomes "Harbour Guide" there. */
const bare = (name) => name.replace(/^the\s+/i, "");

/**
 * Every one of Bouncing Forward's values in one pass, longest first, so a
 * value put in place is never read again as one to replace. A value between
 * two OWN marks only loses its marks: a website in India keeps its own time
 * zone, though that one is Bouncing Forward's second. In an email's HTML, "&"
 * is written as HTML wants it.
 */
function rebrander(site) {
  const live = new URL(site.address).hostname;
  const slug = slugOf(site);
  const literal = new Map([
    [
      "https://mcusercontent.com/44c6260e44554e7b992e09185/images/4c84196e-9e0d-480b-4061-8659c2397b6a.png",
      site.logoUrl,
    ],
    ["info@bouncing-forward.com", site.replyTo],
    ["www.bouncing-forward.com", live],
    ["bouncing-forward.com", live.replace(/^www\./, "")],
    ["From Here Forward.", site.tagline],
    ["Bouncing Forward", site.name],
    ["bouncing-forward", slug],
    ["bf:wbn", `${slug}:wbn`],
    ["BF-Webinar", "Webinar-10"],
    ["/premium", site.offerPage],
    ["Book Package", site.offerName],
    ["Africa/Johannesburg", site.timeZone],
    ["Asia/Kolkata", site.secondTimeZone],
    ["SAST (South Africa)", site.timeZoneLabel],
  ]);
  const words = new Map([
    // No "a" before a name: it would be wrong for "The Quiet Hour".
    ["a Bouncing Forward webinar", `a webinar by ${site.name}`],
    ["the Bouncing Forward", `the ${bare(site.name)}`],
    ["the Book Package", `the ${bare(site.offerName)}`],
    ["premium", site.buyerTag],
    ["SAST", site.timeZoneLabel],
    ["IST", site.secondTimeZoneLabel],
    ["the BF", "the site’s"],
    ["BF's", "this site’s"],
    ["BF", "site"],
  ]);
  const pattern = new RegExp(
    [
      `${OWN}[^${OWN}]*${OWN}`,
      ...[...literal.keys()]
        .sort((a, b) => b.length - a.length)
        .map(escapeRegExp),
      ...[...words.keys()]
        .sort((a, b) => b.length - a.length)
        .map((word) => `\\b${escapeRegExp(word)}\\b`),
    ].join("|"),
    "g",
  );
  return (text, { html = false } = {}) =>
    text.replace(pattern, (found) => {
      if (found.startsWith(OWN)) return found.slice(1, -1);
      const value = literal.get(found) ?? words.get(found);
      return html ? value.replaceAll("&", "&amp;") : value;
    });
}

/** One exact change; the text must be there exactly once. */
function change(path, text, from, to) {
  const count = text.split(from).length - 1;
  if (count !== 1) {
    throw new Error(
      `${path}: expected this text once and found it ${count} times, so this tool no longer fits the code and needs an update:\n${from}`,
    );
  }
  return text.replace(from, () => to);
}

/** The text from `start` up to `end` (or the end of the file). */
function part(path, text, start, end) {
  const from = text.indexOf(start);
  const to = end === null ? text.length : text.indexOf(end, from);
  if (from < 0 || to < 0) {
    throw new Error(`${path}: "${start}" is not where this tool expects it`);
  }
  return text.slice(from, to);
}

/** One of the website's own values as code, which rebrander() leaves alone. */
const quoted = (value) => `${OWN}${JSON.stringify(value)}${OWN}`;

/**
 * The words a first webinar starts from: plainly unfinished, and not
 * approved, so this file alone can never put a page online.
 */
function starterEvent(site) {
  return `export const EVENT: WebinarEvent = {
  // Only the words a first webinar in the Webinar Manager starts from: write
  // the real ones there. Not approved, so this file alone shows no page.
  approved: false,
  id: "webinar-2026-12-04",
  durationMinutes: 60,
  meetingMode: "join",
  sessions: [{ id: "main", time: "0800" }],
  page: {
    eyebrow: ${quoted(`Free live webinar · ${site.name}`)},
    headline: "Write your headline here",
    subheadline: "",
    host: ${quoted(site.host)},
    hostLine: ${quoted(`Hosted by ${site.host}`)},
    getHeading: "What you’ll get",
    get: [],
    coverHeading: "What we’ll cover",
    cover: [],
    formHeading: "Save your free seat",
    submit: "Save my free seat",
    closingHeading: "",
    closingBody: "",
  },
  offer: {
    heading: "Write your offer’s heading here",
    body: "Write what your offer is here, and its price.",
    cta: ${quoted(`See the ${bare(site.offerName)} →`)},
    href: ${quoted(site.offerPage)},
  },
};
`;
}

/**
 * The time zone's offset at a date, worked out from the zone's own rules, in
 * place of South Africa's fixed +02:00: right on both sides of a clock change.
 */
function zoneFile(site) {
  return `import { zonedTimeToInstant } from "./timing";

/** The webinars' own time zone. */
export const WEBINAR_ZONE = ${quoted(site.timeZone)};

/**
 * "+03:00": the zone's offset on a date ("YYYY-MM-DD") at a time ("HH:MM")
 * there, with summer time when it applies. Browser-safe.
 */
export function zoneOffset(date: string, time: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Not a date: the caller's own check refuses the whole value.
  if (!Number.isFinite(wall)) return "+00:00";
  const instant = zonedTimeToInstant(
    { year, month, day, hour, minute, second: 0 },
    WEBINAR_ZONE,
  );
  const minutes = Math.round((wall - instant.getTime()) / 60_000);
  const size = Math.abs(minutes);
  const pad = (value: number) => String(Math.floor(value)).padStart(2, "0");
  return \`\${minutes < 0 ? "-" : "+"}\${pad(size / 60)}:\${pad(size % 60)}\`;
}
`;
}

const IMPORT_ZONE = 'import { zoneOffset } from "./zone-offset";\n';

/** What the manager says: there, and in the copy. */
const FIRST_WEBINAR = [
  [
    "There’s no webinar here yet. Bring in the current webinar: its date, time, links, offer and words are copied from the site as it is now. Nothing goes live until you publish.",
    "There’s no webinar here yet. Start the first one in section 6. Nothing goes live until you publish.",
  ],
  [
    "Pick the date and start time. The words are copied from the site’s current webinar. Nothing goes live until you publish it.",
    "Pick the date and start time, and paste the Zoom link. Its words are only examples: write your own in section 3. Nothing goes live until you publish it.",
  ],
  [
    "Leave it empty only if the site already has a Zoom link. You can change it later in Details.",
    "The meeting’s Zoom joining link (it has /j/ in it). You can change it later in Details.",
  ],
  // The checkout can be another one, and the operations tool isn't copied.
  ["Create the same code in Stripe:", "Create the same code in your checkout:"],
  [
    "so prepare and schedule the emails with the operations tool for now.",
    "so the emails can’t be prepared yet.",
  ],
];

/** The first comment of the copied event.ts: nobody edits that file there. */
const EVENT_NOTE = `/**
 * Only what a first webinar starts from. Every webinar is made and changed in
 * the Webinar Manager (/report/webinar), never in this file.
 */

`;

/** The changes one file needs besides the website's values. */
const EDITS = {
  "src/lib/webinar-campaign/event.ts": (path, text, site) => {
    const types = part(
      path,
      text,
      "export type EventSession = {",
      "export const EVENT: WebinarEvent = {",
    );
    return EVENT_NOTE + types + starterEvent(site);
  },
  "src/lib/webinar-campaign/campaign.ts": (path, text) => {
    const out = change(
      path,
      text,
      `${part(path, text, "export const RETIRED_TAGS", "];\n")}];\n`,
      "export const RETIRED_TAGS: readonly string[] = [];\n",
    );
    // Read by Bouncing Forward's operations tool only, which isn't copied.
    return change(
      path,
      out,
      'broadConsentTags: ["newsletter", "full-assessment", "premium"]',
      "broadConsentTags: []",
    );
  },
  // Without a newsletter the form promises none.
  "src/lib/webinar-campaign/copy.ts": (path, text, site) =>
    site.newsletter === false
      ? change(
          path,
          text,
          '    newsletter:\n      "You’ll also receive our occasional newsletter. Unsubscribe anytime.",\n',
          '    newsletter: "We’ll email you about this webinar. Unsubscribe anytime.",\n',
        )
      : text,
  // /webinar is an old page of Bouncing Forward's; here it may be the offer's.
  "src/lib/webinar-campaign/email-render.ts": (path, text) =>
    change(
      path,
      text,
      `  if (!context.own && /^\\/webinar(?:\\/|$)/.test(path)) {
    return "a link to the ended October page (/webinar)";
  }
`,
      "",
    ),
  "src/lib/webinar-campaign/manager-model.ts": (path, text) => {
    let out = change(
      path,
      text,
      '/** SAST: South Africa keeps no daylight saving, so it is always UTC+2. */\nconst SAST_OFFSET = "+02:00";\n',
      "",
    );
    out = change(path, out, "${SAST_OFFSET}", "${zoneOffset(date, time)}");
    return change(
      path,
      out,
      'from "./timing";\n',
      `from "./timing";\n${IMPORT_ZONE}`,
    );
  },
  "src/lib/webinar-campaign/manager.ts": (path, text) => {
    let out = change(
      path,
      text,
      "parseOffsetDateTime(`${date}T${time}:00+02:00`)",
      "parseOffsetDateTime(\n    `${date}T${time}:00${zoneOffset(date, time)}`,\n  )",
    );
    out = change(
      path,
      out,
      "  if (own) return parseOffsetDateTime(`${own}:00+02:00`) ?? email.sendAt;\n",
      "  if (own) {\n    const offset = zoneOffset(own.slice(0, 10), own.slice(11));\n    return parseOffsetDateTime(`${own}:00${offset}`) ?? email.sendAt;\n  }\n",
    );
    return change(
      path,
      out,
      'from "./timing";\n',
      `from "./timing";\n${IMPORT_ZONE}`,
    );
  },
  // An empty manager offers to bring in the webinar the site already has.
  // A website that gets the system has none, so its first one starts in
  // section 6 like every other.
  "src/lib/webinar-campaign/manager-copy.ts": (path, text) =>
    FIRST_WEBINAR.reduce(
      (out, [from, to]) => change(path, out, from, to),
      text,
    ),
  "src/app/report/webinar/page.tsx": (path, text) => {
    let out = change(
      path,
      text,
      "          <BringInForm action={startNewWebinar} source={SITE_SOURCE} />\n          <p className={HINT}>{MANAGER_COPY.start.or}</p>\n",
      "",
    );
    out = change(
      path,
      out,
      'import { BringInForm, NewWebinarForm } from "./new-webinar-form";\n',
      'import { NewWebinarForm } from "./new-webinar-form";\n',
    );
    return change(path, out, "  SITE_SOURCE,\n", "");
  },
  "src/app/report/webinar/action-form.tsx": (path, text) => {
    let out = change(
      path,
      text,
      '/** SAST is UTC+02:00: South Africa keeps no daylight saving. */\nconst SAST_OFFSET = "+02:00";\n',
      "",
    );
    out = change(path, out, "${SAST_OFFSET}", "${zoneOffset(date, time)}");
    return change(
      path,
      out,
      'from "@/lib/webinar-campaign/manager-copy";\n',
      'from "@/lib/webinar-campaign/manager-copy";\nimport { zoneOffset } from "@/lib/webinar-campaign/zone-offset";\n',
    );
  },
};

function read(path) {
  return readFileSync(join(REPO, path), "utf8").replace(/\r\n?/g, "\n");
}

function walk(path) {
  return readdirSync(join(REPO, path), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) =>
      entry.isDirectory()
        ? walk(`${path}/${entry.name}`)
        : [`${path}/${entry.name}`],
    )
    .filter((file) => !NOT_COPIED.has(file));
}

/** The small helpers the copy brings with it, made from this site's own. */
function helperFiles(site) {
  const hosts = [
    ...new Set([new URL(site.address).hostname, ...site.otherHosts]),
  ];
  const origin = "src/lib/request-origin.ts";
  const originText = read(origin);
  const buttons = "src/components/site/begin-your-crossing.tsx";
  const motion = "src/components/motion/primitives.tsx";
  const buttonsText = part(
    buttons,
    read(buttons),
    "export function PrimaryCta({",
    null,
  );
  for (const name of ["SecondaryCta", "ExternalCta"]) {
    part(buttons, buttonsText, `export function ${name}({`, null);
  }
  return {
    "src/lib/webinar-campaign/site.ts": `/** The website's public address, for links, emails and the calendar file. */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || ${quoted(site.address)};
`,
    "src/lib/webinar-campaign/cn.ts": read("src/lib/utils.ts"),
    "src/lib/webinar-campaign/request-origin.ts": change(
      origin,
      originText,
      `${part(origin, originText, "const FIXED_HOSTNAMES = [", "];\n")}];\n`,
      `const FIXED_HOSTNAMES = [\n${hosts.map((host) => `  ${quoted(host)},\n`).join("")}];\n`,
    ),
    "src/lib/webinar-campaign/zone-offset.ts": zoneFile(site),
    "src/components/webinar/buttons.tsx": `import Link from "next/link";
import { cn } from "@/lib/utils";

/** The webinar pages' buttons. */

${buttonsText}`,
    "src/components/webinar/motion.tsx": `"use client";

import {
  domAnimation,
  LazyMotion,
  m,
  useReducedMotion,
  type HTMLMotionProps,
} from "framer-motion";

/**
 * The webinar pages' gentle fade-in. Each one brings the animation with it,
 * so the website's layout needs no provider (without one, framer-motion's
 * light version would leave these pages invisible).
 */
function MovingDiv(props: HTMLMotionProps<"div">) {
  return (
    <LazyMotion features={domAnimation} strict>
      <m.div {...props} />
    </LazyMotion>
  );
}

${part(motion, read(motion), "const EASE", "const staggerParent")
  .trimEnd()
  .replaceAll("<m.div", "<MovingDiv")
  .replaceAll("</m.div>", "</MovingDiv>")}
`,
  };
}

/** The generator without the command-line tool it reads the file names from. */
function generatorFile() {
  const names = walk(EMAIL_FOLDER)
    .map((path) => path.split("/").at(-1))
    .filter((name) => /^0[1-7]-.+\.html$/.test(name));
  return change(
    GENERATOR,
    read(GENERATOR),
    'import { TEMPLATE_FILES } from "./webinar-campaign.mjs";\n',
    `const TEMPLATE_FILES = {\n${names.map((name) => `  ${quoted(name.slice(0, 2))}: ${quoted(name)},\n`).join("")}};\n`,
  );
}

/** A file that is an email's HTML, or holds it. */
const isEmail = (path) =>
  path.startsWith(`${EMAIL_FOLDER}/`) || path.endsWith("/email-templates.ts");

/**
 * The whole copy for a website: every path and its text. `base` is where
 * its code lives: "src/" or "".
 */
export function filesFor(site, { base = "src/" } = {}) {
  const rebrand = rebrander(site);
  const files = new Map();
  const put = (path, text) => {
    let out = text;
    for (const [from, to] of Object.entries(OWN_HELPERS)) {
      out = out.replaceAll(`"${from}"`, `"${to}"`);
    }
    out = out.replace(/\bsrc\/(?=(?:app|lib|components)\/)/g, base);
    if (isEmail(path) && site.emailColours) {
      const colours = new Map(
        Object.entries(site.emailColours).map(([name, value]) => [
          EMAIL_COLOURS[name],
          value.toLowerCase(),
        ]),
      );
      out = out.replace(
        /#[0-9a-f]{6}\b/gi,
        (found) => colours.get(found.toLowerCase()) ?? found,
      );
    }
    files.set(
      path.replace(/^src\//, base),
      rebrand(out, { html: isEmail(path) }),
    );
  };
  for (const path of FOLDERS.flatMap(walk)) {
    const text = read(path);
    put(path, EDITS[path] ? EDITS[path](path, text, site) : text);
  }
  for (const [path, text] of Object.entries(helperFiles(site))) {
    put(path, text);
  }
  put(GENERATOR, generatorFile());
  for (const path of AS_THEY_ARE) files.set(path, read(path));
  return files;
}

/**
 * What must never be in a copy: one of Bouncing Forward's own values. Empty,
 * unless the code gained a new one this tool doesn't know. Names only the
 * code sees ("bf-wbn:tab", "+bf-e2e-", the field "sast") stay the same on
 * every website, so a newer version of the system still fits an older copy.
 */
export function leftovers(files, site) {
  const own = JSON.stringify(site).toLowerCase();
  const words =
    /\b(?:SAST|BF)\b|(?:[Bb]ouncing|BOUNCING).?(?:[Ff]orward|FORWARD)|[Hh]eather|[Mm]aher|[Bb]ook [Pp]ackage|Johannesburg|[Ff]rom [Hh]ere [Ff]orward|\b[Pp]remium\b|4c84196e/g;
  const found = [];
  for (const [path, text] of files) {
    if (AS_THEY_ARE.includes(path)) continue;
    text.split("\n").forEach((line, index) => {
      for (const [word] of line.matchAll(words)) {
        if (!own.includes(word.toLowerCase())) {
          found.push(`${path}:${index + 1}: ${word}`);
        }
      }
    });
  }
  return found;
}

// ── The website it goes into ──────────────────────────────────────────────

function readIf(path) {
  return existsSync(path) && statSync(path).isFile()
    ? readFileSync(path, "utf8").replace(/\r\n?/g, "\n")
    : null;
}

/** "src/" or "": where the website keeps app/, or null when it has none. */
export function baseOf(folder) {
  if (existsSync(join(folder, "src", "app"))) return "src/";
  if (existsSync(join(folder, "app"))) return "";
  return null;
}

function major(range) {
  const match = /(\d+)/.exec(String(range ?? ""));
  return match ? Number(match[1]) : null;
}

/** Every file under a folder that `wanted` accepts, as full paths. */
function filesIn(path, wanted, depth = 0) {
  if (!existsSync(path) || depth > 6) return [];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) return [];
    const full = join(path, entry.name);
    if (entry.isDirectory()) return filesIn(full, wanted, depth + 1);
    return wanted(entry.name) ? [full] : [];
  });
}

/** What the website still needs before the copy can build, in plain words. */
export function websiteNeeds(folder, base) {
  const needs = [];
  let pkg;
  try {
    pkg = JSON.parse(readIf(join(folder, "package.json")) ?? "");
  } catch {
    return ["a package.json that can be read"];
  }
  const all = { ...pkg.devDependencies, ...pkg.dependencies };
  if (!all.next) needs.push("Next.js: the system runs only in a Next.js site");
  else if ((major(all.next) ?? 99) < 15) {
    needs.push(`Next.js 15 or later (this one has ${all.next})`);
  }
  if ((major(all.react) ?? 99) < 19) {
    needs.push(`React 19 or later (this one has ${all.react})`);
  }
  if (!all.typescript) needs.push("TypeScript");
  if (!all.tailwindcss) needs.push("Tailwind CSS 4");
  else if ((major(all.tailwindcss) ?? 99) < 4) {
    needs.push(
      `Tailwind CSS 4, or the colours below in its Tailwind ${major(all.tailwindcss)} settings`,
    );
  }
  const missing = PACKAGES.filter((name) => !all[name]);
  if (missing.length > 0) needs.push(`packages: ${missing.join(" ")}`);
  const alias = /"@\/\*"\s*:\s*\[\s*"([^"]+)"/.exec(
    readIf(join(folder, "tsconfig.json")) ?? "",
  );
  const wanted = `./${base}*`;
  if (!alias || alias[1].replace(/^(?!\.\/)/, "./") !== wanted) {
    needs.push(`in tsconfig.json, the path "@/*" leading to "${wanted}"`);
  }
  const css = filesIn(join(folder, base), (name) => name.endsWith(".css"))
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
  const colours = COLOURS.filter((name) => !css.includes(`--color-${name}:`));
  if (colours.length > 0) {
    needs.push(`colours in its CSS: ${colours.join(", ")}`);
  }
  return needs;
}

// ── The command line ──────────────────────────────────────────────────────

const USAGE = `Copies the webinar system into another Next.js website.

  --example             print an example of the settings file
  --to <folder>         the website's own folder
  --site <file.json>    its settings (default: docs/webinar-site.json there)
  --check               say what would happen; write nothing
  --update              replace the webinar files a website already has

Every step before and after: docs/WEBINAR-SYSTEM-COPY-GUIDE.md`;

const list = (lines, most = 30) =>
  [
    ...lines.slice(0, most).map((line) => `  ${line}`),
    ...(lines.length > most ? [`  … and ${lines.length - most} more`] : []),
  ].join("\n");

/** Runs one command line; returns the exit code. */
export function run(argv, say = console.log) {
  let options;
  try {
    options = parseArgs({
      args: argv,
      options: {
        example: { type: "boolean" },
        to: { type: "string" },
        site: { type: "string" },
        check: { type: "boolean" },
        update: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }).values;
  } catch (error) {
    say(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  if (options.example) {
    say(JSON.stringify(EXAMPLE, null, 2));
    return 0;
  }
  if (options.help || !options.to) {
    say(USAGE);
    return options.help ? 0 : 2;
  }
  const folder = resolve(options.to);
  if (folder === REPO) {
    say("That is this website itself: name the other website's folder.");
    return 1;
  }
  const base = baseOf(folder);
  if (base === null) {
    say(
      `${folder} is not a Next.js website with an app folder (app/ or src/app/).`,
    );
    return 1;
  }
  const siteFile = options.site
    ? resolve(options.site)
    : join(folder, "docs", "webinar-site.json");
  const siteText = readIf(siteFile);
  if (siteText === null) {
    say(
      `There is no settings file at ${siteFile}.\nMake one from the example: --example`,
    );
    return 1;
  }
  let site;
  try {
    site = JSON.parse(siteText);
  } catch (error) {
    say(`${siteFile} is not valid JSON: ${error.message}`);
    return 1;
  }
  const problems = siteProblems(site);
  if (problems.length > 0) {
    say(`Fix these in ${siteFile}:\n${list(problems)}`);
    return 1;
  }

  const files = filesFor(site, { base });
  const left = leftovers(files, site);
  if (left.length > 0) {
    say(
      `Nothing was written. These still belong to Bouncing Forward, so this tool needs an update:\n${list(left)}`,
    );
    return 1;
  }
  const missing = [];
  const different = [];
  let same = 0;
  for (const [path, text] of files) {
    const there = readIf(join(folder, path));
    if (there === null) missing.push(path);
    else if (there === text) same += 1;
    else different.push(path);
  }
  const needs = websiteNeeds(folder, base);
  const sayNeeds = () => {
    if (needs.length > 0) {
      say(`\nThe website still needs (the guide says how):\n${list(needs)}`);
    }
  };
  if (options.check) {
    say(
      `${files.size} files: ${missing.length} to add, ${different.length} in the way or older, ${same} already the same. Nothing was written.`,
    );
    if (different.length > 0) say(list(different, Infinity));
    sayNeeds();
    return 0;
  }
  if (different.length > 0 && !options.update) {
    say(
      `Nothing was written: these files exist and say something else.\n${list(different, Infinity)}\nIf they are an earlier copy of the webinar system, save your work in git and run this again with --update.`,
    );
    return 1;
  }
  for (const path of [...missing, ...different]) {
    const full = join(folder, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, files.get(path));
  }
  say(
    `Done: ${missing.length} files added, ${different.length} replaced, ${same} already the same.`,
  );
  const extra = FOLDERS.flatMap((path) =>
    filesIn(join(folder, path.replace(/^src\//, base)), () => true),
  )
    .map((full) => relative(folder, full).split(sep).join("/"))
    .filter((path) => !files.has(path));
  if (extra.length > 0) {
    say(
      `\nThese are in the webinar folders but are not part of the system (left as they are):\n${list(extra)}`,
    );
  }
  sayNeeds();
  say("\nNext: part C of docs/WEBINAR-SYSTEM-COPY-GUIDE.md.");
  return 0;
}

/** Also when the path typed leads here through a linked folder. */
function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  if (import.meta.url === pathToFileURL(entry).href) return true;
  try {
    const self = realpathSync(fileURLToPath(import.meta.url));
    const target = realpathSync(entry);
    return process.platform === "win32"
      ? self.toLowerCase() === target.toLowerCase()
      : self === target;
  } catch {
    return false;
  }
}

if (invokedDirectly()) process.exitCode = run(process.argv.slice(2));
