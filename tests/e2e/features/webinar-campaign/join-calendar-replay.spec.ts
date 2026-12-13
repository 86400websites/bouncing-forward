import { test, expect } from "../../harness/fixtures";
import {
  CALENDAR_PATH,
  EVENT,
  EVENT_ENDS_AT,
  FIRST_NAME,
  GOOGLE_CALENDAR,
  JOIN_GRACE_ENDS_AT,
  JOIN_PATH,
  LANDING_PATH,
  REPLAY_PATH,
  browserOnlyAddress,
  confirmationSection,
  copy,
  deploymentFacts,
  expectConfirmationLinks,
  fill,
  fillSeatForm,
  hasCopy,
  icsStamp,
  icsValue,
  parseIcs,
  requireCampaignState,
  seatForm,
  stubSignupAnswer,
  unescapeIcsText,
} from "./shared";

/**
 * Section H — the joining link (WB-005), the calendar file (WB-006) and the
 * replay page (WB-007). Read-only: redirects are never followed (the robot
 * never contacts Zoom or the replay host), and the one form submission in
 * WB-006 is answered in the browser (it never reaches the target).
 */

/** Meeting hosts the joining link may target (and their subdomains). */
const MEETING_HOSTS = ["zoom.us"];
/** Replay hosts the replay link may target (and their subdomains). */
const REPLAY_HOSTS = ["youtube.com", "youtu.be", "vimeo.com", "zoom.us"];

