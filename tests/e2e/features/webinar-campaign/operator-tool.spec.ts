import { test, expect } from "../../harness/fixtures";
import {
  BROAD_TAGS,
  EVENT,
  RETIRED_TAGS,
  fakeSegmentMembers,
  loadOperatorTool,
  runAgainstFake,
  runOperatorTool,
  type FakeMailchimp,
  type FakeSegment,
} from "./shared";

/**
 * Section H — the campaign's audience rules (WB-013) and the operator tool
 * (WB-014), proven the way their approved lines ask: against the tool's own
 * in-process fake Mailchimp (scripts/webinar-campaign.mjs,
 * createFakeMailchimp). Nothing here contacts Mailchimp, Upstash, Zoom or
 * the target: the command line runs in a child process with no inherited
 * settings and the network blocked, and the in-process runs are handed the
 * fake's own fetch. Real provisioning, scheduling and the real buyer sample
 * stay owner actions (WB-015).
 */

/** Tags that already exist in the audience before the event's setup. */
const STANDING_TAGS = [EVENT.exclusionTag, ...BROAD_TAGS, ...RETIRED_TAGS];
const REGISTERED = `${EVENT.id}: registered`;
const NON_BUYERS = `${EVENT.id}: registered non-buyers`;

function seedStanding(fake: FakeMailchimp): void {
  for (const tag of new Set<string>(STANDING_TAGS)) fake.seedTag(tag);
}

/** A saved segment's rule as tag names: [match, sorted "is/not tag" items]. */
function ruleOf(fake: FakeMailchimp, segment: FakeSegment) {
  const tagName = (id: number) =>
    fake.state.segments.find((s) => s.type === "static" && s.id === id)?.name ??
    `#${id}`;
  return [
    segment.match,
    segment.conditions
      .map((c) => `${c.op === "static_is" ? "is" : "not"} ${tagName(c.value)}`)
      .sort(),
  ];
}

test(
  "WB-013 buyers are not sold to and the event audience does not leak: the segments are exactly “registered” and “registered non-buyers”, buyers and no-offer contacts are outside the offer emails, and no broad tag or journey is written",
  {
    tag: ["@WB-013", "@webinar-campaign", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        "Against the operator tool's in-process fake Mailchimp: setup, drafts and the strict launch-check, with fixture contacts (a buyer with premium, a no-offer contact, a plain registrant, and broad-list subscribers). The real buyer sample before emails 06 and 07 is WB-015 (manual).",
    },
  },
  async () => {
    test.setTimeout(120_000);
    const tool = await loadOperatorTool();
    const fake = tool.createFakeMailchimp();
    seedStanding(fake);
    const reader = "newsletter.reader@example.com";
    const allIn = "all.in@example.com";
    fake.seedMember(reader, "subscribed", ["newsletter"]);
    fake.seedMember(allIn, "subscribed", ["full-assessment"]);
    const standing = fake.state.segments.length;
    const standingBefore = JSON.stringify(fake.state.segments);

    const setup = await runAgainstFake(tool, fake, ["setup", "--confirm"]);
    expect(setup.code, setup.output).toBe(0);
    const created = fake.state.segments.slice(standing);
    expect(
      created.map((s) => [s.type, s.name]),
      "setup creates exactly the event's two tags and two segments",
    ).toEqual([
      ["static", EVENT.seatTag],
      ["static", EVENT.noOfferTag],
      ["saved", REGISTERED],
      ["saved", NON_BUYERS],
    ]);
    expect(
      JSON.stringify(fake.state.segments.slice(0, standing)),
      "the standing tags are unchanged",
    ).toBe(standingBefore);
    const registered = created[2];
    const nonBuyers = created[3];
    expect(ruleOf(fake, registered), REGISTERED).toEqual([
      "any",
      [`is ${EVENT.seatTag}`],
    ]);
    expect(ruleOf(fake, nonBuyers), NON_BUYERS).toEqual([
      "all",
      [
        `is ${EVENT.seatTag}`,
        `not ${EVENT.buyerTag}`,
        `not ${EVENT.noOfferTag}`,
      ].sort(),
    ]);

    const registrant = "registrant@example.com";
    const buyer = "buyer@example.com";
    const declined = "no.offer@example.com";
    fake.seedMember(registrant, "subscribed", [EVENT.seatTag]);
    fake.seedMember(buyer, "subscribed", [EVENT.seatTag, EVENT.buyerTag]);
    fake.seedMember(declined, "subscribed", [EVENT.seatTag, EVENT.noOfferTag]);
    expect(
      await fakeSegmentMembers(fake, registered.id),
      "everyone registered for this event",
    ).toEqual([buyer, declined, registrant].sort());
    expect(
      await fakeSegmentMembers(fake, nonBuyers.id),
      "a premium buyer and a no-offer contact are outside the non-buyer segment",
    ).toEqual([registrant]);

    const drafts = await runAgainstFake(tool, fake, ["drafts", "--confirm"]);
    expect(drafts.code, drafts.output).toBe(0);
    const audienceOf = new Map<string, number | null>();
    for (const campaign of fake.state.campaigns) {
      const email = new RegExp(`^${EVENT.id} · (0[2-7]) `).exec(
        campaign.settings.title ?? "",
      )?.[1];
      if (email) audienceOf.set(email, campaign.segmentId);
      expect(campaign.status, "a draft is never scheduled or sent").toBe(
        "save",
      );
    }
    expect([...audienceOf.keys()].sort()).toEqual([
      "02",
      "03",
      "04",
      "05",
      "06",
      "07",
    ]);
    for (const email of ["02", "03", "04", "05"]) {
      expect(audienceOf.get(email), `${email} goes to "${REGISTERED}"`).toBe(
        registered.id,
      );
    }
    for (const email of ["06", "07"]) {
      expect(
        audienceOf.get(email),
        `the offer email ${email} goes to "${NON_BUYERS}" only`,
      ).toBe(nonBuyers.id);
    }

    const strict = await runAgainstFake(tool, fake, ["launch-check"]);
    expect(strict.writes, "launch-check writes nothing").toBe(0);
    const okLines = strict.output
      .split("\n")
      .filter((line) => /^\s*ok\s/.test(line))
      .map((line) => line.replace(/^\s*ok\s+/, ""));
    for (const name of [REGISTERED, NON_BUYERS]) {
      expect(
        okLines.includes(`setup: segment "${name}"`),
        `launch-check: the definition of "${name}" matches`,
      ).toBe(true);
    }
    for (const line of strict.output.split("\n")) {
      if (!/^\s*PROBLEM\s/.test(line)) continue;
      expect(
        /setup:|segment|recipient|audience/.test(line),
        `launch-check reports an audience problem: ${line.trim()}`,
      ).toBe(false);
    }

    const writes = fake.state.calls.filter((call) => call.method !== "GET");
    for (const call of writes) {
      expect(
        call.method === "POST" &&
          (call.path === "/3.0/lists/{audience}/segments" ||
            call.path === "/3.0/campaigns"),
        `an unexpected write: ${call.method} ${call.path}`,
      ).toBe(true);
    }
    expect(writes.length, "4 tag and segment creations and 6 drafts").toBe(10);
    expect(
      fake.member(reader)?.tags,
      "a newsletter member is untouched",
    ).toEqual(new Set(["newsletter"]));
    expect(fake.member(allIn)?.tags, "an All In member is untouched").toEqual(
      new Set(["full-assessment"]),
    );
    expect(fake.state.unexpected, "no forbidden or unknown request").toEqual(
      [],
    );
  },
);

