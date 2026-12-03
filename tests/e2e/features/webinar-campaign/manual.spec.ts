import { test } from "../../harness/fixtures";

/**
 * Section H — the two MANUAL webinar lines (WB-015, WB-016), registered the
 * way tests/e2e/features/manual/manual.spec.ts registers the others, so the
 * report lists them beside the automated results; the exact human steps live
 * in the "manual" annotation. Evidence goes under qa-evidence/manual/<ID>/
 * (gitignored, never uploaded). Nothing here touches the site.
 */

function manual(id: string, title: string, completes: string, steps: string) {
  test(
    `${id} ${title}`,
    {
      tag: [`@${id}`, "@manual", "@desktop-only", "@webinar-campaign"],
      annotation: [
        { type: "manual", description: steps },
        { type: "completes", description: completes },
      ],
    },
    async () => {
      test.skip(true, "MANUAL — human evidence required");
    },
  );
}

manual(
  "WB-015",
  "before launch, the provider side and the live parts are right: journey 01, the six scheduled campaigns, the promotion, the joining link, the replay and the buyer sample",
  "WB-007 (the real product and promotion window), WB-013 (the real buyer sample) and the provider half of WB-014; the worksheet in docs/WEBINAR-CAMPAIGN.md",
  'Owner-run against the worksheet in docs/WEBINAR-CAMPAIGN.md (sections 9-13 and 17); values are never pasted anywhere and every screenshot hides keys, codes and the Zoom passcode. Nothing is sent or scheduled by the robot. A) MAILCHIMP JOURNEY: journey 01 for the seat tag webinar-2026-12-04-0800 is ACTIVE, its email body is the approved one (docs/content/webinar-emails/), sender Bouncing Forward, reply-to info@bouncing-forward.com; the October journeys ("Webinar-19", "Webinar-21") are paused. B) CAMPAIGNS: with the Production settings in your terminal run `node scripts/webinar-campaign.mjs plan`, then `node scripts/webinar-campaign.mjs launch-check --allow-test-times 02` (the flag names each email moved to a test time, e.g. 02 on Thursday 3 December 2026 at 18:00 SAST). It must end with PASS; 05 shows "held until the replay" while it waits. In Mailchimp → Campaigns: 02, 03 and 04 are scheduled to the segment "webinar-2026-12-04: registered" at the planned SAST times (or the recorded test times), 05 is unscheduled until the replay works, and 06 and 07 (only with the offer) are scheduled to "webinar-2026-12-04: registered non-buyers" before the offer ends (Wednesday 9 December 2026 23:59 SAST). Save the launch-check output (it prints names and ids, never values). C) STRIPE: the approved offer is the Book Package at its normal price with NO promotion code: record "no code" and confirm the Book Package price is the BF price ($9.99). If a code is ever approved: it is restricted to the BF price only, with the offer\'s window. Never make a live purchase. D) ZOOM: open https://www.bouncing-forward.com/conversation/join once on a phone and once on a computer: each opens the right meeting (Friday 4 December 2026, 08:00 SAST); the link is a /j/ joining link with no tk= in it. E) REPLAY: before email 05 is released, the replay address set as BF_WEBINAR_REPLAY_URL plays the recording, and /conversation/replay shows "Watch the replay" (and the offer block while the offer is open). F) BUYERS: the day before 06 and the day before 07, sample registrants who bought since the event (docs/WEBINAR-CAMPAIGN.md section 13.2): each carries premium or webinar-2026-12-04-no-offer and is NOT in "registered non-buyers". RECORD: one dated line per item (A-F) with PASS/FAIL, the launch-check output and the screenshots in qa-evidence/manual/WB-015/.',
);

manual(
  "WB-016",
  "the confirmation email actually arrives once, from the approved sender, with the BF joining link, calendar instructions, the right session and the first name or the friend fallback",
  "WB-004 (the delivery half) and the inbox half of WB-009; SHARED audience — one manual sign-up",
  'Only after the owner has switched journey 01 on. SHARED audience: one submission, then one repeat. 1) Open the Preview address recorded in qa-evidence/preflight.json ("origin") followed by /conversation (the open state must show the form; "This page isn\'t available right now" means a setting is wrong — run config-check). 2) Use a NEW owner-controlled address never used with BF before, e.g. your mailbox with "+bf-e2e-webinar-manual-<today\'s date>" before the @. Fill in your first name and that address (keyboard only) → "Save my free seat". 3) The page shows "Thank you, <first name>. See you on Friday 4 December 2026." and "Your joining details are on their way to <address>. If you’d already saved this seat, you won’t get a second email — your joining link and calendar file are below." 4) Within 15 minutes (check Spam) email 01 arrives EXACTLY ONCE: sender Bouncing Forward with reply-to info@bouncing-forward.com; it greets you by your first name (a contact without a first name gets the "friend" fallback); it names Friday 4 December 2026, 08:00 SAST; the joining link is https://www.bouncing-forward.com/conversation/join (never a zoom.us address) and the calendar instructions are there. Screenshot the email with the sender and the link hosts visible (blur the address). 5) Back on the page, reload and submit the same address again: the page shows exactly the same confirmation as the first time (it never says whether you were already registered). Wait 15 minutes: NO second email arrives. 6) CLEANUP (recorded): Mailchimp → the audience → that contact → Archive; note the time. Never archive or remove contacts in bulk by a shared tag. RECORD: arrived yes/no, minutes, folder, sender, greeting, session line, link hosts, second email yes/no, archived at <time> — in qa-evidence/manual/WB-016/ with the address masked (you+bf-e2e-…).',
);
