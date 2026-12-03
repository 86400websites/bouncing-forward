import { test, expect } from "../../harness/fixtures";
import { expectFriendlyJson } from "../../harness/pages";
import {
  CALENDAR_PATH,
  EVENT,
  RETIRED_TAGS,
  icsValue,
  parseIcs,
  readCampaignState,
} from "./shared";

/**
 * Section H — the October event's old addresses (WB-012). Read-only: the
 * old sign-up address is sent an empty body, which it refuses (410) before
 * anything else.
 */

const LEGACY_CLOSED = "This webinar has taken place. Registration is closed.";

test(
  "WB-012 the October event's old addresses keep today's behaviour: /webinar goes home with a temporary redirect, /api/webinar answers 410, and the new campaign never reuses an earlier event's tag",
  {
    tag: ["@WB-012", "@webinar-campaign"],
    annotation: {
      type: "note",
      description:
        'PG-004\'s "permanent redirect" proof does not apply: this redirect is deliberately temporary. Zero provider calls for /api/webinar, and no earlier tag anywhere in the new code, are proven by the unit suite ("WB-012 …"); the run\'s live member carries only the new event\'s tags (WB-009).',
    },
  },
  async ({ api }, testInfo) => {
    const old = await api.get("/webinar");
    expect(old.status(), "/webinar: a temporary redirect").toBe(307);
    const home = new URL(old.headers()["location"] ?? "", `${api.origin}/`);
    expect(home.origin, "/webinar stays on the site").toBe(api.origin);
    expect(home.pathname, "/webinar sends people home").toBe("/");
    expect(home.search).toBe("");

    const legacy = await api.post("/api/webinar", { data: {} });
    const body = await expectFriendlyJson(legacy, {
      status: 410,
      message: LEGACY_CLOSED,
      label: "POST /api/webinar",
    });
    expect(body.ok, "POST /api/webinar").toBe(false);

    for (const tag of [EVENT.seatTag, EVENT.noOfferTag]) {
      expect(
        (RETIRED_TAGS as readonly string[]).includes(tag) ||
          /^webinar-(oct21|nov05)/.test(tag),
        `the new campaign reuses an earlier event's tag (${tag})`,
      ).toBe(false);
    }
    const { state, evidence } = await readCampaignState(api);
    testInfo.annotations.push({
      type: "campaign-state",
      description: evidence,
    });
    if (state !== "open" && state !== "closed") {
      testInfo.annotations.push({
        type: "note",
        description: `The served calendar UID is not checked: this deployment is ${state}.`,
      });
      return;
    }
    const file = parseIcs(
      (await (await api.get(CALENDAR_PATH)).body()).toString("utf8"),
    );
    const uid = icsValue(file, "UID");
    expect(
      uid.startsWith(`${EVENT.id}-`),
      `the served event is the new one (${EVENT.id})`,
    ).toBe(true);
    expect(
      /webinar-(oct21|nov05)/.test(uid),
      "the served event reuses an earlier event's ID",
    ).toBe(false);
  },
);
