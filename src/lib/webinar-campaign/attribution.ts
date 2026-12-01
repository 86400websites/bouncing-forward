/**
 * W2 webinar report — where a visit came from, as one of eight fixed source
 * keys (the report's eight rows, in display order). The one allowlist shared
 * by the arrival counter, the seat form, the arrival endpoint, the sign-up
 * hook and the report's tracked links.
 *
 * Normalisation: each value loses ALL whitespace and is lower-cased
 * (URLSearchParams has already decoded `+` and `%20`). Then, in order:
 *  1. medium `paid`: source `linkedin` → linkedin_ads; `meta`, `facebook`,
 *     `fb`, `instagram` or `ig` → meta_ads; anything else, an absent source
 *     included → other;
 *  2. a source is present (non-empty after normalising): `linkedin`;
 *     `instagram` or `ig` → instagram; `facebook` or `fb` → facebook;
 *     `whatsapp`; `newsletter`; anything else → other;
 *  3. no source (missing, empty or only whitespace) and no paid medium: the
 *     referrer's whole domain, http/https only — linkedin.com and lnkd.in →
 *     linkedin, instagram.com → instagram, facebook.com → facebook (the
 *     domain itself or any subdomain, so l.facebook.com counts but
 *     notfacebook.com and facebook.com.evil.io do not); anything else →
 *     other.
 * Parameter names are matched exactly (`utm_source`, `utm_medium`); every
 * other parameter (fbclid, gclid, utm_campaign, …) is ignored. Only the key
 * ever leaves the browser — never the referrer or the page address.
 *
 * Also here, because the browser counter and the server share them: the
 * robot check and BF's test-address convention.
 *
 * Pure and browser-safe (the client counter and the seat form import it): no
 * imports, no Node APIs, no Object.hasOwn, no Array.prototype.at. Keep it
 * that way.
 */

export const SOURCE_KEYS = [
  "linkedin",
  "instagram",
  "facebook",
  "whatsapp",
  "newsletter",
  "meta_ads",
  "linkedin_ads",
  "other",
] as const;

export type SourceKey = (typeof SOURCE_KEYS)[number];

export function isSourceKey(value: unknown): value is SourceKey {
  return (
    typeof value === "string" &&
    (SOURCE_KEYS as readonly string[]).includes(value)
  );
}

// ── Campaign parameters ─────────────────────────────────────────────────

/** Every whitespace character removed, lower-cased; anything else → "". */
function normalise(value: string | null | undefined): string {
  return typeof value === "string"
    ? value.replace(/\s+/g, "").toLowerCase()
    : "";
}

/** Rule 1: a paid medium. A switch, so no input can reach a prototype key. */
function paidSource(source: string): SourceKey {
  switch (source) {
    case "linkedin":
      return "linkedin_ads";
    case "meta":
    case "facebook":
    case "fb":
    case "instagram":
    case "ig":
      return "meta_ads";
    default:
      return "other";
  }
}

/** Rule 2: an explicit source without a paid medium. */
function organicSource(source: string): SourceKey {
  switch (source) {
    case "linkedin":
      return "linkedin";
    case "instagram":
    case "ig":
      return "instagram";
    case "facebook":
    case "fb":
      return "facebook";
    case "whatsapp":
      return "whatsapp";
    case "newsletter":
      return "newsletter";
    default:
      return "other";
  }
}

/**
 * Explicit campaign parameters → key; null when there is NO explicit source
 * (utm_source absent, empty or only whitespace) and the medium is not paid,
 * so the caller may fall back to the referrer.
 */
export function sourceFromCampaignParams(
  utmSource: string | null,
  utmMedium: string | null,
): SourceKey | null {
  const source = normalise(utmSource);
  if (normalise(utmMedium) === "paid") return paidSource(source);
  return source === "" ? null : organicSource(source);
}

// ── Referrer ────────────────────────────────────────────────────────────

const REFERRER_DOMAINS: readonly (readonly [string, SourceKey])[] = [
  ["linkedin.com", "linkedin"],
  ["lnkd.in", "linkedin"],
  ["instagram.com", "instagram"],
  ["facebook.com", "facebook"],
];

/**
 * Whole-domain referrer fallback; null when the referrer is empty, not an
 * http(s) address, or not one of the recognised social domains.
 */
