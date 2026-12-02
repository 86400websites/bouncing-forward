import {
  CAMPAIGN,
  campaignFor,
  SETTINGS,
  type CampaignDefinition,
} from "./campaign";
import { readCampaignConfig, type CampaignConfig, type Env } from "./config";
import { EVENT, type WebinarEvent } from "./event";
import { toSettings, toWebinarEvent } from "./manager-model";
import { readLive, type LiveEvent, type LiveResult } from "./manager-store";
import { readReportAccess, type StoreSettings } from "./report-settings";

/**
 * W3 Webinar Manager — the ONE way every webinar page and route gets its
 * campaign: the event, its definition, the settings and W1's config. Each
 * entry point loads the context once and passes `{ env: settings,
 * definition }` (and `event` to the views) into the existing W1/W2
 * handlers and views, which stay pure.
 *
 * BF_WEBINAR_MANAGER "on" (trimmed, any case) is manager mode; anything
 * else is classic mode.
 *
 * - Classic mode is exactly W1/W2: EVENT and CAMPAIGN from event.ts and
 *   the BF_WEBINAR_* settings from the environment. Nothing is read,
 *   cached or logged, and withCampaignContext stays synchronous, so every
 *   entry point answers exactly as before W3.
 * - Manager mode: the live webinar comes only from the database (the
 *   current event's published copy, manager-store.ts). Every BF_WEBINAR_*
 *   value in the environment is ignored (dropped from the settings; only
 *   the BF_WEBINAR_MANAGER switch itself stays) and the published copy's
 *   own take their place (toSettings), so the two sources never mix. Every
 *   other setting (Upstash, Mailchimp, the report's, Supabase's) still
 *   comes from the environment.
 *   - It needs the report's store and access settings: without them the
 *     campaign is invalid, with the problems by name — never classic.
 *   - Per server instance, a store answer stays fresh for 30 s; when the
 *     store fails, the last good answer serves for up to 10 minutes; with
 *     none usable the campaign is invalid ("webinar manager: the store is
 *     unavailable"). Loads at the same time share one read.
 *     clearCampaignCache() forgets it all (tests, and the publish action on
 *     its own instance).
 *   - No current published webinar: dormant (every webinar page and route
 *     answers 404).
 *   - Dormant and invalid carry event.ts's EVENT and CAMPAIGN, for shapes
 *     only: dormant answers 404 and invalid the neutral "not available"
 *     page or 503, so none of it reaches a visitor.
 * - A context's settings and definition always lead W1's readCampaignConfig
 *   to the same kind as its config. Invalid manager contexts carry a start
 *   setting that is not a date, so every existing handler, which works the
 *   campaign's state out itself from (settings, definition), answers 503 or
 *   "not available" exactly as for an invalid W1 campaign.
 * - Logs `[manager] not available: <problems>` (setting names and rules,
 *   never a value) whenever manager mode is not usable; the store logs its
 *   own failures.
 *
 * Server-side only: it reaches the store key. Never import this module
 * from a client component.
 */

export type CampaignContext = {
  mode: "classic" | "manager";
  /** Classic: EVENT. Manager: toWebinarEvent(published), else EVENT. */
  event: WebinarEvent;
  /** campaignFor(event). */
  definition: CampaignDefinition;
  /** Classic: the environment. Manager: without BF_WEBINAR_*, plus toSettings(published). */
  settings: Env;
  /** readCampaignConfig(settings, definition), or manager mode's dormant or invalid. */
  config: CampaignConfig;
};

export type CampaignContextDeps = {
  env: Env;
  /** Used for the store only (manager mode); never the global fetch. */
  fetch: typeof fetch;
  /** The injectable clock: the cache's age. */
  now: () => Date;
};

/** A store answer is reused without a read for this long. */
export const CONTEXT_FRESH_MS = 30_000;
/** When the store fails, the last good answer serves for up to this long. */
export const CONTEXT_STALE_MS = 600_000;
/** The problem when the store has no usable answer. */
export const STORE_UNAVAILABLE = "webinar manager: the store is unavailable";

const UNEXPECTED_ERROR = "webinar manager: unexpected error";
const WEBINAR_SETTING_PREFIX = "BF_WEBINAR_";
/** The start an invalid manager context carries: not a date (W1: invalid). */
const NOT_A_START = "webinar-manager-not-available";

/** True when BF_WEBINAR_MANAGER is "on" (trimmed, in any case). */
export function isManagerMode(env: Env): boolean {
  const value = env[SETTINGS.manager];
  return typeof value === "string" && value.trim().toLowerCase() === "on";
}

/**
 * Manager mode without a live published webinar (switched off, never
 * published, or not available). Its context carries event.ts's definition
 * for shapes only, so the report must neither read nor reset by it: /report
 * says no webinar is live, and "start again" is refused (review, 2 Dec).
 */
export function hasNoLiveWebinar(context: CampaignContext): boolean {
  return context.mode === "manager" && context.config.kind !== "ready";
}

// ── The contexts ────────────────────────────────────────────────────────

/** W1/W2 exactly: event.ts, CAMPAIGN and the environment as it is. */
function classicContext(env: Env): CampaignContext {
  return {
    mode: "classic",
    event: EVENT,
    definition: CAMPAIGN,
    settings: env,
    config: readCampaignConfig(env, CAMPAIGN),
  };
}

/** The environment without its BF_WEBINAR_* values (the switch stays). */
function managerSettings(env: Env): Record<string, string | undefined> {
  const settings: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith(WEBINAR_SETTING_PREFIX) && name !== SETTINGS.manager) {
      continue;
    }
    settings[name] = value;
  }
  return settings;
}

