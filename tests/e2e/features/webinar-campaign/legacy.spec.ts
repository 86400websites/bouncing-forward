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
  "WB-012 /webinar opens the recorded library, the October signup stays closed, and the live campaign never reuses an earlier event's tag",
  {
    tag: ["@WB-012", "@webinar-campaign"],
    annotation: {
      type: "note",
      description:
        'Zero provider calls for /api/webinar and no earlier tag in the live campaign are proven by the unit suite ("WB-012 …").',
    },
  },
  async ({ api }, testInfo) => {
    const library = await api.get("/webinar");
    expect(library.status(), "/webinar: recorded library").toBe(200);
    expect(await library.text()).toContain(
      "youtube-nocookie.com/embed/38Nblo13BPw",
    );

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
