import {
  deriveSource,
  isSourceKey,
  sourceFromCampaignParams,
  type SourceKey,
} from "./attribution";

/**
 * W2 webinar report — which tab a visit belongs to, worked out in the
 * browser: one counted visit per campaign per tab, and the tab's source key,
 * which the seat form sends with a sign-up. Only that key ever leaves the
 * browser (attribution.ts); nothing here sends anything.
 *
 * The tab's key survives reload, back/forward and re-render. A NEW tab whose
 * sessionStorage was cloned from its opener (a link opened from a BF page,
 * including a tab that visited another BF page first) counts again, but
 * inherits the opener's key unless its own address carries explicit
 * campaign parameters.
 *
 * Keys in sessionStorage:
 *   bf-wbn:tab                  this tab's random token
 *   bf-wbn:<campaignId>:src     the tab's source key
 *   bf-wbn:<campaignId>:counted present once the tab's visit was counted
 * and window.name = "bf-wbn-tab:<token>".
 *
 * A browser copies sessionStorage into a tab opened from this one, but not
 * window.name; a reload, back/forward or another page in the same tab keeps
 * both. So the tab is the SAME tab only when the stored token exists and
 * equals the token in window.name. Otherwise it is a NEW tab: a fresh token
 * is stored and written to window.name, and when a token was already there
 * (cloned storage) this campaign's cloned "counted" mark is removed, while
 * the cloned source key stays, to be inherited.
 *
 * The source key (first touch wins):
 *   same tab → the stored key, else derived from this address;
 *   new tab  → this address's explicit parameters, else the inherited key,
 *              else derived (the referrer, else "other").
 * The result is stored. Call resolveTabSource before claimVisit.
 *
 * Known limits:
 * - Storage blocked: a memory copy that lives as long as the page stands
 *   in, so a re-render never counts twice but a reload counts again.
 * - Returning to the page in the same tab through a new cross-site
 *   navigation (the address bar, a link on another site) may count again:
 *   browsers clear window.name when a tab moves to another site (a
 *   back/forward return restores it).
 * - "Duplicate tab" copies window.name as well as storage, so the duplicate
 *   counts as the same tab: once only.
 * - Browsers differ in when they copy storage into a new tab (most links
 *   from other sites open without it, and older browsers never copy it).
 *   Without a copy the new tab counts as a fresh visit with its own key, so
 *   a tab opened from a BF page then reads "other" (its referrer is BF).
 * - window.name holds only a random token, never a key, an address or
 *   anything about the person.
 *
 * Pure apart from browserTabContext() and readTabSource(), which never
 * throw: every sessionStorage and window.name access is wrapped, and the
 * functions given a context never throw either. Browser-safe: no Node
 * APIs, no Object.hasOwn, no Array.prototype.at.
 */

export type TabStore = {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
};

export type TabContext = {
  store: TabStore;
  readName(): string;
  writeName(value: string): void;
  newId(): string;
};

const TAB_KEY = "bf-wbn:tab";
const NAME_PREFIX = "bf-wbn-tab:";

function sourceKeyFor(campaignId: string): string {
  return `bf-wbn:${campaignId}:src`;
}

function countedKeyFor(campaignId: string): string {
  return `bf-wbn:${campaignId}:counted`;
}

/** The token in a window name written by this module; "" otherwise. */
function tokenInName(name: string): string {
  return typeof name === "string" && name.startsWith(NAME_PREFIX)
    ? name.slice(NAME_PREFIX.length)
    : "";
}

/**
 * "same" when this tab made the stored token; otherwise "new": a fresh
 * token, and a cloned "counted" mark for this campaign is dropped. Calling
 * it again in the same tab answers "same". May throw (callers catch).
 */
function recogniseTab(ctx: TabContext, campaignId: string): "same" | "new" {
  const stored = ctx.store.get(TAB_KEY);
  if (stored && stored === tokenInName(ctx.readName())) return "same";
  const token = ctx.newId();
  ctx.store.set(TAB_KEY, token);
  ctx.writeName(NAME_PREFIX + token);
  if (stored) ctx.store.remove(countedKeyFor(campaignId));
  return "new";
}

/** The tab's stored key for the campaign, or null. May throw. */
function storedSource(ctx: TabContext, campaignId: string): SourceKey | null {
  const value = ctx.store.get(sourceKeyFor(campaignId));
  return isSourceKey(value) ? value : null;
}