export function sourceFromReferrer(referrer: string): SourceKey | null {
  if (typeof referrer !== "string" || referrer === "") return null;
  let url: URL;
  try {
    url = new URL(referrer);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  let host = url.hostname.toLowerCase();
  if (host.endsWith(".")) host = host.slice(0, -1);
  for (const [domain, key] of REFERRER_DOMAINS) {
    if (host === domain || host.endsWith(`.${domain}`)) return key;
  }
  return null;
}

/**
 * `location.search` and `document.referrer` → key: explicit parameters win;
 * the referrer counts only when the source is absent; otherwise "other".
 * Never throws.
 */
export function deriveSource(search: string, referrer: string): SourceKey {
  let explicit: SourceKey | null = null;
  try {
    const params = new URLSearchParams(
      typeof search === "string" ? search : "",
    );
    explicit = sourceFromCampaignParams(
      params.get("utm_source"),
      params.get("utm_medium"),
    );
  } catch {
    explicit = null;
  }
  if (explicit !== null) return explicit;
  return sourceFromReferrer(referrer) ?? "other";
}

// ── Tracked links ───────────────────────────────────────────────────────

export type TrackedLink = {
  readonly key: Exclude<SourceKey, "other">;
  readonly utmSource: string;
  readonly utmMedium: string;
};

/** The seven copy-ready links, in the report's display order. */
export const TRACKED_LINKS: readonly TrackedLink[] = [
  { key: "linkedin", utmSource: "linkedin", utmMedium: "social" },
  { key: "instagram", utmSource: "instagram", utmMedium: "social" },
  { key: "facebook", utmSource: "facebook", utmMedium: "social" },
  { key: "whatsapp", utmSource: "whatsapp", utmMedium: "social" },
  { key: "newsletter", utmSource: "newsletter", utmMedium: "email" },
  { key: "meta_ads", utmSource: "meta", utmMedium: "paid" },
  { key: "linkedin_ads", utmSource: "linkedin", utmMedium: "paid" },
];

/** The campaign's landing page, where every tracked link points. */
export const CAMPAIGN_PATH = "/conversation";

/** The bare origin of an http(s) site address; otherwise the trimmed text. */
function originOf(siteOrigin: string): string {
  const text = typeof siteOrigin === "string" ? siteOrigin.trim() : "";
  try {
    const url = new URL(text);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    ) {
      return url.origin;
    }
  } catch {
    // Not an absolute address: use the text as given.
  }
  let end = text.length;
  while (end > 0 && text.charAt(end - 1) === "/") end--;
  return text.slice(0, end);
}

/** `${origin}/conversation?utm_source=…&utm_medium=…` */
export function trackedLinkUrl(siteOrigin: string, link: TrackedLink): string {
  return `${originOf(siteOrigin)}${CAMPAIGN_PATH}?utm_source=${encodeURIComponent(
    link.utmSource,
  )}&utm_medium=${encodeURIComponent(link.utmMedium)}`;
}

// ── Robots ──────────────────────────────────────────────────────────────

/**
 * Lower-case user-agent fragments of search robots, link-preview fetchers,
 * monitors, headless browsers and HTTP libraries. Deliberately NOT a bare
 * "bot" (the phone brand CUBOT) and NOT "whatsapp" (in-app browsers must
 * count); Facebook, Instagram and LinkedIn in-app browsers (FBAN/FBAV,
 * Instagram, LinkedInApp) match none of these.
 */
const AUTOMATED_AGENT_MARKERS: readonly string[] = [
  "googlebot",
  "bingbot",
  "applebot",
  "duckduckbot",
  "yandexbot",
  "baiduspider",
  "petalbot",
  "semrushbot",
  "ahrefsbot",
  "mj12bot",
  "dotbot",
  "linkedinbot",
  "twitterbot",
  "slackbot",
  "slack-imgproxy",
  "telegrambot",
  "discordbot",
  "redditbot",
  "pinterestbot",
  "facebookexternalhit",
  "facebookcatalog",
  "meta-externalagent",
  "meta-externalfetcher",
  "skypeuripreview",
  "embedly",
  "quora link preview",
  "vkshare",
  "bitlybot",
  "google-inspectiontool",
  "storebot-google",
  "adsbot-google",
  "mediapartners-google",
  "feedfetcher",
  "headlesschrome",
  "phantomjs",
  "lighthouse",
  "pagespeed",
  "gtmetrix",
  "pingdom",
  "uptimerobot",
  "statuscake",
  "vercel-screenshot",
  "vercelbot",
  "python-requests",
  "python-urllib",
  "curl/",
  "wget/",
  "go-http-client",
  "okhttp",
  "node-fetch",
  "undici",
  "axios",
  "postmanruntime",
  "scrapy",
  "crawler",
  "spider",
];

/**
 * True for a missing or empty user agent and for any agent containing one
 * of the markers above (case-insensitive).
 */
export function isAutomatedAgent(
  userAgent: string | null | undefined,
): boolean {
  if (typeof userAgent !== "string") return true;
  const agent = userAgent.trim().toLowerCase();
  if (agent === "") return true;
  return AUTOMATED_AGENT_MARKERS.some((marker) => agent.includes(marker));
}

// ── Test addresses ──────────────────────────────────────────────────────

/** BF's test-address convention (docs/WEBINAR-CAMPAIGN.md, T1 gate suite). */
export const TEST_ADDRESS_MARKER = "+bf-e2e-";

/**
 * True when the local part (before the first "@") contains "+bf-e2e-", in
 * any case. Ordinary plus aliases (ann+news@…) are real people and count.
 */
export function isTestAddress(email: string): boolean {
  if (typeof email !== "string") return false;
  const lower = email.trim().toLowerCase();
  const at = lower.indexOf("@");
  const local = at < 0 ? lower : lower.slice(0, at);
  return local.includes(TEST_ADDRESS_MARKER);
}