/**
 * The self-test checks WB-014's proof names, matched on their stable
 * opening words (every other check must pass too: no FAIL line at all).
 */
const SELF_TEST_CHECKS: readonly RegExp[] = [
  /PASS {2}setup without --confirm writes nothing/,
  /PASS {2}setup creates the \d+ missing tags and \d+ segments/,
  /PASS {2}setup run again writes nothing/,
  /PASS {2}drafts without --confirm writes nothing/,
  /PASS {2}drafts creates the \d+ drafts for 02-07 once, empty and unscheduled/,
  /PASS {2}drafts run again writes nothing/,
  /PASS {2}check is read-only/,
  /PASS {2}check flags the seeded/,
  /PASS {2}cleanup without --confirm archives nothing/,
  /PASS {2}cleanup archives only the recorded test address/,
  /PASS {2}the guard refuses send, test, schedule/,
  /PASS {2}no forbidden or unknown request reached the fake/,
  /PASS {2}launch-check passes a complete campaign/,
  /PASS {2}a segment that would need more than 10 conditions stops setup before any write/,
];

test(
  "WB-014 the operator tool sets up and checks the campaign safely: missing items only, a rerun changes nothing, mistakes stop it, cleanup archives only its own test addresses, and no mode can send, test-send or schedule",
  {
    tag: ["@WB-014", "@webinar-campaign", "@desktop-only"],
    annotation: {
      type: "note",
      description:
        "The tool's own self-test runs against its built-in fake in a child process with no settings and the network blocked; a duplicate and a differing definition are seeded in-process. Real provisioning stays an owner action (WB-015).",
    },
  },
  async ({}, testInfo) => {
    test.setTimeout(180_000);
    const selfTest = runOperatorTool(testInfo, ["self-test"]);
    expect(selfTest.networkAttempted, "the self-test tried the network").toBe(
      false,
    );
    expect(selfTest.code, selfTest.output).toBe(0);
    expect(selfTest.output).toMatch(/self-test: PASS - \d+ checks/);
    expect(selfTest.output, "a self-test check failed").not.toMatch(
      /^\s*FAIL\s/m,
    );
    for (const check of SELF_TEST_CHECKS) {
      expect(
        check.test(selfTest.output),
        `the self-test did not pass: ${check.source}`,
      ).toBe(true);
    }

    const tool = await loadOperatorTool();
    await test.step("a differing definition stops setup before any write", async () => {
      const fake = tool.createFakeMailchimp();
      seedStanding(fake);
      fake.seedTag(EVENT.seatTag);
      fake.seedSegment({
        name: REGISTERED,
        match: "any",
        conditions: [{ op: "static_is", tag: "newsletter" }],
      });
      const result = await runAgainstFake(tool, fake, ["setup", "--confirm"]);
      expect(result.code, "setup must stop").toBe(1);
      expect(result.writes, "setup wrote before stopping").toBe(0);
      expect(result.output, "the problem is named").toContain(REGISTERED);
    });
    await test.step("a duplicate name stops setup before any write", async () => {
      const fake = tool.createFakeMailchimp();
      seedStanding(fake);
      fake.seedTag(EVENT.seatTag);
      fake.seedTag(EVENT.seatTag);
      const result = await runAgainstFake(tool, fake, ["setup", "--confirm"]);
      expect(result.code, "setup must stop").toBe(1);
      expect(result.writes, "setup wrote before stopping").toBe(0);
      expect(result.output, "the problem is named").toContain(EVENT.seatTag);
    });
    await test.step("without --confirm nothing is written", async () => {
      const fake = tool.createFakeMailchimp();
      seedStanding(fake);
      for (const mode of ["setup", "drafts", "cleanup"]) {
        const result = await runAgainstFake(tool, fake, [mode]);
        expect(result.writes, `${mode} without --confirm wrote`).toBe(0);
      }
      expect(fake.state.unexpected).toEqual([]);
    });
  },
);