function logNotAvailable(problems: readonly string[]): void {
  console.error("[manager] not available:", problems.join("; "));
}

function dormantContext(base: Env): CampaignContext {
  return {
    mode: "manager",
    event: EVENT,
    definition: CAMPAIGN,
    settings: base,
    config: { kind: "dormant" },
  };
}

function invalidContext(
  base: Env,
  problems: readonly string[],
): CampaignContext {
  logNotAvailable(problems);
  const start = CAMPAIGN.sessions[0]?.startsAtSetting ?? SETTINGS.startsAt;
  return {
    mode: "manager",
    event: EVENT,
    definition: CAMPAIGN,
    settings: { ...base, [start]: NOT_A_START },
    config: { kind: "invalid", problems: [...problems] },
  };
}

/** The live webinar, run through W1 exactly as its handlers will. */
function liveContext(base: Env, live: LiveEvent): CampaignContext {
  const event = toWebinarEvent(live.published);
  const definition = campaignFor(event);
  const settings: Env = { ...base, ...toSettings(live.published) };
  const config = readCampaignConfig(settings, definition);
  if (config.kind === "invalid") logNotAvailable(config.problems);
  return { mode: "manager", event, definition, settings, config };
}

async function managerContext(
  deps: CampaignContextDeps,
): Promise<CampaignContext> {
  const base = managerSettings(deps.env);
  const access = readReportAccess(deps.env);
  if (access.kind !== "ready") {
    return invalidContext(
      base,
      access.problems.map((problem) => `webinar manager: ${problem}`),
    );
  }
  const current = await liveWebinar(access.store, deps);
  if (current === "unavailable") {
    return invalidContext(base, [STORE_UNAVAILABLE]);
  }
  return current.live === null
    ? dormantContext(base)
    : liveContext(base, current.live);
}

// ── The cache (manager mode, per server instance) ───────────────────────

type Remembered = {
  readonly store: StoreSettings;
  readonly live: LiveEvent | null;
  /** When the read that produced it started (the clock's milliseconds). */
  readonly at: number;
};

type InFlight = {
  readonly store: StoreSettings;
  readonly promise: Promise<LiveResult>;
};

let remembered: Remembered | null = null;
let inFlight: InFlight | null = null;
/** Bumped by clearCampaignCache: a read begun before it is never kept. */
let generation = 0;

function sameStore(a: StoreSettings, b: StoreSettings): boolean {
  return a.origin === b.origin && a.key === b.key;
}

/** The remembered answer for this store, while its age `fits`. */
function rememberedFor(
  store: StoreSettings,
  now: number,
  fits: (ageMs: number) => boolean,
): { live: LiveEvent | null } | null {
  if (remembered === null || !sameStore(remembered.store, store)) return null;
  const age = now - remembered.at;
  return age >= 0 && fits(age) ? { live: remembered.live } : null;
}

/** One read of the store at a time per store; its good answer is kept. */
function sharedRead(
  store: StoreSettings,
  send: typeof fetch,
  now: number,
): Promise<LiveResult> {
  if (inFlight !== null && sameStore(inFlight.store, store)) {
    return inFlight.promise;
  }
  const startedIn = generation;
  const promise: Promise<LiveResult> = readLive({ store, fetch: send })
    .catch((): LiveResult => ({ kind: "failed" }))
    .then((read) => {
      if (inFlight !== null && inFlight.promise === promise) inFlight = null;
      if (read.kind === "ok" && generation === startedIn) {
        remembered = { store, live: read.live, at: now };
      }
      return read;
    });
  inFlight = { store, promise };
  return promise;
}

/** The live webinar (null: none), or "unavailable" with nothing usable. */
async function liveWebinar(
  store: StoreSettings,
  deps: CampaignContextDeps,
): Promise<{ live: LiveEvent | null } | "unavailable"> {
  const now = deps.now().getTime();
  const fresh = rememberedFor(store, now, (age) => age < CONTEXT_FRESH_MS);
  if (fresh !== null) return fresh;
  const read = await sharedRead(store, deps.fetch, now);
  if (read.kind === "ok") return { live: read.live };
  return (
    rememberedFor(store, now, (age) => age <= CONTEXT_STALE_MS) ?? "unavailable"
  );
}

// ── The entry points' API ───────────────────────────────────────────────

/**
 * The campaign context for this request. Never throws: in manager mode,
 * anything unexpected is an invalid campaign (never classic).
 */
export async function loadCampaignContext(
  deps: CampaignContextDeps,
): Promise<CampaignContext> {
  if (!isManagerMode(deps.env)) return classicContext(deps.env);
  try {
    return await managerContext(deps);
  } catch {
    let base: Env = {};
    try {
      base = managerSettings(deps.env);
    } catch {
      // The settings cannot be read either: an empty map.
    }
    return invalidContext(base, [UNEXPECTED_ERROR]);
  }
}

/**
 * Runs `answer` with the request's context: at once in classic mode
 * (nothing is awaited, so a W1/W2 entry point that answered synchronously
 * still does), after loadCampaignContext in manager mode.
 */
export function withCampaignContext<T>(
  deps: CampaignContextDeps,
  answer: (context: CampaignContext) => T | Promise<T>,
): T | Promise<T> {
  if (!isManagerMode(deps.env)) return answer(classicContext(deps.env));
  return loadCampaignContext(deps).then(answer);
}

/** Forgets the cached live webinar on this instance (tests, after publish). */
export function clearCampaignCache(): void {
  remembered = null;
  inFlight = null;
  generation += 1;
}