function onHost(hostname: string, hosts: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

test(
  "WB-005 the BF joining link sends people to the configured Zoom meeting with an uncached temporary redirect nothing in the request can change, until two hours after the end, then to the replay page",
  {
    tag: ["@WB-005", "@webinar-campaign"],
    annotation: {
      type: "note",
      description:
        'Redirects are never followed and the meeting address never appears in a message (it may carry a passcode). The approved event is in join mode: the Zoom-registration wording is proven by the unit suite ("WB-006 registration mode …"). The switch to the replay page two hours after the end is asserted from the clock on a run after that moment, and with an injected clock in the unit suite ("WB-005 …").',
    },
  },
  async ({ api }, testInfo) => {
    await requireCampaignState(
      api,
      testInfo,
      "WB-005",
      ["open", "closed"],
      "the joining link exists only on a switched-on, correctly configured campaign",
    );
    const askedAt = Date.now();
    const first = await api.get(JOIN_PATH);
    expect(first.status(), "a temporary redirect").toBe(307);
    const headers = first.headers();
    expect(headers["cache-control"] ?? "", "Cache-Control").toContain(
      "no-store",
    );
    expect(headers["x-robots-tag"] ?? "", "X-Robots-Tag").toContain("noindex");
    const location = headers["location"] ?? "";
    if (askedAt < JOIN_GRACE_ENDS_AT) {
      let url: URL | null = null;
      try {
        url = new URL(location);
      } catch {
        url = null;
      }
      expect(url !== null, "the Location is not an absolute address").toBe(
        true,
      );
      const meeting = url as URL;
      expect(meeting.protocol === "https:", "the meeting link is https").toBe(
        true,
      );
      expect(
        onHost(meeting.hostname, MEETING_HOSTS),
        "the meeting link is on an allowed Zoom host",
      ).toBe(true);
      expect(
        meeting.username === "" && meeting.password === "",
        "the meeting link carries no user info",
      ).toBe(true);
      expect(
        meeting.port === "",
        "the meeting link uses the default port",
      ).toBe(true);
      expect(
        meeting.searchParams.has("tk"),
        "the meeting link is a personal (tk) link",
      ).toBe(false);
      expect(
        /^\/[jw]\/\d+\/?$/.test(meeting.pathname),
        "join mode: the meeting link is a shared /j/ or /w/ joining link",
      ).toBe(true);
    } else {
      const to = new URL(location, `${api.origin}/`);
      expect(
        to.origin === api.origin && to.pathname === REPLAY_PATH,
        "two hours after the end the joining link leads to the replay page",
      ).toBe(true);
    }

    const variants: {
      label: string;
      path: string;
      method?: string;
      headers?: Record<string, string>;
    }[] = [
      {
        label: "a destination in the query",
        path: `${JOIN_PATH}?url=https%3A%2F%2Fevil.example&next=%2F%2Fevil.example&redirect=https%3A%2F%2Fevil.example`,
      },
      { label: "an empty session", path: `${JOIN_PATH}?session=` },
      {
        label: "foreign headers",
        path: JOIN_PATH,
        headers: {
          referer: "https://evil.example/",
          origin: "https://evil.example",
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "http",
        },
      },
      { label: "HEAD", path: JOIN_PATH, method: "HEAD" },
    ];
    for (const variant of variants) {
      const res = await api.fetch(variant.path, {
        method: variant.method ?? "GET",
        headers: variant.headers,
      });
      expect(res.status(), variant.label).toBe(307);
      expect(
        res.headers()["location"] === location,
        `${variant.label}: the request changed the destination`,
      ).toBe(true);
    }
    const unknown = await api.get(`${JOIN_PATH}?session=launch-gate-unknown`);
    expect(unknown.status(), "an unknown session").toBe(404);
    expect(unknown.headers()["location"], "an unknown session").toBeUndefined();
    const post = await api.post(JOIN_PATH);
    expect(post.status(), "POST /conversation/join").toBe(405);
    expect(post.headers()["allow"], "Allow").toBe("GET, HEAD");
    for (const path of [LANDING_PATH, CALENDAR_PATH]) {
      const body = await (await api.get(path)).text();
      expect(
        body.includes("zoom.us"),
        `${path} carries a Zoom address (the joining link is the only meeting link)`,
      ).toBe(false);
    }
  },
);

test(
  "WB-006 someone who saved a seat can add the event to a calendar: the .ics file is valid and stable, and the Google Calendar link opens the same event, both pointing at the BF joining link",
  {
    tag: ["@WB-006", "@webinar-campaign"],
    annotation: {
      type: "note",
      description:
        'The Google Calendar link is read from the seat confirmation, reached with a sign-up answer stubbed in the browser (the request never reaches the target and nothing is written; the real answer is WB-004\'s). Join mode: the "register first" calendar wording is proven by the unit suite ("WB-006 registration mode …").',
    },
  },
  async ({ page, api }, testInfo) => {
    const state = await requireCampaignState(
      api,
      testInfo,
      "WB-006",
      ["open", "closed"],
      "the calendar file exists only on a switched-on, correctly configured campaign",
    );
    const first = await api.get(CALENDAR_PATH);
    expect(first.status(), "GET /conversation/calendar.ics").toBe(200);
    const headers = first.headers();
    expect(headers["content-type"] ?? "", "Content-Type").toMatch(
      /^text\/calendar(;|$)/,
    );
    const disposition = headers["content-disposition"] ?? "";
    const filename = /^attachment; filename="([^"]+)"$/.exec(disposition)?.[1];
    expect(filename, "an attachment with a quoted file name").toBeTruthy();
    expect(filename, "a plain-ASCII file name").toMatch(/^[a-z0-9-]+\.ics$/);
    expect(headers["cache-control"] ?? "", "Cache-Control").toContain(
      "no-store",
    );
    expect(headers["x-robots-tag"] ?? "", "X-Robots-Tag").toContain("noindex");

    const raw = (await first.body()).toString("utf8");
    expect(raw.endsWith("\r\n"), "the file ends with CRLF").toBe(true);
    expect(/(?<!\r)\n/.test(raw), "a line ends without CR").toBe(false);
    expect(/\r(?!\n)/.test(raw), "a lone CR").toBe(false);
    const file = parseIcs(raw);
    const tooLong = file.physical.filter(
      (line) => Buffer.byteLength(line, "utf8") > 75,
    );
    expect(tooLong, "every physical line holds at most 75 octets").toEqual([]);
    expect(file.physical[0]).toBe("BEGIN:VCALENDAR");
    expect(file.physical[file.physical.length - 1]).toBe("END:VCALENDAR");
    expect(icsValue(file, "VERSION")).toBe("2.0");
    expect(file.props.get("BEGIN"), "one event").toEqual([
      "VCALENDAR",
      "VEVENT",
    ]);
    const uid = icsValue(file, "UID");
    expect(
      new RegExp(`^${EVENT.id}-[a-z0-9]+@bouncing-forward\\.com$`).test(uid),
      `the UID names the event (${EVENT.id}) and the session`,
    ).toBe(true);
    const dtstart = icsValue(file, "DTSTART");
    const dtend = icsValue(file, "DTEND");
    expect(dtstart, "DTSTART: the approved start, in UTC").toBe(
      icsStamp(EVENT.startsAt),
    );
    expect(dtend, "DTEND: the start plus the duration, in UTC").toBe(
      icsStamp(EVENT_ENDS_AT),
    );
    expect(icsValue(file, "DTSTAMP")).toMatch(/^\d{8}T\d{6}Z$/);
    for (const name of ["SUMMARY", "DESCRIPTION", "LOCATION"]) {
      const value = icsValue(file, name);
      expect(
        /(?<!\\)(?:\\\\)*[;,]/.test(value),
        `${name}: an unescaped ; or ,`,
      ).toBe(false);
    }
    const summary = unescapeIcsText(icsValue(file, "SUMMARY"));
    expect(summary).toBe(
      fill(copy("calendar.summary"), { headline: copy("page.headline") }),
    );
    const joinUrl = icsValue(file, "URL");
    const join = new URL(joinUrl);
    expect(join.pathname, "the calendar points at the BF joining link").toBe(
      JOIN_PATH,
    );
    expect(join.search, "one session: no session parameter").toBe("");
    expect(["https:", "http:"]).toContain(join.protocol);
    const siteUrl = deploymentFacts().siteUrl;
    if (siteUrl) {
      expect(
        join.origin,
        "the joining link is on the deployment's own site address",
      ).toBe(new URL(siteUrl).origin);
    } else {
      testInfo.annotations.push({
        type: "note",
        description: `The deployment reports no NEXT_PUBLIC_SITE_URL; the calendar's joining link uses the site's default address (${join.origin}).`,
      });
    }
    expect(unescapeIcsText(icsValue(file, "LOCATION"))).toBe(joinUrl);
    const description = unescapeIcsText(icsValue(file, "DESCRIPTION"));
    expect(description).toBe(fill(copy("calendar.description"), { joinUrl }));
    expect(
      raw.includes("zoom.us"),
      "the calendar file carries a Zoom address",
    ).toBe(false);

    const second = parseIcs(
      (await (await api.get(CALENDAR_PATH)).body()).toString("utf8"),
    );
    expect(icsValue(second, "UID"), "the same UID on every download").toBe(uid);
    expect(icsValue(second, "DTSTART")).toBe(dtstart);
    expect(icsValue(second, "DTEND")).toBe(dtend);
    const unknown = await api.get(
      `${CALENDAR_PATH}?session=launch-gate-unknown`,
    );
    expect(unknown.status(), "an unknown session").toBe(404);

    if (state !== "open") {
      testInfo.annotations.push({
        type: "note",
        description:
          "Registration has closed, so no confirmation can show the Google Calendar link; the unit suite proves it.",
      });
      return;
    }
    const email = browserOnlyAddress("WB-006");
    const stub = await stubSignupAnswer(page, { emailable: true });
    await page.goto(LANDING_PATH);
    const form = seatForm(page);
    await fillSeatForm(form, { firstName: FIRST_NAME, email });
    await form
      .getByRole("button", { name: copy("page.submit"), exact: true })
      .click();
    const section = confirmationSection(page, FIRST_NAME);
    await expect(section).toBeVisible();
    expect(stub.stubbed(), "the sign-up was answered in the browser").toBe(1);
    const links = await expectConfirmationLinks(section);
    expect(links.ics, "the confirmation offers the same calendar file").toBe(
      CALENDAR_PATH,
    );
    const google = new URL(links.google);
    expect(`${google.origin}${google.pathname}`).toBe(GOOGLE_CALENDAR);
    expect(google.searchParams.get("action")).toBe("TEMPLATE");
    expect(google.searchParams.get("text"), "the same title").toBe(summary);
    expect(google.searchParams.get("dates"), "the same times").toBe(
      `${dtstart}/${dtend}`,
    );
    expect(google.searchParams.get("details"), "the same description").toBe(
      description,
    );
    expect(google.searchParams.get("location"), "the same joining link").toBe(
      joinUrl,
    );
  },
);

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "Wednesday 9 December 2026" + "23:59" in SAST (UTC+02:00, no DST) → epoch ms. */
function sastInstant(date: string, time: string): number | null {
  const d = /^[A-Z][a-z]+day (\d{1,2}) ([A-Z][a-z]+) (\d{4})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  const month = d ? MONTHS.indexOf(d[2]) : -1;
  if (!d || !t || month < 0) return null;
  return (
    Date.UTC(Number(d[3]), month, Number(d[1]), Number(t[1]), Number(t[2])) -
    2 * 60 * 60_000
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test(
  "WB-007 the replay page says the replay is on its way until it is configured, then links to it; the approved offer shows only beside the replay while it is open, then “this offer has ended”, never with a code",
  {
    tag: ["@WB-007", "@webinar-campaign"],
    annotation: {
      type: "note",
      description:
        'Asserts the configured state on a fresh request; both sides of the exact deadline are proven with an injected clock in the unit suite ("WB-007 …"). The replay link is checked, never opened. The real product and promotion window are WB-015 (Stripe, never a live purchase).',
    },
  },
  async ({ page, api }, testInfo) => {
    await requireCampaignState(
      api,
      testInfo,
      "WB-007",
      ["open", "closed"],
      "the replay page exists only on a switched-on, correctly configured campaign",
    );
    const res = await page.goto(REPLAY_PATH);
    const renderedAt = Date.now();
    expect(res?.status(), "GET /conversation/replay").toBe(200);
    const headline = copy("page.headline");
    await expect(page).toHaveTitle(
      fill(copy("meta.replayTitle"), { headline }),
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    const main = page.locator("main");
    if (hasCopy("page.eyebrow")) {
      await expect(
        main.getByText(copy("page.eyebrow"), { exact: true }),
      ).toBeVisible();
    }
    await expect(main.getByText(headline, { exact: true })).toBeVisible();
    const h1 = main.getByRole("heading", { level: 1 });
    const watch = main.getByRole("link", {
      name: copy("replay.readyCta"),
      exact: true,
    });
    const offerOpen = main.getByText(copy("replay.offerEyebrow"), {
      exact: true,
    });
    const offerEnded = main.getByRole("heading", {
      name: copy("replay.offerEndedHeading"),
      exact: true,
    });
    await expect(
      main.getByText(copy("replay.offerCodeLabel"), { exact: true }),
      "the approved offer carries no code",
    ).toHaveCount(0);
    const ready = (await watch.count()) > 0;
    testInfo.annotations.push({
      type: "note",
      description: `Replay: ${ready ? "configured (ready)" : "not configured yet (on its way)"}.`,
    });
    if (!ready) {
      await expect(h1).toHaveText(copy("replay.pendingHeading"));
      await expect(
        main.getByText(copy("replay.pendingBody"), { exact: true }),
      ).toBeVisible();
      await expect(
        offerOpen,
        "the offer must not show before the replay is ready",
      ).toHaveCount(0);
    } else {
      await expect(h1).toHaveText(copy("replay.readyHeading"));
      await expect(
        main.getByText(copy("replay.readyBody"), { exact: true }),
      ).toBeVisible();
      await expect(watch).toHaveCount(1);
      await expect(watch, "opens in a new tab").toHaveAttribute(
        "target",
        "_blank",
      );
      await expect(watch).toHaveAttribute("rel", "noopener noreferrer");
      const href = (await watch.getAttribute("href")) ?? "";
      let replay: URL | null = null;
      try {
        replay = new URL(href);
      } catch {
        replay = null;
      }
      expect(
        replay !== null &&
          replay.protocol === "https:" &&
          replay.username === "" &&
          replay.password === "" &&
          onHost(replay.hostname, REPLAY_HOSTS),
        "the replay link is an https address on an allowed replay host",
      ).toBe(true);
    }

    if ((await offerOpen.count()) > 0) {
      expect(ready, "an open offer shows only beside the replay").toBe(true);
      await expect(
        main.getByRole("heading", {
          level: 2,
          name: copy("offer.heading"),
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        main.getByText(copy("offer.body"), { exact: true }),
      ).toBeVisible();
      await expect(
        main.getByRole("link", { name: copy("offer.cta"), exact: true }),
      ).toHaveAttribute("href", copy("offer.href"));
      const pattern = new RegExp(
        `^${escapeRegExp(copy("replay.offerDeadline"))
          .replace("\\{date\\}", "(.+)")
          .replace("\\{time\\}", "(\\d{2}:\\d{2})")
          .replace("\\{zone\\}", escapeRegExp(EVENT.zone))}$`,
      );
      const line = main.getByText(pattern);
      await expect(line, "the offer's deadline line").toHaveCount(1);
      const match = pattern.exec((await line.innerText()).trim());
      const deadline = match ? sastInstant(match[1], match[2]) : null;
      expect(deadline, "the deadline is a SAST date and time").not.toBeNull();
      expect(
        (deadline ?? 0) > renderedAt,
        "the offer still shows after its own deadline",
      ).toBe(true);
      expect(
        (deadline ?? 0) > EVENT_ENDS_AT,
        "the offer ends after the session",
      ).toBe(true);
      await expect(offerEnded).toHaveCount(0);
      testInfo.annotations.push({
        type: "note",
        description: "Offer: open (approved words, deadline in SAST, no code).",
      });
    } else if ((await offerEnded.count()) > 0) {
      await expect(
        main.getByText(copy("replay.offerEndedBody"), { exact: true }),
      ).toBeVisible();
      await expect(
        main.getByRole("link", { name: copy("offer.cta"), exact: true }),
        "no offer button once it has ended",
      ).toHaveCount(0);
      testInfo.annotations.push({
        type: "note",
        description: "Offer: ended (no code, no button).",
      });
    } else {
      testInfo.annotations.push({
        type: "note",
        description: ready
          ? "Offer: no block (no offer configured)."
          : "Offer: no block (no offer configured, or the offer is open and waits for the replay).",
      });
    }
  },
);
