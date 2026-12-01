"use client";

import { useEffect } from "react";
import {
  browserTabContext,
  claimVisit,
  resolveTabSource,
} from "@/lib/webinar-campaign/arrival-tab";
import {
  isAutomatedAgent,
  type SourceKey,
} from "@/lib/webinar-campaign/attribution";

/**
 * W2 webinar report — counts one visit to the open /conversation page per
 * tab, for the private campaign report. Renders nothing.
 *
 * After hydration, once per campaign for the page's lifetime (a
 * module-level guard: StrictMode's second effect, re-renders and client
 * navigation back to the page never run it twice), and only once a page
 * prerendered in the background is actually opened:
 * 1. always works out the tab's source key (arrival-tab.ts), so the seat
 *    form can send it with a sign-up;
 * 2. then, only when collection is on and the browser is not automated
 *    (navigator.webdriver — unless localStorage "bf-e2e-count-visits" is
 *    "1", the Preview e2e opt-in — or a robot's user agent) and the tab has
 *    not been counted yet, sends `{ "source": <key> }` to
 *    /api/conversation/arrival: same-origin JSON, keepalive, uncached. The
 *    answer and every failure are ignored.
 *
 * Only the key is sent: never the address, the referrer or anything about
 * the person. Everything runs inside try/catch, so a blocked counter,
 * storage or fetch can never affect the page or the form.
 */

const ARRIVAL_ENDPOINT = "/api/conversation/arrival";

/** Preview e2e opt-in: a WebDriver browser with this set to "1" counts. */
const E2E_OPT_IN_KEY = "bf-e2e-count-visits";

/** Campaigns already handled while this page lives. */
const started = new Set<string>();

function readSearch(): string {
  try {
    return window.location.search;
  } catch {
    return "";
  }
}

function readReferrer(): string {
  try {
    return document.referrer;
  } catch {
    return "";
  }
}

function e2eOptIn(): boolean {
  try {
    return window.localStorage.getItem(E2E_OPT_IN_KEY) === "1";
  } catch {
    return false;
  }
}

/** A robot or a test browser; true when it cannot be told. */
function isAutomated(): boolean {
  try {
    if (isAutomatedAgent(navigator.userAgent)) return true;
    return navigator.webdriver === true && !e2eOptIn();
  } catch {
    return true;
  }
}

function send(source: SourceKey): void {
  try {
    void fetch(ARRIVAL_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
      keepalive: true,
      credentials: "same-origin",
      cache: "no-store",
    }).catch(() => undefined);
  } catch {
    // Blocked: the visit simply goes uncounted.
  }
}

function arrive(campaignId: string, collect: boolean): void {
  try {
    const ctx = browserTabContext();
    const source = resolveTabSource(
      ctx,
      campaignId,
      readSearch(),
      readReferrer(),
    );
    if (!collect || isAutomated()) return;
    if (!claimVisit(ctx, campaignId)) return;
    send(source);
  } catch {
    // Never affects the page or the form.
  }
}

/** Runs now, or once a page prerendered in the background is opened. */
function whenActivated(run: () => void): void {
  const doc = document as Document & { prerendering?: boolean };
  if (doc.prerendering === true) {
    doc.addEventListener("prerenderingchange", run, { once: true });
  } else {
    run();
  }
}

export function ArrivalCounter({
  campaignId,
  collect,
}: {
  campaignId: string;
  collect: boolean;
}): null {
  useEffect(() => {
    try {
      if (started.has(campaignId)) return;
      started.add(campaignId);
      whenActivated(() => arrive(campaignId, collect));
    } catch {
      // Never affects the page or the form.
    }
  }, [campaignId, collect]);
  return null;
}