/** This address's explicit campaign parameters, or null when it has none. */
function explicitSource(search: string): SourceKey | null {
  try {
    const params = new URLSearchParams(
      typeof search === "string" ? search : "",
    );
    return sourceFromCampaignParams(
      params.get("utm_source"),
      params.get("utm_medium"),
    );
  } catch {
    return null;
  }
}

/**
 * The tab's source key for the campaign (see the rules above), stored for
 * the seat form. Never throws: when the context fails, the key derived from
 * this address and referrer.
 */
export function resolveTabSource(
  ctx: TabContext,
  campaignId: string,
  search: string,
  referrer: string,
): SourceKey {
  let source: SourceKey;
  try {
    const tab = recogniseTab(ctx, campaignId);
    const stored = storedSource(ctx, campaignId);
    source =
      tab === "same"
        ? (stored ?? deriveSource(search, referrer))
        : (explicitSource(search) ?? stored ?? deriveSource(search, referrer));
  } catch {
    return deriveSource(search, referrer);
  }
  try {
    ctx.store.set(sourceKeyFor(campaignId), source);
  } catch {
    // Not kept: the seat form then sends no key, which the server counts as
    // "other".
  }
  return source;
}

/**
 * True exactly once per campaign per tab (and marks the tab); false
 * afterwards, and false when the context fails (a visit is never counted
 * twice for want of storage). Never throws.
 */
export function claimVisit(ctx: TabContext, campaignId: string): boolean {
  try {
    recogniseTab(ctx, campaignId);
    const key = countedKeyFor(campaignId);
    if (ctx.store.get(key) !== null) return false;
    ctx.store.set(key, "1");
    return true;
  } catch {
    return false;
  }
}

/** For the seat form: the tab's stored key, or null. Never throws. */
export function readTabSource(campaignId: string): SourceKey | null {
  try {
    return storedSource(browserTabContext(), campaignId);
  } catch {
    return null;
  }
}

// ── The real browser ────────────────────────────────────────────────────

/** Stands in for sessionStorage and window.name while the page lives. */
const memory = new Map<string, string>();
let memoryName: string | null = null;

/** sessionStorage, or null when absent or blocked (its getter may throw). */
function sessionStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function randomId(): string {
  try {
    const source = typeof crypto === "undefined" ? null : crypto;
    if (source && typeof source.randomUUID === "function") {
      return source.randomUUID();
    }
    if (source && typeof source.getRandomValues === "function") {
      let hex = "";
      for (const byte of source.getRandomValues(new Uint8Array(16))) {
        hex += byte.toString(16).padStart(2, "0");
      }
      return hex;
    }
  } catch {
    // Use the fallback below.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * The real browser context: sessionStorage and window.name, each access in
 * try/catch. Every write also goes to a module-level memory copy, which
 * answers whenever storage is blocked or loses a write, so the tab stays
 * recognised for as long as the page lives. Never throws.
 */
export function browserTabContext(): TabContext {
  return {
    store: {
      get(key) {
        try {
          const value = sessionStore()?.getItem(key);
          if (typeof value === "string") return value;
        } catch {
          // Blocked: the memory copy answers.
        }
        const kept = memory.get(key);
        return kept === undefined ? null : kept;
      },
      set(key, value) {
        memory.set(key, value);
        try {
          sessionStore()?.setItem(key, value);
        } catch {
          // Blocked or full: the memory copy stands in.
        }
      },
      remove(key) {
        memory.delete(key);
        try {
          sessionStore()?.removeItem(key);
        } catch {
          // Blocked: nothing was stored there.
        }
      },
    },
    readName() {
      try {
        const name = window.name;
        // Once this page has written a name, a name that is not ours means
        // the write did not stick (or another script changed it).
        if (
          typeof name === "string" &&
          (memoryName === null || name.startsWith(NAME_PREFIX))
        ) {
          return name;
        }
      } catch {
        // Unreadable: the memory copy answers.
      }
      return memoryName ?? "";
    },
    writeName(value) {
      memoryName = value;
      try {
        window.name = value;
      } catch {
        // Unwritable: the memory copy stands in while the page lives.
      }
    },
    newId: randomId,
  };
}
